import { h, debounce, rerender } from "../dom.js";
import { icon } from "../icons.js";
import { candidateWarning } from "../../state/fit.js";
import { priceLink } from "../prices.js";
import { specs } from "../format.js";
import { fetchComponents } from "../../api/catalog.js";
import { isAbort } from "../../api/http.js";
import { categoriesStore, categoryName, slotOrder, loadCategories, remember } from "../../state/catalog.js";
import { builderStore, selectComponent, removeComponent } from "../../state/builder.js";
import { emptyState, errorState, skeletonGrid, spinner } from "./states.js";
import { toast } from "../toast.js";

const PAGE_SIZE = 12;

const safeUrl = (value) => {
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url.href : null; } catch { return null; }
};

/**
 * Каталог: фильтр категории, поиск и постраничная подгрузка с сервера.
 * Используется и на странице «Каталог», и в окне выбора компонента из конструктора.
 */
export function createCatalogBrowser({ category = "", query = "", lockCategory = false, onFilterChange, onPicked, pickLabel = "Выбрать" } = {}) {
  const view = { category, q: query, items: [], total: 0, page: 1, status: "loading", error: "" };
  let controller = null;
  let seq = 0;

  const handleSearch = debounce(() => { view.q = search.value.trim(); load(true); }, 250);
  const search = h("input", {
    type: "search", class: "input", placeholder: "Поиск по названию модели", value: query, maxLength: 100, autocomplete: "off",
    "aria-label": "Поиск по названию", onInput: handleSearch,
  });
  const chips = h("div", { class: "filter-chips", role: "group", "aria-label": "Категория" });
  const count = h("p", { class: "muted", role: "status", "aria-live": "polite" });
  const hideConflicts = h("input", { type: "checkbox", onChange: render });
  const filter = h("label", { class: "fit-filter", hidden: true }, hideConflicts, "Скрыть конфликты");
  const series = h("div", { class: "series" },
    ["RTX 30", "RTX 40", "RTX 50", "Radeon RX"].map(keyword =>
      h("button", { type: "button", class: "chip-btn", onClick: () => {
        handleSearch.cancel();
        search.value = view.q = view.q === keyword ? "" : keyword;
        load(true);
      } }, keyword)));
  const sort = h("select", { "aria-label": "Сортировка", class: "price-sort", onChange: render },
    h("option", { value: "" }, "По умолчанию"),
    h("option", { value: "asc" }, "Сначала дешевле"),
    h("option", { value: "desc" }, "Сначала дороже"));
  const results = h("div", { class: "results" });
  const element = h("div", { class: "browser" },
    h("div", { class: "browser__filters" },
      h("label", { class: "search" }, icon("search", { size: 18 }), search),
      lockCategory ? null : chips, series),
    h("div", { class: "result-count" }, count, filter, sort), results);

  function renderChips() {
    if (lockCategory) return;
    const options = [["", "Все"], ...slotOrder().map((slug) => [slug, categoryName(slug)])];
    rerender(chips, options.map(([slug, label]) =>
      h("button", { type: "button", class: `chip-btn${view.category === slug ? " is-active" : ""}`, "aria-pressed": String(view.category === slug), "aria-label": label, "data-focus-key": `category-${slug}`,
        onClick: () => {
          if (view.category === "gpu" && [...series.children].some(b => b.textContent === view.q)) view.q = search.value = "";
          view.category = slug; renderChips(); load(true); } }, slug && icon(slug, { size: 16 }), label.replace(/\s*\(.+?\)$/, ""))));
  }

  function card({ item, warning }) {
    const current = builderStore.get().components[item.category];
    const selected = current?.id === item.id;
    const link = safeUrl(item.source_url);
    return h("article", { class: `tile${selected ? " is-selected" : ""}` },
      h("div", { class: "tile__top" },
        h("span", { class: "tile__cat" }, icon(item.category, { size: 16 }), categoryName(item.category)),
        selected && h("span", { class: "badge badge--success" }, "В сборке")),
      h("div", { class: "tile__art" }, h("img", { src: `/assets/${item.category}.webp`, alt: "", width: 112, height: 112 })),
      h("h3", { class: "tile__name" }, item.name),
      h("ul", { class: "chips" }, specs(item).map((s) => h("li", { class: "chip" }, h("span", { class: "chip__k" }, s.label), s.value))),
      warning && h("p", { class: "issue" }, icon("alert", { size: 16 }), warning),
      Boolean(item.spec_note) && h("p", { class: "small muted" }, item.spec_note),
      priceLink(item),
      h("div", { class: "tile__actions" },
        selected
          ? (onPicked ? h("button", { type: "button", class: "btn btn--secondary btn--sm", disabled: true }, "Выбрано")
            : h("button", { type: "button", class: "btn btn--ghost-danger btn--sm", "data-focus-key": `pick-${item.id}`, onClick: () => { removeComponent(item.category); toast(`Удалено из сборки: ${item.name}`); } }, "Убрать из сборки"))
          : h("button", { type: "button", class: "btn btn--primary btn--sm", "data-focus-key": `pick-${item.id}`, onClick: () => pick(item) },
            current ? "Заменить" : (onPicked ? pickLabel : "Добавить в сборку")),
        link && h("a", { class: "link-ext", href: link, target: "_blank", rel: "noopener noreferrer" }, "Источник", icon("external", { size: 14 }))));
  }

  function pick(item) {
    const replaced = builderStore.get().components[item.category];
    selectComponent(item);
    if (onPicked) onPicked(item);
    else toast(replaced ? `Заменено: ${replaced.name} → ${item.name}` : `Добавлено в сборку: ${item.name}`, "success");
  }

  function render() {
    series.hidden = view.category !== "gpu";
    for (const button of series.children) {
      const active = view.q === button.textContent;
      button.setAttribute("aria-pressed", String(active));
      button.classList.toggle("is-active", active);
    }
    const items = view.items.map(item => ({ item, warning: candidateWarning(item, builderStore.get()) }));
    const visible = hideConflicts.checked ? items.filter(entry => !entry.warning) : items;
    sort.hidden = items.length < 2 || items.length < view.total;
    if (!sort.hidden && sort.value) {
      const direction = sort.value === "asc" ? 1 : -1;
      visible.sort((a, b) => {
        const left = a.item.price_rub, right = b.item.price_rub;
        if (left == null || right == null) return Number(left == null) - Number(right == null);
        return (left - right) * direction;
      });
    }
    filter.hidden = !hideConflicts.checked && !items.some(entry => entry.warning);
    count.textContent = view.status === "ready" || view.status === "more" ? `Найдено: ${view.total}` : "";
    if (hideConflicts.checked && items.length) count.textContent = `Показано ${visible.length} из ${view.total}`;
    if (view.status === "loading") return rerender(results, [skeletonGrid(PAGE_SIZE / 2)]);
    if (view.status === "error" && !view.items.length) {
      return rerender(results, errorState({ message: view.error, onRetry: () => load(true) }));
    }
    if (!view.items.length) {
      return rerender(results, emptyState({
        title: "Ничего не найдено",
        text: view.q || view.category ? "Измените поисковый запрос или выберите другую категорию." : "В каталоге пока нет комплектующих.",
        action: (view.q || (view.category && !lockCategory)) && h("button", { type: "button", class: "btn btn--secondary", onClick: reset }, "Сбросить фильтры"),
      }));
    }
    const more = view.items.length < view.total;
    rerender(results, [
      visible.length ? h("div", { class: "card-grid" }, visible.map(card))
        : emptyState({ title: "Все показанные модели конфликтуют со сборкой", text: "Снимите фильтр, чтобы посмотреть причины." }),
      view.status === "error" && h("div", { class: "inline-alert inline-alert--danger", role: "alert" }, icon("alert", { size: 18 }), h("p", {}, view.error)),
      more && h("div", { class: "browser__more" }, h("button", { type: "button", class: "btn btn--secondary", disabled: view.status === "more", onClick: () => load(false) },
        view.status === "more" ? [spinner("Загрузка"), "Загружаем…"] : `Показать ещё (${view.total - view.items.length})`)),
    ]);
  }

  function reset() {
    hideConflicts.checked = false;
    view.q = "";
    search.value = "";
    if (!lockCategory) view.category = "";
    renderChips();
    load(true);
  }

  async function load(fresh) {
    controller?.abort();
    controller = new AbortController();
    const mine = ++seq;
    const page = fresh ? 1 : view.page + 1;
    if (fresh) { view.items = []; view.total = 0; }
    view.status = fresh ? "loading" : "more";
    view.error = "";
    render();
    onFilterChange?.({ category: view.category, q: view.q });
    try {
      const data = await fetchComponents({ category: view.category, q: view.q, page, pageSize: view.category ? 48 : PAGE_SIZE, signal: controller.signal });
      if (mine !== seq) return;
      remember(data.items);
      view.items = fresh ? data.items : [...view.items, ...data.items];
      view.total = data.total;
      view.page = page;
      view.status = "ready";
    } catch (error) {
      if (mine !== seq || isAbort(error)) return;
      view.status = "error";
      view.error = error.message;
    }
    render();
  }

  const stops = [
    categoriesStore.subscribe(() => renderChips()),
    builderStore.subscribe((s, prev) => { if (s.components !== prev.components && view.status !== "loading") render(); }),
  ];
  renderChips();
  loadCategories();
  load(true);

  return { element, focus: () => search.focus(), destroy() { handleSearch.cancel(); controller?.abort(); seq++; stops.forEach((stop) => stop()); } };
}
