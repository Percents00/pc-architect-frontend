import { toList } from "../state/fit.js";
export { toList };

export const FIELDS = {
  storage_gb: ["Объём", " ГБ"], interface: ["Интерфейс", ""], read_mbps: ["Чтение", " МБ/с"],
  socket: ["Сокет", ""], base_tdp: ["TDP", " Вт"], supported_memory_type: ["Память", ""],
  form_factor: ["Форм-фактор", ""], ram_type: ["Память", ""], ram_slots_count: ["Слотов RAM", ""],
  length_mm: ["Длина", " мм"], tdp: ["TGP", " Вт"], recommended_psu_wattage: ["Рек. БП", " Вт"],
  memory_type: ["Тип", ""], capacity_gb: ["Модуль", " ГиБ"], height_mm: ["Высота", " мм"],
  wattage: ["Мощность", " Вт"], efficiency_certificate: ["Сертификат", ""],
  supported_motherboard_formats: ["Платы", ""], max_gpu_length_mm: ["Макс. GPU", " мм"],
  max_cooler_height_mm: ["Макс. кулер", " мм"], max_tdp_dissipation: ["Отвод", " Вт"],
  supported_sockets: ["Сокеты", ""],
};

/** Список характеристик компонента для отображения. */
export function specs(component) {
  return Object.entries(FIELDS)
    .filter(([key]) => component[key] !== undefined && component[key] !== null && component[key] !== "")
    .map(([key, [label, unit]]) => {
      const value = key === "supported_motherboard_formats" || key === "supported_sockets"
        ? toList(component[key]).join(", ") : component[key];
      return { key, label, value: `${value}${unit}` };
    });
}

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("ru", { dateStyle: "medium", timeStyle: "short" });
}

/** Разрешает только внутренние пути для параметра next. */
export const safePath = (value) => (typeof value === "string" && /^\/[A-Za-z0-9/_-]*$/.test(value) && !value.startsWith("//") ? value : "/");
