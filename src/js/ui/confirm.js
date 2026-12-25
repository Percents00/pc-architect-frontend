import { h } from "./dom.js";

/** Модальное подтверждение на <dialog>. Возвращает Promise<boolean>. */
export function confirmDialog({ title, message, confirmLabel = "Подтвердить", cancelLabel = "Отмена", danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const dialog = h("dialog", { class: "dialog dialog--sm", "aria-labelledby": "confirm-title" },
      h("form", { method: "dialog", class: "dialog__body" },
        h("h2", { id: "confirm-title", class: "dialog__title" }, title),
        h("p", { class: "muted" }, message),
        h("div", { class: "dialog__actions" },
          h("button", { type: "submit", class: "btn btn--ghost", value: "cancel" }, cancelLabel),
          h("button", { type: "submit", class: `btn ${danger ? "btn--danger" : "btn--primary"}`, value: "ok", onClick: () => { result = true; } }, confirmLabel))));
    dialog.addEventListener("close", () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('[value="cancel"]').focus();
  });
}
