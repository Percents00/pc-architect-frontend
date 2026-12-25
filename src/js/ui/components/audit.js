import { h } from "../dom.js";
import { icon } from "../icons.js";
import { spinner } from "./states.js";

export function statusMeta({ status, result }) {
  if (status === "error") return { tone: "danger", label: "Проверка недоступна" };
  if (status === "idle") return { tone: "neutral", label: "Нет компонентов" };
  if (status === "loading") return { tone: "neutral", label: "Проверяем…" };
  return {
    compatible: { tone: "success", label: "Совместимо" },
    incompatible: { tone: "danger", label: "Есть конфликты" },
    incomplete: { tone: "neutral", label: "Сборка не завершена" },
  }[result.status];
}

export function renderAudit(validation, { onRetry }) {
  const { status, error } = validation;
  const result = status === "ready" ? validation.result : null;
  const meta = statusMeta(validation);
  const compatibility = h("div", { class: "metric" },
    h("h3", {}, icon("shield", { size: 19 }), "Совместимость"),
    h("span", { class: `verdict verdict--${meta.tone}`, role: "status" },
      status === "loading" && spinner("Проверяем"), meta.label));

  const issues = result?.issues.length ? h("ul", { class: "issue-list" },
    result.issues.map(({ message }) => h("li", { class: "issue" }, icon("alert", { size: 16 }), message))) : null;
  const failure = status === "error" && h("div", { class: "inline-alert inline-alert--danger", role: "alert" },
    h("div", {}, h("p", {}, error),
      h("button", { type: "button", class: "btn btn--secondary btn--sm", onClick: onRetry }, "Повторить проверку")));

  const load = result?.estimated_wattage;
  const watts = result?.psu_wattage;
  const minimum = result?.required_psu_wattage;
  const percent = result?.load_percent;
  const overload = watts && minimum > watts;
  const power = h("div", { class: "metric power" },
    h("h3", {}, icon("bolt", { size: 19 }), watts ? `Нагрузка БП · ${watts} Вт` : "Расчётная нагрузка"),
    h("strong", { class: "power__value" }, load == null ? "— Вт" : `${load} Вт`,
      percent != null && h("span", { class: overload ? "over" : "" }, ` · ${percent.toLocaleString("ru")}%`)));
  const meter = watts && load != null ? h("progress", {
    class: overload ? "over" : "", max: watts, value: load, "aria-label": "Нагрузка на блок питания",
    "aria-valuetext": `${load} из ${watts} Вт, ${percent.toLocaleString("ru")}%`,
  }) : null;
  const names = { cpu: "Процессор", gpu: "Видеокарта", motherboard: "Материнская плата",
    ram: "Оперативная память", ssd: "SSD", case: "Вентиляторы корпуса", cooler: "Охлаждение CPU" };
  const details = load != null ? h("div", { class: "power-info" }, meter,
    h("details", {},
      h("summary", {}, `БП от ${minimum} Вт · расчёт мощности`),
      h("dl", {}, Object.entries(result.power_breakdown).map(([key, value]) => [
        h("dt", {}, names[key]), h("dd", {}, `${value} Вт`)])),
      h("p", {}, `На пики заложено ещё 25% (+${result.peak_allowance} Вт). С учётом резерва — ${load + result.peak_allowance} Вт. Берём большее из этого значения и рекомендации для видеокарты.`),
      h("p", {}, "Оценка под нагрузкой, без разгона. Заложены плата, минимум один модуль памяти, один SSD и вентиляторы, даже если они ещё не выбраны. Реальные пики зависят от оборудования.")))
    : result && h("p", { class: "power-info" }, "Для расчёта выберите процессор и видеокарту.");
  return [compatibility, failure, issues, power, details];
}
