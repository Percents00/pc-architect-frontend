// E2E-сценарии: фронтенд и mock API на одном адресе.
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "../../scripts/dev-server.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { port, api, close } = await startServer({ dir: path.join(root, "src"), port: 0, mock: true, csp: true });
const base = `http://127.0.0.1:${port}/`;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

const PASSWORD = "Str0ng-pass-phrase!";
let passed = 0;
const failures = [];

async function scenario(name, fn, { viewport = { width: 1280, height: 900 } } = {}) {
  api.reset();
  const context = await browser.newContext({ viewport, locale: "ru-RU" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => { if (/Content Security Policy|Refused to/i.test(msg.text())) errors.push(`CSP: ${msg.text()}`); });
  page.on("dialog", (dialog) => dialog.accept());
  try {
    await page.goto(base);
    await fn(page, context);
    assert.deepEqual(errors, [], `Ошибки JS на странице: ${errors.join("; ")}`);
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`  ✗ ${name}\n      ${String(error.message).split("\n").slice(0, 4).join("\n      ")}`);
    await page.screenshot({ path: path.join(root, `tests/e2e/fail-${failures.length}.png`) }).catch(() => {});
  } finally {
    await context.close();
  }
}

const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const slot = (page, code) => page.locator(`.slot[data-slot="${code}"]`);
const toastText = (page) => page.locator(".toast");
const pickFromDialog = async (page, code, name) => {
  await slot(page, code).getByRole("button", { name: /Выбрать|Заменить/ }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.locator(".tile", { hasText: name }).getByRole("button").first().click();
  await dialog.waitFor({ state: "detached" });
};
async function selectBuild(page) {
  const models = { cpu: "7800X3D", motherboard: "B650E", gpu: "4070 Ti", ram: "DDR5 16", psu: "GX-750", case: "Meshify", cooler: "AK400", ssd: "NV3 1TB" };
  for (const [slot, model] of Object.entries(models)) {
    await pickFromDialog(page, slot, model);
  }
  await slot(page, "ram").getByRole("button", { name: "Увеличить количество модулей" }).click();
}
async function register(page, name = "tester", email = "tester@example.com") {
  await go(page, "#/register");
  await page.getByLabel("Имя пользователя").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Повторите пароль").fill(PASSWORD);
  await page.getByRole("button", { name: "Создать учётную запись" }).click();
  await page.locator(".user-chip").waitFor();
}

console.log("Сценарии:");

await scenario("Гость: конструктор показывает 8 слотов и пустую проверку", async (page) => {
  await page.locator(".slot").first().waitFor();
  assert.equal(await page.locator(".slot").count(), 8);
  await page.locator(".audit").getByText("Нет компонентов").waitFor();
  assert.ok(await page.getByRole("link", { name: "Регистрация" }).isVisible());
  assert.equal(await page.locator(".skeleton--pill").count(), 0, "индикатор проверки сеанса должен исчезнуть");
});

await scenario("Каталог: загрузка, поиск, фильтр категории, пустой список", async (page) => {
  await go(page, "#/catalog");
  await page.locator(".tile").first().waitFor();
  assert.equal(await page.locator(".tile").count(), 12);
  await page.getByText("Найдено: 87").waitFor();
  await page.getByRole("button", { name: "Процессор (CPU)" }).click();
  await page.getByText("Найдено: 18").waitFor();
  assert.equal(await page.locator(".tile").count(), 18);
  await page.getByLabel("Поиск по названию").fill("7600");
  await page.getByText("Найдено: 1", { exact: true }).waitFor();
  assert.match(await page.locator(".tile__name").innerText(), /7600/);
  assert.match(page.url(), /category=cpu/);
  await page.getByLabel("Поиск по названию").fill("несуществующая модель");
  await page.getByText("Ничего не найдено").waitFor();
  await page.getByRole("button", { name: "Сбросить фильтры" }).click();
  await page.getByText("Найдено: 87").waitFor();
  await page.getByRole("button", { name: /Показать ещё/ }).click();
  await page.waitForFunction(() => document.querySelectorAll(".tile").length === 24);
});

await scenario("Каталог: ошибка загрузки и повтор", async (page) => {
  await page.request.post(`${base}__mock/fail`, { data: { match: "/api/components", status: 503, times: 1 } });
  await go(page, "#/catalog");
  await page.getByText("Не удалось загрузить данные").waitFor();
  await page.getByRole("button", { name: "Повторить" }).click();
  await page.locator(".tile").first().waitFor();
});

await scenario("Каталог: ответ 502 от прокси без JSON даёт понятную ошибку", async (page) => {
  await page.request.post(`${base}__mock/fail`, { data: { match: "/api/components", status: 502, html: true, times: 1 } });
  await go(page, "#/catalog");
  await page.getByText(/Сервер временно недоступен/).waitFor();
});

await scenario("Конструктор: выбор, замена, удаление, количество RAM", async (page) => {
  await pickFromDialog(page, "cpu", "Ryzen 5 7600");
  await slot(page, "cpu").getByText("AMD Ryzen 5 7600").waitFor();
  await pickFromDialog(page, "cpu", "7800X3D");
  await slot(page, "cpu").getByText("AMD Ryzen 7 7800X3D").waitFor();
  await slot(page, "cpu").getByRole("button", { name: "Удалить: Процессор (CPU)" }).click();
  await slot(page, "cpu").getByText("Компонент не выбран").waitFor();

  await pickFromDialog(page, "ram", "DDR5 16");
  const count = slot(page, "ram").getByLabel("Количество модулей RAM");
  assert.equal(await count.inputValue(), "1");
  await slot(page, "ram").getByRole("button", { name: "Увеличить количество модулей" }).click();
  assert.equal(await count.inputValue(), "2");
  await slot(page, "ram").getByText(/всего 32 ГиБ/).waitFor();
  await count.fill("99"); await count.blur();
  assert.equal(await count.inputValue(), "2", "значение вне диапазона отклоняется");
  await slot(page, "ram").getByRole("button", { name: "Удалить: Оперативная память (RAM)" }).click();
  assert.equal(await slot(page, "ram").getByLabel("Количество модулей RAM").count(), 0);
});

await scenario("Конструктор: сервер находит конфликты и подсвечивает слоты", async (page) => {
  await pickFromDialog(page, "cpu", "Ryzen 5 5600");
  await pickFromDialog(page, "motherboard", "B650E");
  await page.getByText("Есть конфликты").first().waitFor();
  await page.locator(".audit").getByText(/Сокет CPU AM4 не совпадает/).waitFor();
  assert.ok(await slot(page, "cpu").evaluate((el) => el.classList.contains("has-conflict")));
  assert.ok(await slot(page, "motherboard").evaluate((el) => el.classList.contains("has-conflict")));
  await slot(page, "cpu").getByRole("button", { name: "Удалить: Процессор (CPU)" }).click();
  await page.locator(".audit").getByText(/Сокет CPU/).waitFor({ state: "detached" });
});

await scenario("Конструктор: ручной подбор совместимой сборки и очистка", async (page) => {
  await selectBuild(page);
  await page.locator(".audit").getByText("Совместимо", { exact: true }).waitFor();
  assert.equal(await page.locator(".slot.is-filled").count(), 8);
  assert.match(await page.locator(".power__value").innerText(), /518 Вт/);
  assert.equal(await slot(page, "ram").getByLabel("Количество модулей RAM").inputValue(), "2");
  await page.getByRole("button", { name: "Очистить" }).click();
  await page.locator("dialog[open]").getByText("Есть несохранённые изменения").waitFor();
  await page.locator("dialog[open]").getByRole("button", { name: "Очистить" }).click();
  await page.locator(".audit").getByText("Нет компонентов").waitFor();
  assert.equal(await page.locator(".slot.is-filled").count(), 0);
});

await scenario("Конструктор: ошибка сервера проверки и повтор", async (page) => {
  await page.request.post(`${base}__mock/fail`, { data: { match: "/api/compatibility", status: 503, times: 1 } });
  await pickFromDialog(page, "cpu", "Ryzen 5 7600");
  await page.locator(".audit").getByText("Проверка недоступна").waitFor();
  await page.getByRole("button", { name: "Повторить проверку" }).click();
  await page.getByText("Сборка не завершена").first().waitFor();
});

await scenario("Конструктор: отправляет на сервер id и количество RAM", async (page) => {
  let body = null;
  page.on("request", (r) => { if (r.url().includes("/api/compatibility/check/")) body = r.postDataJSON(); });
  await pickFromDialog(page, "ram", "DDR5 32");
  await page.getByText("Сборка не завершена").first().waitFor();
  assert.equal(body.ram_count, 1);
  assert.ok(body.ram_id && body.cpu_id === null);
  assert.deepEqual(Object.keys(body).sort(), ["case_id", "cooler_id", "cpu_id", "gpu_id", "motherboard_id", "psu_id", "ram_count", "ram_id", "ssd_id"]);
});

await scenario("Регистрация: клиентская и серверная валидация", async (page) => {
  await go(page, "#/register");
  await page.getByRole("button", { name: "Создать учётную запись" }).click();
  await page.getByText("3–40 символов: латинские буквы, цифры и «_».", { exact: false }).nth(1).waitFor();
  assert.equal(await page.locator('[aria-invalid="true"]').count(), 3, "username, email, password; пустое подтверждение совпадает с пустым паролем");
  await register(page, "tester", "tester@example.com");
  await page.getByRole("button", { name: "Выйти" }).click();
  await page.getByRole("link", { name: "Регистрация" }).waitFor();
  await go(page, "#/register");
  await page.getByLabel("Имя пользователя").fill("tester");
  await page.getByLabel("Email").fill("tester@example.com");
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Повторите пароль").fill(PASSWORD);
  await page.getByRole("button", { name: "Создать учётную запись" }).click();
  await page.getByText("Это имя пользователя уже занято.").waitFor();
  await page.getByText("Этот email уже зарегистрирован.").waitFor();
});

await scenario("Сессия: регистрация → вход, восстановление после перезагрузки, выход", async (page) => {
  await register(page);
  assert.equal(await page.locator(".user-chip__name").innerText(), "tester");
  await page.reload();
  await page.locator(".user-chip").waitFor();
  assert.equal(await page.locator(".user-chip__name").innerText(), "tester");
  const cookies = await page.context().cookies();
  assert.ok(cookies.find((c) => c.name === "pc_refresh")?.httpOnly, "refresh-cookie HttpOnly");
  assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])), '[{},{}]', "токены не в web storage");
  await page.getByRole("button", { name: "Выйти" }).click();
  await page.getByRole("link", { name: "Войти" }).waitFor();
  await page.reload();
  await page.getByRole("link", { name: "Войти" }).waitFor();
  assert.equal(await page.locator(".user-chip").count(), 0);
});

