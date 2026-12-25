import { h } from "../dom.js";
import { icon } from "../icons.js";
import { priceLink } from "../prices.js";
import { specs } from "../format.js";
import { categoryName } from "../../state/catalog.js";
import { MAX_RAM } from "../../state/builder.js";

function slotHint(slot, { cpu, motherboard, gpu, case: chassis }) {
  const hint = {
    cpu: motherboard?.socket && `Сокет платы — ${motherboard.socket}`,
    motherboard: cpu?.socket && `Сокет процессора — ${cpu.socket}`,
    gpu: chassis?.max_gpu_length_mm && `Длина до ${chassis.max_gpu_length_mm} мм`,
    ram: motherboard?.ram_type || cpu?.supported_memory_type,
    psu: gpu?.recommended_psu_wattage && `Видеокарте нужен БП от ${gpu.recommended_psu_wattage} Вт`,
    case: motherboard?.form_factor && `Формат платы — ${motherboard.form_factor}`,
    cooler: cpu?.socket && `Сокет ${cpu.socket} · TDP ${cpu.base_tdp} Вт`,
  };
  return hint[slot] || "Компонент не выбран";
}

export function slotCard({ slot, components, ramCount, boardSlots, conflicts, onChoose, onRemove, onRam }) {
  const component = components[slot];
  const filled = Boolean(component);
  const name = categoryName(slot);

  let ram = null;
  if (slot === "ram" && component) {
    const input = h("input", {
      type: "number", min: 1, max: MAX_RAM, step: 1, value: String(ramCount), class: "stepper__input",
      "aria-label": "Количество модулей RAM", "data-focus-key": "ram-count",
      onChange: (event) => { if (!onRam(event.target.value)) event.target.value = String(ramCount); },
    });
    const total = component.capacity_gb ? ` · всего ${component.capacity_gb * ramCount} ГиБ` : "";
    ram = h("div", { class: "ram-row" },
      h("span", { class: "ram-row__label" }, "Модулей"),
      h("div", { class: "stepper" },
        h("button", { type: "button", class: "stepper__btn", "aria-label": "Уменьшить количество модулей", "data-focus-key": "ram-dec",
          disabled: ramCount <= 1, onClick: () => onRam(ramCount - 1) }, "−"),
        input,
        h("button", { type: "button", class: "stepper__btn", "aria-label": "Увеличить количество модулей", "data-focus-key": "ram-inc",
          disabled: ramCount >= MAX_RAM, onClick: () => onRam(ramCount + 1) }, "+")),
      h("span", { class: "muted ram-row__note" }, `${total}${boardSlots ? ` · слотов на плате: ${boardSlots}` : ""}`.replace(/^ · /, "")));
  }

  return h("li", { class: `slot ${filled ? "is-filled" : "is-empty"}${conflicts?.length ? " has-conflict" : ""}`, dataset: { slot } },
    h("img", { class: "slot__image", alt: "", src: `/assets/${slot}.webp`, width: 76, height: 76 }),
    h("div", { class: "slot__body" },
      h("h2", { class: "slot__label" }, name.replace(/\s*\(.+?\)$/, "")),
      filled ? h("h3", { class: "slot__name" }, component.name)
        : h("p", { class: "slot__name is-placeholder" }, slotHint(slot, components)),
      filled && h("ul", { class: "chips" }, specs(component).map((item) => h("li", { class: "chip" }, h("span", { class: "chip__k" }, item.label), item.value))),
      ram,
      filled && priceLink(component, slot === "ram" ? ramCount : 1),
      conflicts?.length ? h("ul", { class: "slot__conflicts" }, conflicts.map((text) => h("li", {}, icon("alert", { size: 14 }), text))) : null),
    h("div", { class: "slot__actions" },
      h("button", { type: "button", class: `btn ${filled ? "btn--secondary" : "btn--pick"} btn--sm`, "data-focus-key": `choose-${slot}`,
        "aria-label": `${filled ? "Заменить" : "Выбрать"}: ${name}`, onClick: () => onChoose(slot) },
      icon(filled ? "refresh" : "plus", { size: 17 }), h("span", {}, filled ? "Заменить" : "Выбрать")),
      filled && h("button", { type: "button", class: "icon-btn remove", "data-focus-key": `remove-${slot}`,
        "aria-label": `Удалить: ${name}`, onClick: () => onRemove(slot) }, icon("trash", { size: 18 }))));
}
