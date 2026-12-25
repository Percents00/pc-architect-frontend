import { authRequest } from "./auth.js";
import { ApiError } from "./http.js";

const check = (build) => {
  if (!build?.id || typeof build.selection !== "object") {
    throw new ApiError("Сервер вернул неожиданный формат сборки.", { code: "BAD_RESPONSE" });
  }
  return build;
};

export async function listBuilds({ page = 1, pageSize = 6, signal } = {}) {
  const data = await authRequest(`/api/builds/?page=${page}&page_size=${pageSize}`, { signal });
  if (!Array.isArray(data?.items) || !Number.isInteger(data?.total)) {
    throw new ApiError("Сервер вернул неожиданный формат списка сборок.", { code: "BAD_RESPONSE" });
  }
  data.items.forEach(check);
  return data;
}

export const createBuild = async (body) => check(await authRequest("/api/builds/", { method: "POST", body }));
export const updateBuild = async (id, body) => check(await authRequest(`/api/builds/${encodeURIComponent(id)}/`, { method: "PATCH", body }));
export const deleteBuild = (id) => authRequest(`/api/builds/${encodeURIComponent(id)}/`, { method: "DELETE" });