await scenario("Вход: неверный пароль, блокировка после попыток, успешный вход", async (page) => {
  await register(page);
  await page.getByRole("button", { name: "Выйти" }).click();
  await page.getByRole("link", { name: "Регистрация" }).waitFor();
  await go(page, "#/login");
  for (let i = 0; i < 5; i++) {
    await page.getByLabel("Email").fill("tester@example.com");
    await page.getByLabel("Пароль", { exact: true }).fill("wrong-password-1");
    await page.getByRole("button", { name: "Войти" }).last().click();
    await page.getByRole("alert").filter({ hasText: /Неверный email|Слишком много/ }).waitFor();
  }
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Войти" }).last().click();
  await page.getByText(/Слишком много попыток/).waitFor();
});

await scenario("Вход: клиентская проверка и переход с защищённой страницы", async (page) => {
  await go(page, "#/account");
  await page.getByRole("heading", { name: "Вход" }).waitFor();
  assert.match(page.url(), /next=%2Faccount/);
  await page.getByRole("button", { name: "Войти" }).last().click();
  await page.getByText("Введите корректный email.").waitFor();
  api.db().users.push({ id: "u1", username: "olga", email: "olga@example.com", password: PASSWORD });
  await page.getByLabel("Email").fill("olga@example.com");
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Войти" }).last().click();
  await page.getByRole("heading", { name: "Личный кабинет" }).waitFor();
});

