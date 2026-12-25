/** Создание DOM без innerHTML: любой текст попадает в страницу только как textContent. */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "dataset") Object.assign(el.dataset, value);
    else if (key === "for") el.setAttribute("for", value);
    else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in el && !key.includes("-") && typeof value !== "object") el[key] = value;
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);

export function debounce(fn, ms) {
  let timer;
  const wrapped = (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

/** Перерисовывает контейнер и возвращает фокус элементу с тем же data-focus-key. */
export function rerender(container, nodes) {
  const key = container.contains(document.activeElement) ? document.activeElement.dataset?.focusKey : null;
  container.replaceChildren(...[nodes].flat(Infinity).filter(Boolean));
  if (key) container.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)?.focus();
}

/** replaceChildren, который пропускает null/false (нативный превращает null в текст «null»). */
export function setChildren(container, ...nodes) {
  container.replaceChildren(...nodes.flat(Infinity).filter((node) => node != null && node !== false));
}
