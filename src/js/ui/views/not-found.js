import { h } from "../dom.js";
import { emptyState } from "../components/states.js";

export function NotFoundView() {
  return {
    title: "Страница не найдена",
    element: h("section", { class: "page" }, h("h1", { class: "page__title", tabindex: "-1" }, "Страница не найдена"),
      emptyState({ iconName: "info", title: "Такой страницы нет", text: "Проверьте адрес или вернитесь в конструктор.",
        action: h("a", { class: "btn btn--primary", href: "#/" }, "В конструктор") })),
  };
}
