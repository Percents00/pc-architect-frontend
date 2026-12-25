import { h } from "../dom.js";
import { createCatalogBrowser } from "../components/catalog-browser.js";
import { replaceQuery } from "../router.js";
import { bannerStrip } from "../components/banner.js";

export function CatalogView({ query }) {
  const browser = createCatalogBrowser({
    category: query.get("category") ?? "",
    query: query.get("q") ?? "",
    onFilterChange: ({ category, q }) => replaceQuery({ category, q }),
  });
  const element = h("section", { class: "page" },
    h("div", { class: "page__head" },
      h("h1", { class: "page__title", tabindex: "-1" }, "Каталог комплектующих")),
    bannerStrip(1), browser.element);
  return { element, title: "Каталог", destroy: () => browser.destroy() };
}
