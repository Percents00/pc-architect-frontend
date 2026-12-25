import { h } from "./dom.js";
import { icon } from "./icons.js";

let region;

export function mountToasts(parent) {
  region = h("div", { class: "toasts", "aria-live": "polite", "aria-atomic": "false" });
  parent.append(region);
}

export function toast(message, type = "info") {
  if (!region) return;
  const item = h("div", { class: `toast toast--${type}`, role: type === "error" ? "alert" : "status" },
    icon(type === "success" ? "check" : type === "error" ? "alert" : "info", { size: 18 }),
    h("span", { class: "toast__text" }, message),
    h("button", { type: "button", class: "icon-btn", "aria-label": "Закрыть уведомление", onClick: () => item.remove() }, icon("close", { size: 16 })));
  region.append(item);
  while (region.children.length > 4) region.firstElementChild.remove();
  setTimeout(() => item.remove(), type === "error" ? 8000 : 4500);
}