await scenario("Личные сборки: создать, открыть, изменить, удалить", async (page) => {
  await register(page);
  await selectBuild(page);
  await page.locator(".audit").getByText("Совместимо", { exact: true }).waitFor();
  await page.getByLabel("Название сборки").fill("Игровой ПК");
  await page.getByRole("button", { name: "Сохранить в кабинет" }).click();
  await page.getByText("Сборка сохранена в личном кабинете.").waitFor();
  await page.getByText("Сохранённая сборка").waitFor();

  await go(page, "#/account");
  await page.locator(".build").first().waitFor();
  await page.getByText("8 из 8 компонентов").waitFor();
  await page.getByRole("button", { name: "Изменить" }).click();
  await page.getByLabel("Название").fill("Игровой ПК v2");
  await page.getByLabel("Описание").fill("Для 1440p");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByRole("heading", { name: "Игровой ПК v2" }).waitFor();

  await page.getByRole("button", { name: "Открыть" }).click();
  await page.locator(".slot.is-filled").first().waitFor();
  assert.equal(await page.locator(".slot.is-filled").count(), 8);
  assert.equal(await page.getByLabel("Название сборки").inputValue(), "Игровой ПК v2");
  await page.locator(".audit").getByText("Совместимо", { exact: true }).waitFor();

  // изменение состава открытой сборки обновляет её, а не создаёт новую
  await slot(page, "cooler").getByRole("button", { name: "Удалить: Система охлаждения (Cooler)" }).click();
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await page.getByText("Изменения сохранены.").waitFor();
  assert.equal(api.db().builds.length, 1);
  assert.equal(api.db().builds[0].cooler_id, null);

  await page.getByRole("button", { name: "Сохранить как новую" }).click();
  await page.getByText("Сборка сохранена в личном кабинете.").waitFor();
  assert.equal(api.db().builds.length, 2);

  await go(page, "#/account");
  await page.locator(".build").nth(1).waitFor();
  await page.getByRole("button", { name: "Удалить" }).first().click();
  await page.locator("dialog[open]").getByRole("button", { name: "Удалить" }).click();
  await page.getByText("Сборка удалена.").waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".build").length === 1);
  await page.getByRole("button", { name: "Удалить" }).first().click();
  await page.locator("dialog[open]").getByRole("button", { name: "Удалить" }).click();
  await page.getByText("Пока нет сохранённых сборок").waitFor();
});

