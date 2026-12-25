import { h } from "../dom.js";
import { icon } from "../icons.js";
import { FIELDS } from "../format.js";
import { categoryName } from "../../state/catalog.js";
import { bannerContent } from "./banner.js";

export function selectInput(label, choices, current) {
  return h("select", { class: "input", "aria-label": label },
    choices.map(([value, name]) => h("option", { value, selected: value === current }, name)));
}

const labelFor = (text, control) => h("label", { class: "field" }, h("span", { class: "field__label" }, text), control);

function input(name, label, value, attrs = {}) {
  return labelFor(label, h("input", { class: "input", name, value: value ?? "", required: true, ...attrs }));
}

export function popup(parent, title, ...content) {
  const dialog = h("dialog", { class: "dialog admin-dialog", "aria-labelledby": "admin-title" },
    h("div", { class: "dialog__head" },
      h("h2", { id: "admin-title", class: "dialog__title" }, title),
      h("button", { class: "icon-btn", "aria-label": "Закрыть", onClick: () => dialog.close() }, icon("close"))),
    ...content);
  parent.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.showModal();
  return dialog;
}

function editor(parent, title, fields, save) {
  const error = h("p", { class: "form-error", role: "alert", hidden: true });
  const button = h("button", { class: "btn btn--primary", type: "submit" }, "Сохранить");
  const form = h("form", { class: "dialog__body" }, fields, error,
    h("div", { class: "dialog__actions" },
      h("button", { type: "button", class: "btn btn--ghost", onClick: () => dialog.close() }, "Отмена"), button));
  const dialog = popup(parent, title, form);
  form.onsubmit = async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    error.hidden = true;
    try {
      await save(Object.fromEntries(new FormData(form)));
      dialog.close();
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      button.disabled = false;
      const name = Object.keys(e.fields ?? {})[0];
      form.elements.namedItem(name)?.focus();
    }
  };
  form.querySelector("input")?.focus();
  return form;
}

export function bannerEditor(parent, item, save) {
  const preview = h("div", { class: "promo admin-preview" });
  let image = item?.image || "";
  const file = h("input", { type: "file", class: "promo-file", accept: "image/png,image/jpeg,image/webp" });
  const remove = h("button", { type: "button", class: "btn btn--ghost-danger btn--sm", onClick: () => {
    file.value = "";
    file.setCustomValidity("");
    image = "";
    render();
  } }, "Убрать изображение");
  const form = editor(parent, item ? "Изменить объявление" : "Новое объявление", [
    preview,
    input("title", "Заголовок", item?.title, { maxLength: 70, placeholder: "Название сервиса или предложения" }),
    input("subtitle", "Описание", item?.subtitle, { required: false, maxLength: 120, placeholder: "Коротко о предложении" }),
    input("target_url", "Сайт рекламодателя", item?.target_url, { type: "url", maxLength: 1000, pattern: "https://.+", placeholder: "https://example.com" }),
    h("div", { class: "field" },
      labelFor("Изображение баннера (необязательно)", file),
      h("p", { class: "muted small" }, "PNG, JPEG или WebP до 2 МБ. Рекомендуемый размер — 1200 × 200 пикселей."),
      remove),
    h("label", { class: "admin-check" }, h("input", { type: "checkbox", name: "active", checked: item?.active ?? true }), "Показывать на сайте"),
  ], data => save({ ...data, image, active: Boolean(data.active) }));

  function render() {
    const data = Object.fromEntries(new FormData(form));
    remove.hidden = !image && !file.files.length;
    preview.replaceChildren(bannerContent({ ...data, image, title: data.title || "Название сервиса" }, true));
  }
  file.onchange = () => {
    const selected = file.files[0];
    if (!selected) return;
    function fail(message) {
      file.setCustomValidity(message);
      file.reportValidity();
      remove.hidden = false;
    }
    if (!["image/png", "image/jpeg", "image/webp"].includes(selected.type)) return fail("Выберите PNG, JPEG или WebP.");
    if (selected.size > 2 * 1024 * 1024) return fail("Выберите файл до 2 МБ.");
    file.setCustomValidity("Дождитесь загрузки изображения.");
    const reader = new FileReader();
    reader.onload = async () => {
      const photo = new Image();
      photo.src = reader.result;
      try {
        await photo.decode();
        if (file.files[0] !== selected) return;
        image = reader.result;
        file.setCustomValidity("");
        render();
      } catch {
        if (file.files[0] === selected) fail("Не удалось открыть изображение.");
      }
    };
    reader.onerror = () => fail("Не удалось прочитать файл.");
    reader.readAsDataURL(selected);
  };
  form.oninput = render;
  render();
}

export function categoryEditor(parent, item, save) {
  editor(parent, "Изменить категорию", [
    input("name", "Название", item.name, { maxLength: 120 }),
    input("display_order", "Порядок показа", item.display_order, { type: "number", min: 0, max: 32767 }),
  ], data => save({ ...data, display_order: Number(data.display_order) }));
}

export function componentEditor(parent, slug, schema, item, save) {
  const specs = Object.entries(schema);
  const optional = { required: false };
  const url = { ...optional, type: "url", pattern: "https://.+", maxLength: 1000, placeholder: "https://…" };
  editor(parent, (item ? "Изменить" : "Добавить") + " · " + categoryName(slug), [
    input("name", "Название модели", item?.name, { maxLength: 255 }),
    h("div", { class: "admin-fields" }, specs.map(([key, kind]) => {
      const [label, unit] = FIELDS[key] ?? ["Пиковая мощность", " Вт"];
      const attrs = kind === "number" ? { type: "number", min: 1, max: 32767, required: key !== "power_budget_w" }
        : { maxLength: kind === "list" ? 1000 : 80 };
      const hint = kind === "list" ? " через запятую" : unit ? "," + unit : "";
      return input(key, label + hint, kind === "list" ? item?.[key]?.join(", ") : item?.[key], attrs);
    })),
    input("price_rub", "Цена, ₽", item?.price_rub, { ...optional, type: "number", min: 1, max: 9999999 }),
    input("price_url", "Ссылка на магазин", item?.price_url, url),
    input("source_url", "Источник характеристик", item?.source_url, url),
    labelFor("Примечание", h("textarea", { class: "input", name: "spec_note", maxLength: 2000, rows: 2, value: item?.spec_note ?? "" })),
  ], data => {
    const values = {};
    for (const [key, kind] of specs) {
      const value = data[key].trim();
      values[key] = kind === "number" ? (value ? Number(value) : null)
        : kind === "list" ? value.split(",").map(s => s.trim()).filter(Boolean) : value;
      delete data[key];
    }
    return save({ ...data, price_rub: Number(data.price_rub) || null, specs: values });
  });
}
