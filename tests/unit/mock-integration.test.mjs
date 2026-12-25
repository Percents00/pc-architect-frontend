import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { startServer } from "../../scripts/dev-server.mjs";
import { fetchCategories, fetchComponents, fetchComponent } from "../../src/js/api/catalog.js";
import { register, login, refreshSession, restoreSession, logout, currentUser } from "../../src/js/api/auth.js";
import { checkCompatibility } from "../../src/js/api/compat.js";
import { listBuilds, createBuild, updateBuild, deleteBuild } from "../../src/js/api/builds.js";

// HTTP-интеграция без браузера. Адаптер имитирует cookie jar для Node fetch,
// поэтому это не проверка фактического поведения cookie в Chromium.
test("HTTP: mock API, каталог, совместимость, авторизация и сборки", async () => {
  const { port, api, close } = await startServer({ dir: fileURLToPath(new URL("../../src", import.meta.url)), port: 0, mock: true, csp: true });
  const base = `http://127.0.0.1:${port}`;
  const realFetch = globalThis.fetch;
  const jar = new Map();
  globalThis.document = { get cookie() { return [...jar].filter(([key]) => key !== "pc_refresh").map(([key, value]) => `${key}=${value}`).join("; "); } };
  globalThis.fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    const path = new URL(url, base).pathname;
    headers.set("Cookie", [...jar].filter(([key]) => key !== "pc_refresh" || path.startsWith("/api/auth/")).map(([k, v]) => `${k}=${v}`).join("; "));
    const response = await realFetch(new URL(url, base), { ...init, headers });
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(";");
      const split = pair.indexOf("=");
      const key = pair.slice(0, split), value = pair.slice(split + 1);
      if (value) jar.set(key, value); else jar.delete(key);
      if (key === "pc_refresh") assert.match(raw, /HttpOnly/i);
    }
    return response;
  };
  try {
    assert.equal((await fetchCategories()).length, 8);
    assert.equal((await fetchComponents()).total, 87);
    assert.equal((await fetchComponents({ category: "cpu" })).total, 18);
    assert.equal((await fetchComponents({ category: "cpu", q: "7600" })).total, 1);
    assert.equal((await fetchComponents({ q: "nothing-to-find" })).total, 0);
    const { items } = await fetchComponents({ pageSize: 100 });
    const models = { cpu: "7800X3D", motherboard: "B650E", gpu: "4070 Ti", ram: "DDR5 16", psu: "GX-750", case: "Meshify", cooler: "AK400", ssd: "NV3 1TB" };
    const selection = Object.fromEntries(Object.entries(models).map(([key, model]) =>
      [`${key}_id`, items.find((item) => item.category === key && item.name.includes(model)).id]));
    selection.ram_count = 2;
    assert.equal((await fetchComponent(selection.cpu_id)).id, selection.cpu_id);
    assert.equal((await checkCompatibility(selection)).status, "compatible");
    const mismatch = { ...selection, cpu_id: items.find(x => x.name.includes("Ryzen 5 5600")).id };
    assert.equal((await checkCompatibility(mismatch)).status, "incompatible");
    const password = "Str0ng-pass-phrase!";
    const email = "tester@example.com";
    await register({ username: "tester", email, password, password_confirm: password });
    assert.equal((await login(email, password)).email, email);
    assert.ok(jar.has("pc_refresh"));
    assert.equal((await restoreSession()).ok, true);
    assert.equal(currentUser().email, email);
    assert.equal((await listBuilds()).total, 0);
    const saved = await createBuild({ title: "Тестовая сборка", description: "", ...selection });
    assert.equal((await listBuilds()).items[0].id, saved.id);
    assert.equal((await updateBuild(saved.id, { title: "Изменённая сборка" })).title, "Изменённая сборка");
    api.db().access.clear();
    assert.equal((await listBuilds()).total, 1); // refresh + повтор запроса при 401
    await deleteBuild(saved.id);
    assert.equal((await listBuilds()).total, 0);
    await logout();
    assert.equal(currentUser(), null);
    assert.equal(jar.has("pc_refresh"), false);
    await assert.rejects(refreshSession(), { status: 401 });
    assert.match((await realFetch(base)).headers.get("content-security-policy"), /img-src 'self'/);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.document;
    await close();
  }
});