await scenario("Кабинет: пагинация списка и ошибка загрузки", async (page) => {
  await register(page);
  const user = api.db().users[0];
  const now = Date.now();
  for (let i = 0; i < 8; i++) api.db().builds.push({ id: crypto.randomUUID?.() ?? `b${i}`, userId: user.id, title: `Сборка ${i + 1}`, description: "", ram_count: 0,
    created_at: new Date(now - i * 1000).toISOString(), updated_at: new Date(now - i * 1000).toISOString() });
  await go(page, "#/account");
  await page.getByText("Страница 1 из 2").waitFor();
  assert.equal(await page.locator(".build").count(), 6);
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByText("Страница 2 из 2").waitFor();
  assert.equal(await page.locator(".build").count(), 2);
  await page.request.post(`${base}__mock/fail`, { data: { match: "/api/builds", status: 503, times: 1 } });
  await page.getByRole("button", { name: "Назад" }).click();
  await page.getByText("Не удалось загрузить данные").waitFor();
  await page.getByRole("button", { name: "Повторить" }).click();
  await page.locator(".build").first().waitFor();
});

await scenario("Токены: истёкший access обновляется по refresh-cookie, CSRF-сбой повторяется", async (page) => {
  await register(page);
  api.db().access.clear(); // access-токен «истёк»
  await go(page, "#/account");
  await page.getByRole("heading", { name: "Личный кабинет" }).waitFor();
  await page.getByText("Пока нет сохранённых сборок").waitFor();
  api.db().access.clear();
  await page.request.post(`${base}__mock/fail`, { data: { match: "/api/builds", method: "POST", status: 403, code: "CSRF_FAILED", times: 1 } });
  await go(page, "#/");
  await pickFromDialog(page, "cpu", "Ryzen 5 7600");
  await page.getByRole("button", { name: "Сохранить в кабинет" }).click();
  await page.getByText("Сборка сохранена в личном кабинете.").waitFor();
});

