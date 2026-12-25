import { estimatePower } from "./power.js";

/** Каталог возвращает списки массивами, тестовые данные — также строками. */
export function toList(value) {
  const values = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return values.map(item => String(item).replace(/\s*\(.*\)\s*$/, "").trim()).filter(Boolean);
}

// Эти ограничения зависят от размеров и креплений, которых нет в ответе проверки API.
export function fitIssues({ cpu, motherboard, gpu, case: chassis, cooler }) {
  const issues = [];
  const formats = toList(chassis?.supported_motherboard_formats);
  const sockets = toList(cooler?.supported_sockets);
  if (motherboard?.form_factor && formats.length && !formats.includes(motherboard.form_factor)) {
    issues.push({ slots: ["case", "motherboard"], message: `Корпус не поддерживает платы ${motherboard.form_factor}.` });
  }
  if (chassis?.max_gpu_length_mm != null && gpu?.length_mm > chassis.max_gpu_length_mm) {
    issues.push({ slots: ["case", "gpu"], message: `Видеокарта длиннее допустимых ${chassis.max_gpu_length_mm} мм.` });
  }
  if (chassis?.max_cooler_height_mm != null && cooler?.height_mm > chassis.max_cooler_height_mm) {
    issues.push({ slots: ["case", "cooler"], message: `Кулер выше допустимых ${chassis.max_cooler_height_mm} мм.` });
  }
  if (cpu?.socket && sockets.length && !sockets.includes(cpu.socket)) {
    issues.push({ slots: ["cooler", "cpu"], message: `Кулер не поддерживает сокет ${cpu.socket}.` });
  }
  if (cooler?.max_tdp_dissipation != null && cpu?.base_tdp > cooler.max_tdp_dissipation) {
    issues.push({ slots: ["cooler", "cpu"], message: `Кулер рассчитан на мощность до ${cooler.max_tdp_dissipation} Вт.` });
  }
  return issues;
}

// Предварительная подсказка без сетевого запроса на каждую карточку.
// После выбора проверка сокета, памяти и питания всегда выполняется на сервере.
export function candidateWarning(item, { components, ramCount }) {
  const slot = item.category;
  const parts = { ...components, [slot]: item };
  const { cpu, motherboard, ram, psu, gpu } = parts;
  const relates = (...slots) => slots.includes(slot);
  if (relates("cpu", "motherboard") && cpu && motherboard && cpu.socket !== motherboard.socket) {
    return `Сокеты не совпадают (${cpu.socket} и ${motherboard.socket}).`;
  }
  if (relates("cpu", "ram") && cpu && ram && !toList(cpu.supported_memory_type).includes(ram.memory_type)) {
    return `Процессору нужна память ${cpu.supported_memory_type}.`;
  }
  if (relates("motherboard", "ram") && motherboard && ram) {
    if (motherboard.ram_type !== ram.memory_type) return `Плате нужна память ${motherboard.ram_type}.`;
    if (ramCount > motherboard.ram_slots_count) return "На плате не хватает слотов памяти.";
  }
  if (relates("psu", "cpu", "gpu", "ram") && psu && cpu && gpu) {
    const minimum = estimatePower(parts, ramCount).required_psu_wattage;
    if (psu.wattage < minimum) return `Нужен блок питания от ${minimum} Вт.`;
  }
  return fitIssues(parts).find(issue => issue.slots.includes(slot))?.message;
}
