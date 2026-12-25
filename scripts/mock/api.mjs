// Mock-бэкенд по контракту PC-ARCHITECT API (для разработки и e2e-тестов). Не для production.
import { estimatePower } from "../../src/js/state/power.js";
import { randomUUID, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(path.join(dir, "components.json"), "utf8"));
const SLOTS = ["cpu", "motherboard", "gpu", "ram", "psu", "case", "cooler", "ssd"];
const split = (v) => (typeof v === "string" ? v.split(",").map((s) => s.trim()) : v);

export function createMockApi() {
  let db;
  let faults;
  const reset = () => {
    db = { users: [], access: new Map(), refresh: new Map(), builds: [], throttle: new Map() };
    faults = [];
  };
  reset();
  const components = fixture.components.map((c) => ({
    ...c,
    ...(c.supported_motherboard_formats ? { supported_motherboard_formats: split(c.supported_motherboard_formats) } : {}),
    ...(c.supported_sockets ? { supported_sockets: split(c.supported_sockets) } : {}),
  }));
  const byId = (id) => components.find((c) => c.id === id);

  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
    res.end(body === null ? undefined : JSON.stringify(body));
  };
  const fail = (res, status, code, message, errors) => json(res, status, { code, message, ...(errors ? { errors } : {}) });
  const cookies = (req) => Object.fromEntries((req.headers.cookie ?? "").split(";").map((p) => p.trim().split("=")).filter((p) => p[0]));
  const readBody = (req) => new Promise((resolve) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => resolve(Buffer.concat(parts).toString())); });

  const userData = (u) => ({ id: u.id, username: u.username, email: u.email, is_staff: false });
  const issueTokens = (res, user, family = randomUUID()) => {
    const raw = randomBytes(32).toString("base64url");
    db.refresh.set(raw, { userId: user.id, family, used: false, revoked: false });
    const access = randomBytes(24).toString("hex");
    db.access.set(access, { userId: user.id, family, exp: Date.now() + 15 * 60_000 });
    json(res, 200, { access_token: access, token_type: "Bearer", expires_in: 900, user: userData(user) },
      { "Set-Cookie": `pc_refresh=${raw}; Path=/api/auth/; HttpOnly; SameSite=Strict; Max-Age=2592000` });
  };
  const authenticate = (req) => {
    const [kind, token] = (req.headers.authorization ?? "").split(" ");
    const session = kind === "Bearer" ? db.access.get(token) : null;
    if (!session || session.exp < Date.now()) return null;
    return db.users.find((u) => u.id === session.userId) ?? null;
  };

  function checkCompat(body) {
    const sel = {};
    for (const slot of SLOTS) {
      const id = body[`${slot}_id`] ?? null;
      sel[slot] = id ? byId(id) : null;
      if (id && (!sel[slot] || sel[slot].category !== slot)) return { error: "Некорректный компонент." };
    }
    const ramCount = body.ram_count ?? 0;
    if (!Number.isInteger(ramCount) || ramCount < 0 || ramCount > 16 || (!sel.ram && ramCount) || (sel.ram && !ramCount)) return { error: "Некорректное количество RAM." };
    const issues = [];
    const add = (code, message, ...slots) => issues.push({ code, message, slots });
    const { cpu, motherboard: board, gpu, ram, psu } = sel;
    if (cpu && board && cpu.socket !== board.socket) add("CPU_SOCKET_MISMATCH", `Сокет CPU ${cpu.socket} не совпадает с сокетом платы ${board.socket}.`, "cpu", "motherboard");
    if (cpu && ram && !split(cpu.supported_memory_type).includes(ram.memory_type)) add("CPU_MEMORY_MISMATCH", `Процессор поддерживает ${cpu.supported_memory_type}, выбрана память ${ram.memory_type}.`, "cpu", "ram");
    if (board && ram && board.ram_type !== ram.memory_type) add("BOARD_MEMORY_MISMATCH", `Плата поддерживает ${board.ram_type}, выбрана память ${ram.memory_type}.`, "motherboard", "ram");
    if (board && ram && ramCount > board.ram_slots_count) add("RAM_SLOTS_EXCEEDED", `На плате ${board.ram_slots_count} слота RAM, выбрано модулей: ${ramCount}.`, "motherboard", "ram");
    const total = cpu && gpu ? cpu.base_tdp + gpu.tdp : null;
    const power = estimatePower(sel, ramCount);
    const required = power?.required_psu_wattage ?? null;
    if (psu && required !== null && psu.wattage < required) add("PSU_POWER_INSUFFICIENT", `БП на ${psu.wattage} Вт недостаточно: требуется минимум ${required} Вт.`, "psu");
    const missing = SLOTS.filter((s) => !sel[s]);
    const status = issues.length ? "incompatible" : missing.length ? "incomplete" : "compatible";
    return { result: { ...power, status, is_compatible: status === "compatible", issues, missing_slots: missing, total_tdp: total, required_psu_wattage: required,
      psu_wattage: psu?.wattage ?? null, headroom_percent: power?.load_percent != null ? Math.round((100 - power.load_percent) * 10) / 10 : null } };
  }

  const serialize = (b) => ({ id: b.id, title: b.title, description: b.description,
    selection: { ...Object.fromEntries(SLOTS.map((s) => [`${s}_id`, b[`${s}_id`] ?? null])), ram_count: b.ram_count }, created_at: b.created_at, updated_at: b.updated_at });

  function cleanBuild(data, current) {
    const out = {};
    const title = data.title ?? current?.title ?? "Моя сборка ПК";
    const description = data.description ?? current?.description ?? "";
    if (typeof title !== "string" || !title.trim() || title.length > 120 || typeof description !== "string" || description.length > 2000) return { error: ["INVALID_FIELDS", "Проверьте название и описание сборки."] };
    out.title = title.trim(); out.description = description;
    for (const slot of SLOTS) {
      const v = data[`${slot}_id`] !== undefined ? data[`${slot}_id`] : current?.[`${slot}_id`] ?? null;
      if (v !== null && byId(v)?.category !== slot) return { error: ["INVALID_COMPONENT", "Комплектующее отсутствует или относится к другой категории."] };
      out[`${slot}_id`] = v;
    }
    const count = data.ram_count ?? current?.ram_count ?? 0;
    if (!Number.isInteger(count) || count < 0 || count > 16 || (out.ram_id === null) !== (count === 0)) return { error: ["INVALID_FIELDS", "Без RAM количество модулей равно 0, с RAM — от 1 до 16."] };
    out.ram_count = count;
    return { values: out };
  }

  async function handle(req, res, url) {
    const p = url.pathname;
    const method = req.method;

    if (p === "/__mock/reset") { reset(); return json(res, 204, null); }
    if (p === "/__mock/fail") { faults.push({ ...JSON.parse(await readBody(req)) }); return json(res, 204, null); }

    const fault = faults.find((f) => p.startsWith(f.match) && (!f.method || f.method === method) && f.times > 0);
    if (fault) {
      fault.times--;
      if (fault.delayMs) await new Promise((r) => setTimeout(r, fault.delayMs));
      if (fault.status) return fault.html ? (res.writeHead(fault.status, { "Content-Type": "text/html" }), res.end("<h1>Bad gateway</h1>")) : fail(res, fault.status, fault.code ?? "SERVER_ERROR", fault.message ?? "Сервис временно недоступен.");
    }

    // CSRF как в Django: cookie csrftoken + заголовок X-CSRFToken для небезопасных методов
    if (p === "/api/auth/csrf/" && method === "GET") {
      const existing = cookies(req).csrftoken;
      res.writeHead(204, existing ? {} : { "Set-Cookie": `csrftoken=${randomBytes(24).toString("hex")}; Path=/; SameSite=Strict` });
      return res.end();
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      const cookie = cookies(req).csrftoken;
      if (!cookie || req.headers["x-csrftoken"] !== cookie) return fail(res, 403, "CSRF_FAILED", "Проверка запроса не пройдена. Обновите страницу и повторите действие.");
    }

    const readJson = async () => {
      if (!(req.headers["content-type"] ?? "").startsWith("application/json")) return null;
      try { const v = JSON.parse(await readBody(req)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
    };

    if (p === "/api/auth/register/" && method === "POST") {
      const d = await readJson();
      if (!d) return fail(res, 400, "INVALID_JSON", "Не удалось прочитать JSON.");
      const username = String(d.username ?? "").trim().toLowerCase(), email = String(d.email ?? "").trim().toLowerCase(), password = String(d.password ?? "");
      const errors = {};
      if (!/^[a-z0-9_]{3,40}$/.test(username)) errors.username = ["Имя: 3–40 латинских букв, цифр или «_»."];
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = ["Введите правильный адрес электронной почты."];
      if (password.length < 12 || password.length > 128) errors.password = ["Пароль должен содержать от 12 до 128 символов."];
      else if (password !== d.password_confirm) errors.password_confirm = ["Пароли не совпадают."];
      else if (/^(password|qwerty|123456)/i.test(password) || /^\d+$/.test(password)) errors.password = ["Этот пароль слишком распространён."];
      if (Object.keys(errors).length) return fail(res, 422, "INVALID_FIELDS", "Проверьте данные регистрации.", errors);
      const dup = {};
      if (db.users.some((u) => u.username === username)) dup.username = ["Это имя пользователя уже занято."];
      if (db.users.some((u) => u.email === email)) dup.email = ["Этот email уже зарегистрирован."];
      if (Object.keys(dup).length) return fail(res, 409, "IDENTITY_EXISTS", "Имя пользователя или email уже заняты.", dup);
      const user = { id: randomUUID(), username, email, password };
      db.users.push(user);
      return json(res, 201, { user: userData(user) });
    }
    if (p === "/api/auth/login/" && method === "POST") {
      const d = await readJson();
      if (!d) return fail(res, 400, "INVALID_JSON", "Не удалось прочитать JSON.");
      const email = String(d.email ?? "").trim().toLowerCase();
      if ((db.throttle.get(email) ?? 0) >= 5) return json(res, 429, { code: "TOO_MANY_ATTEMPTS", message: "Слишком много попыток входа. Повторите позже." }, { "Retry-After": "900" });
      const user = db.users.find((u) => u.email === email);
      if (!user || user.password !== d.password) { db.throttle.set(email, (db.throttle.get(email) ?? 0) + 1); return fail(res, 401, "INVALID_CREDENTIALS", "Неверный email или пароль."); }
      const old = db.refresh.get(cookies(req).pc_refresh);
      if (old) for (const t of db.refresh.values()) if (t.family === old.family) t.revoked = true;
      return issueTokens(res, user);
    }
    if (p === "/api/auth/refresh/" && method === "POST") {
      const token = db.refresh.get(cookies(req).pc_refresh);
      const clear = "pc_refresh=; Path=/api/auth/; HttpOnly; SameSite=Strict; Max-Age=0";
      if (!token) return json(res, 401, { code: "UNAUTHENTICATED", message: "Сеанс завершён. Войдите снова." }, { "Set-Cookie": clear });
      if (token.used || token.revoked) { for (const t of db.refresh.values()) if (t.family === token.family) t.revoked = true; return json(res, 401, { code: "UNAUTHENTICATED", message: "Сеанс завершён. Войдите снова." }, { "Set-Cookie": clear }); }
      token.used = true;
      return issueTokens(res, db.users.find((u) => u.id === token.userId), token.family);
    }
    if (p === "/api/auth/logout/" && method === "POST") {
      const token = db.refresh.get(cookies(req).pc_refresh);
      if (token) for (const t of db.refresh.values()) if (t.family === token.family) t.revoked = true;
      return json(res, 204, null, { "Set-Cookie": "pc_refresh=; Path=/api/auth/; HttpOnly; SameSite=Strict; Max-Age=0" });
    }
    if (p === "/api/auth/me/" && method === "GET") {
      const user = authenticate(req);
      return user ? json(res, 200, userData(user)) : fail(res, 401, "UNAUTHENTICATED", "Сеанс недействителен или истёк.");
    }

    if (p === "/api/categories/" && method === "GET") return json(res, 200, { items: fixture.categories.map(({ id, name, code_slug, display_order }) => ({ id, name, code_slug, icon_name: "", display_order })) });
    if (p === "/api/banners/" && method === "GET") return json(res, 200, { items: [
      { title: "Яндекс Музыка", subtitle: "Музыка, подкасты и аудиокниги в одном приложении", image: "", target_url: "https://music.yandex.ru/" },
      { title: "Кинопоиск", subtitle: "Выберите фильм или сериал на вечер", image: "", target_url: "https://www.kinopoisk.ru/" },
    ] });
    if (p === "/api/components/" && method === "GET") {
      const q = url.searchParams, category = q.get("category") ?? "";
      if (category && !SLOTS.includes(category)) return fail(res, 422, "INVALID_CATEGORY", "Неизвестная категория комплектующих.");
      const page = Number(q.get("page") ?? 1), size = Number(q.get("page_size") ?? 20);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(size) || size < 1 || size > 100) return fail(res, 422, "INVALID_PAGINATION", "page должен быть положительным, page_size — от 1 до 100.");
      const text = (q.get("q") ?? "").trim().toLowerCase();
      const items = components.filter((c) => (!category || c.category === category) && c.name.toLowerCase().includes(text));
      return json(res, 200, { items: items.slice((page - 1) * size, page * size), total: items.length, page, page_size: size });
    }
    const detail = p.match(/^\/api\/components\/([^/]+)\/$/);
    if (detail && method === "GET") { const c = byId(detail[1]); return c ? json(res, 200, c) : fail(res, 404, "NOT_FOUND", "Комплектующее не найдено."); }

    if (p === "/api/compatibility/check/" && method === "POST") {
      const d = await readJson();
      if (!d) return fail(res, 400, "INVALID_JSON", "Не удалось прочитать JSON.");
      const { result, error } = checkCompat(d);
      return error ? fail(res, 422, "INVALID_FIELDS", error) : json(res, 200, result);
    }

    if (p.startsWith("/api/builds/")) {
      const user = authenticate(req);
      if (!user) return fail(res, 401, "UNAUTHENTICATED", "Войдите в учётную запись.");
      const mine = db.builds.filter((b) => b.userId === user.id);
      if (p === "/api/builds/" && method === "GET") {
        const page = Number(url.searchParams.get("page") ?? 1), size = Number(url.searchParams.get("page_size") ?? 20);
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(size) || size < 1 || size > 100) return fail(res, 422, "INVALID_PAGINATION", "Некорректная страница списка.");
        const sorted = [...mine].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return json(res, 200, { items: sorted.slice((page - 1) * size, page * size).map(serialize), total: sorted.length, page, page_size: size });
      }
      if (p === "/api/builds/" && method === "POST") {
        const d = await readJson();
        if (!d) return fail(res, 400, "INVALID_JSON", "Не удалось прочитать JSON.");
        const { values, error } = cleanBuild(d, null);
        if (error) return fail(res, 422, ...error);
        const now = new Date().toISOString();
        const build = { id: randomUUID(), userId: user.id, ...values, created_at: now, updated_at: now };
        db.builds.push(build);
        return json(res, 201, serialize(build));
      }
      const one = p.match(/^\/api\/builds\/([^/]+)\/$/);
      const build = one && mine.find((b) => b.id === one[1]);
      if (!one || !build) return fail(res, 404, "NOT_FOUND", "Сборка не найдена.");
      if (method === "GET") return json(res, 200, serialize(build));
      if (method === "DELETE") { db.builds = db.builds.filter((b) => b !== build); return json(res, 204, null); }
      if (method === "PATCH") {
        const d = await readJson();
        if (!d) return fail(res, 400, "INVALID_JSON", "Не удалось прочитать JSON.");
        const { values, error } = cleanBuild(d, build);
        if (error) return fail(res, 422, ...error);
        Object.assign(build, values, { updated_at: new Date().toISOString() });
        return json(res, 200, serialize(build));
      }
    }
    return fail(res, 404, "NOT_FOUND", "Не найдено.");
  }

  return { handle, reset, db: () => db };
}