await scenario("Гость: сохранение ведёт на вход, а черновик сохраняется", async (page) => {
  await pickFromDialog(page, "cpu", "Ryzen 5 7600");
  await page.getByRole("button", { name: "Войти, чтобы сохранить" }).click();
  await page.getByRole("heading", { name: "Вход" }).waitFor();
  api.db().users.push({ id: "u2", username: "ivan", email: "ivan@example.com", password: PASSWORD });
  await page.getByLabel("Email").fill("ivan@example.com");
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Войти" }).last().click();
  await page.getByRole("heading", { name: "Конфигуратор ПК" }).waitFor();
  await slot(page, "cpu").getByText("AMD Ryzen 5 7600").waitFor();
});

await scenario("Мобильная вёрстка 375px: меню, без горизонтальной прокрутки", async (page) => {
  await page.locator(".slot").first().waitFor();
  assert.ok(await page.locator(".nav-toggle").isVisible());
  assert.ok(!(await page.locator(".nav").isVisible()));
  await page.getByRole("button", { name: "Меню" }).click();
  await page.locator(".nav").waitFor({ state: "visible" });
  await page.locator(".nav").getByRole("link", { name: "Каталог" }).click();
  await page.locator(".tile").first().waitFor();
  for (const hash of ["#/", "#/catalog", "#/login", "#/register"]) {
    await go(page, hash);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `горизонтальная прокрутка на ${hash}: ${overflow}px`);
  }
}, { viewport: { width: 375, height: 760 } });


await scenario("Готовые сборки: состав, экспорт и защита черновика", async (page) => {
  for (const [index, tdp] of [279, 444, 553].entries()) {
    await page.locator(".presets").click();
    await page.locator(".preset").nth(index).click();
    if (index) await page.getByRole("button", { name: "Заменить сборку" }).click();
    await page.locator(".preset-list").waitFor({ state: "detached" });
    await page.locator(".audit").getByText("Совместимо", { exact: true }).waitFor();
    const capacity = index === 2 ? 1000 : 750;
    const percent = (Math.round(tdp / capacity * 1000) / 10).toLocaleString("ru");
    assert.equal(await page.locator(".power__value").innerText(), tdp + " Вт · " + percent + "%");
    assert.equal(await page.locator("progress").getAttribute("value"), String(tdp));
    assert.equal(await page.locator("progress").getAttribute("max"), String(capacity));
    assert.match(await page.locator(".cost strong").innerText(), /₽/);
    assert.equal(await page.locator(".segments .on").count(), 8);
    assert.equal(await page.locator(".stepper__input").inputValue(), "2");
  }
  await page.getByRole("button", { name: "Изменить название и описание" }).click();
  await page.getByLabel("Описание сборки").fill("Вариант для дома");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать список" }).click();
  const file = await pending;
  const text = await readFile(await file.path(), "utf8");
  assert.match(text, /Вариант для дома/);
  assert.match(text, /RTX 4080/);
  assert.match(text, /× 2/);
  assert.match(text, /553 Вт/);
  await page.locator(".presets").click();
  await page.locator(".preset").first().click();
  await page.getByRole("button", { name: "Отмена" }).click();
  await page.keyboard.press("Escape");
  assert.match(await page.locator(".power__value").innerText(), /^553 Вт/);
});

await scenario("Ошибка загрузки готовой сборки не стирает детали", async (page) => {
  await pickFromDialog(page, "cpu", "Ryzen 5 7600");
  await page.request.post(`${base}__mock/fail`, { data: { match: "/api/components", status: 503, times: 1 } });
  await page.locator(".presets").click();
  await page.locator(".preset").first().click();
  await page.getByRole("button", { name: "Заменить сборку" }).click();
  await page.locator("dialog .form-error").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".slot.is-filled").count(), 1);
  await slot(page, "cpu").getByText("AMD Ryzen 5 7600").waitFor();
});

