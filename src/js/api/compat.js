import { config } from "../config.js";
import { request, ApiError } from "./http.js";

const STATUSES = new Set(["compatible", "incompatible", "incomplete"]);

/**
 * Отправляет состав сборки на сервер и возвращает результат проверки.
 * Тело: {cpu_id, motherboard_id, gpu_id, ram_id, psu_id, case_id, cooler_id, ssd_id, ram_count}.
 */
export async function checkCompatibility(selection, { signal } = {}) {
  const data = await request(config.compatibilityPath, { method: "POST", body: selection, signal });
  if (!data || !STATUSES.has(data.status)) {
    throw new ApiError("Сервер вернул неожиданный результат проверки.", { code: "BAD_RESPONSE" });
  }
  return {
    status: data.status,
    is_compatible: Boolean(data.is_compatible),
    issues: Array.isArray(data.issues) ? data.issues : [],
    missing_slots: Array.isArray(data.missing_slots) ? data.missing_slots : [],
    estimated_wattage: data.estimated_wattage ?? null,
    power_breakdown: data.power_breakdown ?? null,
    peak_allowance: data.peak_allowance ?? null,
    load_percent: data.load_percent ?? null,
    total_tdp: data.total_tdp ?? null,
    required_psu_wattage: data.required_psu_wattage ?? null,
    psu_wattage: data.psu_wattage ?? null,
    headroom_percent: data.headroom_percent ?? null,
  };
}
