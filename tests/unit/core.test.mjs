import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitIssues, candidateWarning } from "../../src/js/state/fit.js";
import { createStore } from "../../src/js/state/store.js";
import { normalizeError, request, ApiError } from "../../src/js/api/http.js";
import { login } from "../../src/js/api/auth.js";
import { safePath, plural, specs, toList } from "../../src/js/ui/format.js";
import { selectComponent, removeComponent, setRamCount, selectionPayload, builderStore, clearBuild, saveBuild, setTitle } from "../../src/js/state/builder.js";

const fixture = JSON.parse(readFileSync(new URL("../../scripts/mock/components.json", import.meta.url), "utf8"));
const byName = (needle) => fixture.components.find((c) => c.name.includes(needle));

test("Габариты и крепления: пределы допустимы, массивы и строки поддерживаются", () => {
  const parts = {
    cpu: { socket: "AM5", base_tdp: 120 }, gpu: { length_mm: 300 },
    cooler: { height_mm: 155, max_tdp_dissipation: 120, supported_sockets: ["AM5"] },
    motherboard: { form_factor: "ATX" },
    case: { supported_motherboard_formats: "ATX, Micro-ATX", max_gpu_length_mm: 300, max_cooler_height_mm: 155 },
  };
  assert.deepEqual(fitIssues(parts), []);
  parts.case = { supported_motherboard_formats: ["Micro-ATX"], max_gpu_length_mm: 299, max_cooler_height_mm: 154 };
  parts.cooler.supported_sockets = "AM4";
  parts.cooler.max_tdp_dissipation = 100;
  assert.equal(fitIssues(parts).length, 5);
  assert.deepEqual(fitIssues({}), []);
});

test("Подсказки учитывают только конфликты с рассматриваемой деталью", () => {
  const state = { components: { cpu: byName("5600"), motherboard: byName("B650E"), gpu: byName("4060") }, ramCount: 0 };
  assert.match(candidateWarning(byName("CV450"), state), /550 Вт/);
  assert.equal(candidateWarning(byName("GX-750"), state), undefined);
  assert.match(candidateWarning(byName("Pop Mini"), state), /ATX/);
  assert.equal(candidateWarning(byName("7600"), state), undefined);
});

test("store: подписка, иммутабельное обновление, отписка", () => {
  const store = createStore({ a: 1 });
  const seen = [];
  const stop = store.subscribe((s, prev) => seen.push([prev.a, s.a]));
  store.set({ a: 2 });
  store.set((s) => ({ a: s.a + 1 }));
  stop();
  store.set({ a: 10 });
  assert.deepEqual(seen, [[1, 2], [2, 3]]);
  assert.equal(store.get().a, 10);
});

test("toList: строка и массив форматов", () => {
  assert.deepEqual(toList("E-ATX (до 285 мм), ATX, Micro-ATX"), ["E-ATX", "ATX", "Micro-ATX"]);
  assert.deepEqual(toList(["AM5", "AM4"]), ["AM5", "AM4"]);
});

test("normalizeError: контракт {code,message,errors} и FastAPI {detail}", () => {
  const a = normalizeError(409, { code: "IDENTITY_EXISTS", message: "Занято", errors: { email: ["x"] } });
  assert.deepEqual([a.status, a.code, a.message, a.fields], [409, "IDENTITY_EXISTS", "Занято", { email: ["x"] }]);
  const b = normalizeError(422, { detail: [{ loc: ["body", "email"], msg: "bad" }] });
  assert.deepEqual(b.fields, { email: ["bad"] });
  assert.equal(normalizeError(500, null).message, "Сервер временно недоступен. Повторите попытку позже.");
  assert.equal(normalizeError(401, { detail: "Not authenticated" }).message, "Not authenticated");
});