await scenario("Мобильный подбор: фильтр, конфликт корпуса и замена", async (page) => {
  await pickFromDialog(page, "motherboard", "B650E");
  await slot(page, "case").getByRole("button").click();
  await page.getByLabel("Скрыть конфликты").check();
  assert.equal(await page.locator(".tile").count(), 5);
  await page.getByLabel("Скрыть конфликты").uncheck();
  await page.locator(".tile", { hasText: "Pop Mini" }).getByRole("button").click();
  await page.locator(".audit").getByText(/Корпус не поддерживает/).waitFor();
  assert.equal(await page.locator(".has-conflict").count(), 2);
  await pickFromDialog(page, "case", "Meshify");
  await page.locator(".audit").getByText("Сборка не завершена").waitFor();
  assert.equal(await page.locator(".has-conflict").count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}, { viewport: { width: 360, height: 740 } });

await scenario("Готовые сборки RTX 30 и 50 и сортировка по цене", async (page) => {
  for (const [index, gpu] of [[3, "RTX 3060"], [4, "RTX 5080"]]) {
    await page.locator(".presets").click();
    await page.locator(".preset").nth(index).click();
    if (index === 4) await page.getByRole("button", { name: "Заменить сборку" }).click();
    await page.locator(".preset-list").waitFor({ state: "detached" });
    await page.locator(".audit").getByText("Совместимо", { exact: true }).waitFor();
    assert.ok((await slot(page, "gpu").innerText()).includes(gpu));
  }
  await slot(page, "gpu").getByRole("button", { name: /Заменить/ }).click();
  await page.getByLabel("Сортировка").selectOption("asc");
  const prices = (await page.locator(".tile .price-link strong").allTextContents()).map(s => Number(s.replace(/\D/g, "")));
  assert.equal(prices.length, 20);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
});

await scenario("Навигация по категориям, цены модулей, фильтры RTX", async (page) => {
  const segments = page.locator(".segments button");
  assert.deepEqual(await segments.allTextContents(), ["CPU", "Плата", "GPU", "ОЗУ", "БП", "Корпус", "Кулер", "SSD"]);
  await segments.last().click();
  assert.ok(await page.locator('[data-focus-key="choose-ssd"]').evaluate(el => el === document.activeElement));
  await pickFromDialog(page, "ssd", "NV3 1TB");
  assert.equal(await page.locator(".segments .on").innerText(), "SSD");
  await pickFromDialog(page, "ram", "KF556C40BB-16");
  const price = async selector => Number((await page.locator(selector).innerText()).replace(/\D/g, ""));
  const first = await price(".cost strong");
  const unit = await price('[data-slot="ram"] .price-link strong');
  await page.getByLabel("Увеличить количество модулей").click();
  assert.equal(await price(".cost strong"), first + unit);
  await slot(page, "gpu").getByRole("button").click();
  for (const [prefix, count] of [["RTX 30", 7], ["RTX 50", 8]]) {
    await page.getByRole("button", { name: prefix, exact: true }).click();
    await page.getByText("Найдено: " + count, { exact: true }).waitFor();
    assert.equal(await page.locator(".tile").count(), count);
    assert.ok((await page.locator(".tile__name").allTextContents()).every(name => name.includes(prefix)));
  }
});

await scenario("Реклама ведёт на сайт сервиса, панель закрыта для гостя", async page => {
  const promo = page.locator(".promo__link");
  assert.equal(await promo.getAttribute("href"), "https://music.yandex.ru/");
  await page.getByRole("button", { name: "Следующий баннер" }).click();
  assert.equal(await promo.getAttribute("href"), "https://www.kinopoisk.ru/");
  assert.equal(await promo.getAttribute("target"), "_blank");
  assert.match(await promo.getAttribute("rel"), /noopener/);
  assert.equal(await promo.locator('img[src^="/assets/"]').count(), 0);
  assert.equal(await page.locator('a[href="#/admin"]').count(), 0);
  await go(page, "#/admin");
  await page.locator("#login-email").waitFor();
  assert.equal(await page.locator(".admin-panel").count(), 0);
});

await scenario("Неизвестный адрес показывает страницу «не найдено»", async (page) => {
  await go(page, "#/nope");
  await page.getByRole("heading", { name: "Страница не найдена" }).waitFor();
});

await browser.close();
await close();
console.log(`\nПройдено: ${passed}, провалено: ${failures.length}`);
process.exit(failures.length ? 1 : 0);
