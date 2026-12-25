import { config } from "../config.js";

export class ApiError extends Error {
  constructor(message, { status = 0, code = "UNKNOWN", fields = null, retryAfter = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
  }
  get isConnectionProblem() {
    return this.code === "NETWORK" || this.code === "TIMEOUT" || this.status >= 500;
  }
}

export const isAbort = (error) => error?.name === "AbortError";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const STATUS_MESSAGES = {
  400: "Некорректный запрос.",
  401: "Войдите в учётную запись.",
  403: "Действие запрещено или проверка запроса не пройдена. Обновите страницу.",
  404: "Не найдено.",
  405: "Метод не поддерживается сервером.",
  409: "Данные конфликтуют с уже существующими.",
  422: "Проверьте введённые данные.",
  429: "Слишком много запросов. Повторите позже.",
};

export function defaultMessage(status) {
  if (STATUS_MESSAGES[status]) return STATUS_MESSAGES[status];
  if (status >= 500) return "Сервер временно недоступен. Повторите попытку позже.";
  return "Не удалось выполнить запрос.";
}

// FastAPI по умолчанию возвращает {"detail": ...}; контракт проекта — {"code","message","errors"}.
// Поддерживаем оба формата.
function fieldsFromDetail(detail) {
  if (!Array.isArray(detail)) return null;
  const fields = {};
  for (const item of detail) {
    const loc = Array.isArray(item?.loc) ? item.loc.filter((part) => part !== "body") : [];
    const name = String(loc[loc.length - 1] ?? "non_field");
    (fields[name] ||= []).push(String(item?.msg ?? "Некорректное значение."));
  }
  return Object.keys(fields).length ? fields : null;
}

export function normalizeError(status, data, headers) {
  const detail = data?.detail;
  const message = (typeof data?.message === "string" && data.message)
    || (typeof detail === "string" && detail)
    || defaultMessage(status);
  const fields = (data?.errors && typeof data.errors === "object" ? data.errors : null) || fieldsFromDetail(detail);
  const retry = Number(headers?.get?.("Retry-After"));
  return new ApiError(message, {
    status,
    code: typeof data?.code === "string" ? data.code : `HTTP_${status}`,
    fields,
    retryAfter: Number.isFinite(retry) && retry > 0 ? retry : null,
  });
}

export function readCookie(name) {
  if (typeof document === "undefined") return "";
  const prefix = `${name}=`;
  const part = document.cookie.split(";").map((item) => item.trim()).find((item) => item.startsWith(prefix));
  return part ? decodeURIComponent(part.slice(prefix.length)) : "";
}

let csrfPending = null;

/** Гарантирует наличие CSRF-cookie (GET /api/auth/csrf/). */
export function ensureCsrf(force = false) {
  if (!force && readCookie(config.csrfCookieName)) return Promise.resolve();
  csrfPending ||= request("/api/auth/csrf/").then(() => undefined).finally(() => { csrfPending = null; });
  return csrfPending;
}

/**
 * Единая точка HTTP-запросов: таймаут, отмена, JSON, CSRF, нормализация ошибок.
 */
export async function request(path, options = {}, csrfRetry = true) {
  const { method = "GET", body, headers = {}, signal, token, timeout = config.requestTimeoutMs } = options;
  const unsafe = !SAFE_METHODS.has(method);
  if (unsafe) await ensureCsrf();

  const requestHeaders = { Accept: "application/json", ...headers };
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  if (unsafe) requestHeaders[config.csrfHeaderName] = readCookie(config.csrfCookieName);
  if (token) requestHeaders.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", forwardAbort, { once: true });
  }

  let response;
  let data = null;
  try {
    response = await fetch(path, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (response.status !== 204) {
      const text = await response.text();
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    }
  } catch (error) {
    if (timedOut) throw new ApiError("Сервер не отвечает. Повторите попытку.", { code: "TIMEOUT" });
    if (signal?.aborted) throw error;
    throw new ApiError("Не удалось связаться с сервером. Проверьте подключение и повторите попытку.", { code: "NETWORK" });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }

  if (!response.ok) {
    if (response.status === 403 && data?.code === "CSRF_FAILED" && csrfRetry) {
      await ensureCsrf(true);
      return request(path, options, false);
    }
    throw normalizeError(response.status, data, response.headers);
  }
  return data;
}
