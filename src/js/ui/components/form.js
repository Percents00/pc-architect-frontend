import { h } from "../dom.js";
import { icon } from "../icons.js";

/** Поле формы с подписью, подсказкой и областью ошибки (aria-describedby / aria-invalid). */
export function field({ id, label, hint, type = "text", password = false, ...inputAttrs }) {
  const error = h("p", { class: "field__error", id: `${id}-error`, hidden: true });
  const input = h("input", { type, id, class: "input", "aria-describedby": `${hint ? `${id}-hint ` : ""}${id}-error`, ...inputAttrs });
  let control = input;
  if (password) {
    const toggle = h("button", { type: "button", class: "icon-btn field__toggle", "aria-label": "Показать пароль", "aria-pressed": "false",
      onClick: () => {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        toggle.setAttribute("aria-pressed", String(show));
        toggle.setAttribute("aria-label", show ? "Скрыть пароль" : "Показать пароль");
        toggle.replaceChildren(icon(show ? "eyeOff" : "eye", { size: 18 }));
      } }, icon("eye", { size: 18 }));
    control = h("div", { class: "field__password" }, input, toggle);
  }
  const element = h("div", { class: "field" },
    h("label", { for: id, class: "field__label" }, label), control,
    hint && h("p", { class: "field__hint muted", id: `${id}-hint` }, hint), error);
  return {
    element, input,
    setError(text) {
      error.hidden = !text;
      error.textContent = text ?? "";
      if (text) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    },
  };
}

/** Раскладывает ошибки сервера по полям; всё остальное возвращает как общее сообщение. */
export function applyServerErrors(error, fields) {
  const rest = [];
  for (const [name, messages] of Object.entries(error.fields ?? {})) {
    const list = [messages].flat().map(String);
    if (fields[name]) fields[name].setError(list.join(" "));
    else rest.push(...list);
  }
  const placed = Object.keys(error.fields ?? {}).some((name) => fields[name]);
  return rest.length ? rest.join(" ") : (placed ? "Проверьте выделенные поля." : error.message);
}