test("request: CSRF-заголовок, JSON, 204 и повтор при CSRF_FAILED", async () => {
  const calls = [];
  globalThis.document = { cookie: "csrftoken=abc" };
  let first = true;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url === "/api/x/" && first) { first = false; return new Response(JSON.stringify({ code: "CSRF_FAILED", message: "no" }), { status: 403 }); }
    if (url === "/api/auth/csrf/") { globalThis.document.cookie = "csrftoken=fresh"; return new Response(null, { status: 204 }); }
    return new Response(null, { status: 204 });
  };
  const result = await request("/api/x/", { method: "POST", body: { a: 1 }, token: "T" });
  assert.equal(result, null);
  const post = calls.filter((c) => c.url === "/api/x/");
  assert.equal(post.length, 2);
  assert.equal(post[0].init.headers["X-CSRFToken"], "abc");
  assert.equal(post[1].init.headers["X-CSRFToken"], "fresh");
  assert.equal(post[1].init.headers.Authorization, "Bearer T");
  assert.equal(post[1].init.headers["Content-Type"], "application/json");
  assert.equal(post[1].init.credentials, "same-origin");
  assert.equal(calls.some((c) => c.url === "/api/auth/csrf/"), true);
});

test("request: сетевая ошибка превращается в ApiError NETWORK, GET без CSRF", async () => {
  globalThis.document = { cookie: "" };
  let headers;
  globalThis.fetch = async (url, init) => { headers = init.headers; throw new TypeError("fail"); };
  await assert.rejects(request("/api/categories/"), (e) => e instanceof ApiError && e.code === "NETWORK" && e.isConnectionProblem);
  assert.equal(headers["X-CSRFToken"], undefined);
});

test("safePath пропускает только внутренние пути", () => {
  assert.equal(safePath("/account"), "/account");
  assert.equal(safePath("//evil.com"), "/");
  assert.equal(safePath("https://evil.com"), "/");
  assert.equal(safePath(null), "/");
});

test("plural и specs", () => {
  assert.deepEqual([1, 2, 5, 11, 21].map((n) => plural(n, "компонент", "компонента", "компонентов")),
    ["компонент", "компонента", "компонентов", "компонентов", "компонент"]);
  const labels = specs(byName("DeepCool AK400")).map((s) => s.label);
  assert.ok(labels.includes("Сокеты") && labels.includes("Высота"));
});

test("builder: выбор, RAM по умолчанию 1, границы 1..16, удаление RAM обнуляет счётчик", () => {
  clearBuild();
  const ram = { ...byName("DDR5 16"), category: "ram" };
  selectComponent(ram);
  assert.equal(builderStore.get().ramCount, 1);
  assert.equal(setRamCount(16), true);
  assert.equal(setRamCount(17), false);
  assert.equal(setRamCount(0), false);
  assert.equal(setRamCount(1.5), false);
  const payload = selectionPayload();
  assert.equal(payload.ram_id, ram.id);
  assert.equal(payload.ram_count, 16);
  assert.equal(payload.cpu_id, null);
  removeComponent("ram");
  assert.equal(builderStore.get().ramCount, 0);
  assert.equal(selectionPayload().ram_count, 0);
  assert.equal(setRamCount(2), false, "без RAM количество менять нельзя");
  clearBuild();
});

test("builder: завершение сохранения сохраняет правку, введённую во время запроса", async () => {
  const previousFetch = globalThis.fetch;
  const previousDocument = globalThis.document;
  let finishRequest;
  let captureRequest;
  const response = new Promise((resolve) => { finishRequest = resolve; });
  const requestStarted = new Promise((resolve) => { captureRequest = resolve; });
  globalThis.document = { cookie: "csrftoken=test" };
  globalThis.fetch = async (path, options) => {
    if (path === "/api/auth/login/") {
      return Response.json({ access_token: "test", user: { id: "owner" } });
    }
    assert.equal(path, "/api/builds/");
    captureRequest(JSON.parse(options.body));
    return response;
  };
  try {
    await login("tester@example.test", "Test password");
    clearBuild();
    setTitle("До запроса");
    const saving = saveBuild();
    const sent = await requestStarted;
    setTitle("Правка в ожидании ответа");
    finishRequest(Response.json({ id: "saved", title: sent.title, selection: {} }));
    await saving;
    assert.equal(builderStore.get().buildId, "saved");
    assert.equal(builderStore.get().title, "Правка в ожидании ответа");
    assert.equal(builderStore.get().dirty, true);
  } finally {
    clearBuild();
    globalThis.fetch = previousFetch;
    globalThis.document = previousDocument;
  }
});
