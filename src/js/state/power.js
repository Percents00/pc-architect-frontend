// Предварительная оценка для карточек каталога. Итоговый расчёт приходит от FastAPI.
export function estimatePower({ cpu, gpu, psu }, ramCount) {
  if (!cpu || !gpu) return null;
  const breakdown = {
    cpu: cpu.power_budget_w ?? cpu.base_tdp, gpu: gpu.tdp,
    motherboard: 40, ram: Math.max(1, ramCount) * 4, ssd: 8, case: 10, cooler: 5,
  };
  const load = Object.values(breakdown).reduce((sum, watts) => sum + watts, 0);
  const margin = Math.ceil(load / 4);
  return {
    power_breakdown: breakdown, estimated_wattage: load, peak_allowance: margin,
    load_percent: psu ? Math.round(load * 1000 / psu.wattage) / 10 : null,
    required_psu_wattage: Math.max(load + margin, gpu.recommended_psu_wattage),
  };
}
