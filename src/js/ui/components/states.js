import { h } from "../dom.js";
import { icon } from "../icons.js";

export const spinner = (label) => h("span", { class: "spinner", role: "status", "aria-label": label ?? "Загрузка" });

export function skeletonBlock(rows = 3) {
  return h("div", { class: "skeleton-stack", "aria-hidden": "true" },
    Array.from({ length: rows }, () => h("div", { class: "skeleton skeleton--card" })));
}

export function skeletonGrid(count = 6) {
  return h("div", { class: "card-grid", "aria-hidden": "true" },
    Array.from({ length: count }, () => h("div", { class: "skeleton skeleton--tile" })));
}

export function emptyState({ iconName = "search", title, text, action }) {
  return h("div", { class: "state state--empty" },
    h("div", { class: "state__icon" }, icon(iconName, { size: 28 })),
    h("h3", { class: "state__title" }, title),
    text && h("p", { class: "muted" }, text),
    action);
}

export function errorState({ message, onRetry, retryLabel = "Повторить" }) {
  return h("div", { class: "state state--error", role: "alert" },
    h("div", { class: "state__icon" }, icon("alert", { size: 28 })),
    h("h3", { class: "state__title" }, "Не удалось загрузить данные"),
    h("p", { class: "muted" }, message),
    onRetry && h("button", { type: "button", class: "btn btn--secondary", onClick: onRetry }, icon("refresh", { size: 16 }), retryLabel));
}
