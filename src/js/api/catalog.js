import { request, ApiError } from "./http.js";

const badFormat = () => new ApiError("Сервер вернул неожиданный формат данных.", { code: "BAD_RESPONSE" });

export async function fetchCategories({ signal } = {}) {
  const data = await request("/api/categories/", { signal });
  if (!Array.isArray(data?.items)) throw badFormat();
  return [...data.items].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
}

export async function fetchComponents({ category = "", q = "", page = 1, pageSize = 12, signal } = {}) {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  params.set("page", String(page));
  params.set("page_size", String(pageSize));
  const data = await request(`/api/components/?${params}`, { signal });
  if (!Array.isArray(data?.items) || !Number.isInteger(data?.total)) throw badFormat();
  return data;
}

export async function fetchComponent(id, { signal } = {}) {
  const data = await request(`/api/components/${encodeURIComponent(id)}/`, { signal });
  if (!data?.id || !data?.category) throw badFormat();
  return data;
}
