import { h } from "../dom.js";
import { icon } from "../icons.js";
import { buildCost, priceText, rubles } from "../prices.js";
import { specs } from "../format.js";
import { confirmDiscard } from "../guards.js";
import { categoryName, slotOrder } from "../../state/catalog.js";
import { builderStore, applyPreset, DEFAULT_TITLE } from "../../state/builder.js";
import { statusMeta } from "./audit.js";
import { spinner } from "./states.js";

const presets = [
  {
    title: "Базовая сборка", summary: "Ryzen 5 5600 · RTX 4060 · 16 ГиБ DDR4 · SSD 500 ГБ",
    models: { cpu: "Ryzen 5 5600", motherboard: "B550M PRO-VDH", ssd: "NV3 500GB", gpu: "RTX 4060", ram: "KF432C16BB/8",
      psu: "GX-750", case: "Pop Mini Air", cooler: "AG400" },
  },
  {
    title: "Игровая сборка", summary: "Ryzen 5 7600 · RTX 4070 Ti SUPER · 32 ГиБ DDR5 · SSD 1 ТБ",
    models: { cpu: "7600", ssd: "NV3 1TB", motherboard: "B650M-A", gpu: "RTX 4070 Ti", ram: "KF556C40BB-16",
      psu: "GX-750", case: "North TG", cooler: "AK400" },
  },
  {
    title: "Мощная сборка", summary: "Ryzen 7 7800X3D · RTX 4080 SUPER · 64 ГиБ DDR5 · SSD 2 ТБ",
    models: { cpu: "7800X3D", ssd: "990 PRO 2TB", motherboard: "B650E-E", gpu: "RTX 4080", ram: "KF556C40BB-32",
      psu: "GX-1000", case: "Meshify 2 Lite", cooler: "AK620" },
  },
  {
    title: "Сборка с RTX 3060", summary: "Core i5-12400F · RTX 3060 · 32 ГиБ DDR4 · SSD 1 ТБ",
    models: { cpu: "12400F", motherboard: "B760M-A WIFI DDR4", gpu: "RTX 3060 VENTUS", ram: "KF432C16BB1/16",
      psu: "MAG A650BN", case: "CH560", cooler: "AG300", ssd: "NV3 1TB" },
  },
  {
    title: "Сборка с RTX 5080", summary: "Ryzen 7 9800X3D · RTX 5080 · 64 ГиБ DDR5 · SSD 2 ТБ",
    models: { cpu: "9800X3D", motherboard: "MAG B850 TOMAHAWK", gpu: "RTX 5080", ram: "KF556C40BB-32",
      psu: "PQ1000G", case: "Lancool 216X", cooler: "ASSASSIN IV", ssd: "990 PRO 2TB" },
  },
];

export function openPresets() {
  const controller = new AbortController();
  const error = h("p", { class: "form-error", role: "alert", hidden: true });
  const loading = h("p", { class: "muted", role: "status", hidden: true }, spinner("Загрузка"), " Загружаем комплектующие…");
  const list = h("div", { class: "preset-list" }, presets.map((preset) =>
    h("button", { class: "preset", type: "button", onClick: () => choose(preset) },
      h("strong", {}, preset.title), h("span", { class: "muted small" }, preset.summary))));
  const dialog = h("dialog", { class: "dialog dialog--md", "aria-labelledby": "presets-title" },
    h("div", { class: "dialog__head" },
      h("h2", { class: "dialog__title", id: "presets-title" }, "Готовые сборки"),
      h("button", { class: "icon-btn", "aria-label": "Закрыть", onClick: () => { controller.abort(); dialog.close(); } }, icon("close"))),
    h("div", { class: "dialog__body" },
      h("p", { class: "muted" }, "Выберите основу для новой сборки. Любую деталь можно заменить."), list, loading, error));

  async function choose(preset) {
    if (!(await confirmDiscard("Заменить сборку")) || !dialog.open) return;
    error.hidden = true;
    loading.hidden = false;
    list.inert = true;
    list.setAttribute("aria-busy", "true");
    try {
      await applyPreset(preset, controller.signal);
      dialog.close();
    } catch (reason) {
      if (!controller.signal.aborted) {
        error.textContent = reason.message;
        error.hidden = false;
      }
    } finally {
      loading.hidden = true;
      list.inert = false;
      list.removeAttribute("aria-busy");
    }
  }

  dialog.addEventListener("cancel", () => controller.abort());
  dialog.addEventListener("close", () => { controller.abort(); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
}

export function downloadBuild() {
  const state = builderStore.get();
  const lines = [state.title.trim() || DEFAULT_TITLE, state.description, ""];
  for (const slot of slotOrder()) {
    const model = state.components[slot];
    const quantity = slot === "ram" && model ? ` × ${state.ramCount}` : "";
    lines.push(`${categoryName(slot)} — ${model?.name ?? "не выбрано"}${quantity}`);
    if (model) lines.push(priceText(model, slot === "ram" ? state.ramCount : 1));
    if (model) lines.push(specs(model).map(({ label, value }) => `${label} ${value}`).join(" · "));
    lines.push("");
  }
  const { validation } = state;
  const cost = buildCost(state);
  lines.push(`${cost.label} — ${rubles(cost.total)} без доставки`, statusMeta(validation).label);
  if (validation.status === "ready") {
    const result = validation.result;
    lines.push(...result.issues.map(issue => issue.message));
    if (result.estimated_wattage != null) lines.push(`Расчётная нагрузка — ${result.estimated_wattage} Вт. Резерв на пики — ${result.peak_allowance} Вт.`);
    if (result.load_percent != null) lines.push(`Загрузка БП — ${result.load_percent.toLocaleString("ru")}%`);
    if (result.required_psu_wattage != null) lines.push(`Рекомендуемый БП от ${result.required_psu_wattage} Вт`);
  }
  const url = URL.createObjectURL(new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/plain;charset=utf-8" }));
  h("a", { href: url, download: "PC-Architect.txt" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
