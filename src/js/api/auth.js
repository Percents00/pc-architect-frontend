import { request, ensureCsrf, ApiError } from "./http.js";

// Access-токен хранится только в памяти. Refresh-токен — HttpOnly cookie (недоступна скрипту).
let access = null;
let user = null;
let refreshing = null;
const listeners = new Set();
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pc-architect-session") : null;
channel?.unref?.(); // в Node (тесты) канал не должен удерживать процесс

export function onSessionChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setSession(payload) {
  access = payload?.access_token ?? null;
  user = payload?.user ?? null;
  for (const listener of listeners) listener(user);
}

export const currentUser = () => user;

const withLock = (action) => (typeof navigator !== "undefined" && navigator.locks
  ? navigator.locks.request("pc-architect-session", action)
  : action());

/** Обновляет access-токен по refresh-cookie. Параллельные вызовы объединяются. */
export function refreshSession() {
  refreshing ||= withLock(async () => {
    try {
      const result = await request("/api/auth/refresh/", { method: "POST", body: {} });
      setSession(result);
      return result;
    } catch (error) {
      // Временная ошибка сети не должна разлогинивать пользователя.
      if (error.status === 401 || error.status === 403) setSession(null);
      throw error;
    }
  }).finally(() => { refreshing = null; });
  return refreshing;
}

/** Восстановление сеанса при загрузке страницы. */
export async function restoreSession() {
  try {
    await ensureCsrf();
    await refreshSession();
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: error.status === 401 ? null : error };
  }
}

export function register(data) {
  return request("/api/auth/register/", { method: "POST", body: data });
}

export async function login(email, password) {
  await ensureCsrf();
  const result = await withLock(async () => {
    const payload = await request("/api/auth/login/", { method: "POST", body: { email, password } });
    setSession(payload);
    return payload;
  });
  channel?.postMessage("signed-in");
  return result.user;
}

export async function logout() {
  if (refreshing) await refreshing.catch(() => {});
  await withLock(async () => {
    await request("/api/auth/logout/", { method: "POST", body: {}, token: access || undefined });
    setSession(null);
  });
  channel?.postMessage("signed-out");
}

/** Запрос с Bearer-токеном: при 401 один раз обновляет токен и повторяет запрос. */
export async function authRequest(path, options = {}) {
  if (!access) await refreshSession();
  const used = access;
  if (!used) throw new ApiError("Войдите в учётную запись.", { status: 401, code: "UNAUTHENTICATED" });
  try {
    return await request(path, { ...options, token: used });
  } catch (error) {
    if (error.status !== 401) throw error;
    if (access === used) await refreshSession();
    if (!access) throw error;
    return request(path, { ...options, token: access });
  }
}

channel?.addEventListener("message", (event) => {
  if (event.data === "signed-out") setSession(null);
  if (event.data === "signed-in") refreshSession().catch(() => {});
});
