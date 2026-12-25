import { authRequest } from "../../api/auth.js";
import { fetchComponents } from "../../api/catalog.js";
import { SLOTS, loadCategories, categoriesStore, categoryName, getComponent, remember, forget } from "../../state/catalog.js";
import { builderStore, scheduleValidation, removeComponent } from "../../state/builder.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";
import { rubles } from "../prices.js";
import { formatDate } from "../format.js";
import { toast } from "../toast.js";
import { confirmDialog } from "../confirm.js";
import { bannerContent } from "../components/banner.js";
import { emptyState, errorState, skeletonBlock } from "../components/states.js";
import { bannerEditor, componentEditor, categoryEditor, popup, selectInput } from "../components/admin-forms.js";

const tabs = {
  banners: ["Реклама", "campaign"], components: ["Комплектующие", "cpu"],
  categories: ["Категории", "grid"], users: ["Пользователи", "user"], builds: ["Сборки", "layers"],
};

function button(title, symbol, onClick, style = "secondary") {
  return h("button", { class: "btn btn--sm btn--" + style, onClick }, symbol && icon(symbol, { size: 16 }), title);
}

function tool(label, symbol, onClick) {
  return h("button", { class: "icon-btn" + (symbol === "trash" ? " remove" : ""), title: label, "aria-label": label, onClick }, icon(symbol, { size: 18 }));
}

function row(title, detail, actions, image) {
  return h("li", { class: "admin-row" },
    image && h("img", { alt: "", src: "/assets/" + image + ".webp", width: 54, height: 48 }),
    h("div", { class: "admin-info" }, h("strong", {}, title), h("p", { class: "muted small" }, detail)),
    h("div", { class: "admin-actions" }, actions));
}

function badge(text, on) {
  return h("span", { class: "badge badge--" + (on ? "success" : "neutral") }, text);
}

export function AdminView() {
  const tabsBar = h("nav", { class: "admin-tabs", "aria-label": "Разделы управления" });
  const panel = h("section", { class: "panel admin-panel" });
  const status = h("span", { class: "admin-status small", role: "status" });
  let clearStatus;
  const element = h("section", { class: "page admin" },
    h("div", { class: "section-head" },
      h("h1", { class: "page__title", tabindex: "-1" }, "Админ-панель"), status), tabsBar, panel);
  let tab = "banners", slug = "cpu", search = "", version = 0;
  let schema;
  const controller = new AbortController();
  const api = (path, method = "GET", body) => authRequest("/api/admin/" + path, { method, body, signal: controller.signal });

  function showTabs(counts) {
    tabsBar.replaceChildren(...Object.entries(tabs).map(([key, [title, symbol]]) =>
      h("button", { class: "admin-tab", "aria-pressed": String(tab === key), onClick: () => {
        if (tab !== key) { tab = key; search = ""; load(); }
      } }, icon(symbol), h("span", {}, title), h("strong", { title: key === "banners" ? "Активные баннеры" : title },
        key === "categories" ? SLOTS.length : counts[key]))));
  }

  async function save(path, method, body, success) {
    const data = await api(path, method, body);
    if (path.startsWith("categories/")) await loadCategories(true);
    if (path.startsWith("components/")) {
      const id = data?.id ?? path.split("/")[2];
      if (data) remember([data]); else forget(id);
      const state = builderStore.get();
      const slot = path.split("/")[1];
      if (state.components[slot]?.id === id) {
        if (data) {
          builderStore.set({ components: { ...state.components, [slot]: data } });
          scheduleValidation();
        } else removeComponent(slot);
      }
    }
    status.textContent = success ?? "Сохранено";
    clearTimeout(clearStatus);
    clearStatus = setTimeout(() => { status.textContent = ""; }, 3000);
    load();
  }

  async function action(event, callback, confirmation) {
    const control = event.currentTarget;
    if (confirmation && !(await confirmDialog(confirmation))) return;
    if (!control.isConnected) return;
    control.disabled = true;
    try { await callback(); }
    catch (e) { if (element.isConnected) toast(e.message, "error"); }
    finally { control.disabled = false; }
  }

  function deleteTool(path, name, onDeleted) {
    return tool("Удалить", "trash", event => action(event, async () => {
      await save(path, "DELETE", undefined, "Удалено.");
      onDeleted?.();
    }, { title: "Удалить запись?", message: "«" + name + "» будет удалено без возможности восстановления.",
      confirmLabel: "Удалить", danger: true }));
  }

  function editBanner(item) {
    bannerEditor(element, item, data => save(item ? "banners/" + item.id + "/" : "banners/", item ? "PATCH" : "POST", data));
  }

  function bannerRow(item) {
    const { id, ...fields } = item;
    const path = "banners/" + id + "/";
    return h("li", { class: "admin-banner" },
      h("div", { class: "promo" }, bannerContent(item, true)),
      h("div", { class: "admin-banner__footer" },
        badge(item.active ? "Показывается" : "Скрыт", item.active),
        h("span", { class: "muted small admin-url", title: item.target_url }, item.target_url),
        h("div", { class: "admin-actions" },
          button(item.active ? "Скрыть" : "Показать", item.active ? "eyeOff" : "eye", event => action(event, () =>
            save(path, "PATCH", { ...fields, active: !item.active })), "ghost"),
          tool("Изменить", "edit", () => editBanner(item)), deleteTool(path, item.title))));
  }

  function editModel(item) {
    const path = "components/" + slug + "/";
    componentEditor(element, slug, schema[slug], item, data => save(item ? path + item.id + "/" : path, item ? "PATCH" : "POST", data));
  }

  function modelRow(item) {
    return row(item.name, item.price_rub ? rubles(item.price_rub) : "Нет цены", [
      tool("Изменить", "edit", () => editModel(item)),
      deleteTool("components/" + slug + "/" + item.id + "/", item.name),
    ], slug);
  }

  function categoryRow(item) {
    return row(item.name, "Порядок показа · " + item.display_order,
      tool("Изменить", "edit", () => categoryEditor(element, item, data =>
        save("categories/" + item.code_slug + "/", "PATCH", data))), item.code_slug);
  }

  function userRow(user) {
    const active = user.is_active;
    const label = active ? "Заблокировать" : "Разблокировать";
    const path = "users/" + user.id + "/";
    return row(user.username, user.email + " · " + formatDate(user.date_joined), user.is_staff ? badge("Администратор", true) : [
      !active && badge("Заблокирован", false),
      active && button("Назначить администратором", "shield", event => action(event, () =>
        save(path + "make-admin/", "POST", undefined, "Права администратора выданы."), {
          title: "Выдать права администратора?",
          message: user.email + " получит полный доступ к панели управления, включая выдачу прав другим пользователям.",
          confirmLabel: "Выдать права",
        })),
      button(label, null, event => action(event, () =>
        save(path, "PATCH", { is_active: !active }), {
          title: label + " пользователя?", message: active ? "Все сеансы " + user.username + " завершатся." : user.username + " сможет снова войти.",
          confirmLabel: label, danger: active,
        }), active ? "ghost-danger" : "secondary"),
    ]);
  }

  async function showBuild(item) {
    const parts = SLOTS.filter(slot => item.selection[slot + "_id"]);
    const models = await Promise.all(parts.map(slot => getComponent(item.selection[slot + "_id"])));
    if (!element.isConnected) return;
    popup(element, item.title, h("div", { class: "dialog__body" },
      h("p", { class: "muted" }, item.username + " · " + formatDate(item.updated_at)),
      item.description && h("p", {}, item.description),
      models.length ? h("ul", {}, models.map(model => row(model.name, categoryName(model.category),
        model.category === "ram" ? item.selection.ram_count + " шт." : null, model.category))) : h("p", {}, "Нет комплектующих.")));
  }

  function buildRow(item) {
    return row(item.title, item.username + " · " + formatDate(item.updated_at), [
      tool("Просмотреть", "eye", event => action(event, () => showBuild(item))),
      deleteTool("builds/" + item.id + "/", item.title, () => {
        if (builderStore.get().buildId === item.id) builderStore.set({ buildId: null, dirty: true });
      }),
    ]);
  }

  async function getItems() {
    if (tab === "categories") return categoriesStore.get().items;
    if (tab !== "components") return (await api(tab + "/")).items;
    const category = slug;
    const items = [];
    let page = 1;
    while (true) {
      const result = await fetchComponents({ category, page: page++, pageSize: 100, signal: controller.signal });
      items.push(...result.items);
      if (!result.items.length || items.length >= result.total) return items;
    }
  }

  async function load() {
    const mine = ++version;
    panel.replaceChildren(skeletonBlock(2));
    try {
      const [summary] = await Promise.all([api("summary/"), loadCategories()]);
      if (mine !== version) return;
      schema = summary.specs;
      showTabs(summary.counts);
      const items = await getItems();
      if (mine !== version) return;
      const title = tab === "banners" ? "Рекламные баннеры" : tabs[tab][0];
      const head = h("div", { class: "section-head admin-head" }, h("h2", { class: "section-title" }, title),
        tab === "banners" && button("Добавить баннер", "plus", () => editBanner(), "primary"),
        tab === "components" && button("Добавить модель", "plus", () => editModel(), "primary"));
      const list = h("ul", { class: tab === "banners" ? "admin-banners" : "admin-list" });
      panel.replaceChildren(head);
      const renderRow = { banners: bannerRow, users: userRow, components: modelRow, builds: buildRow, categories: categoryRow }[tab];
      function renderList() {
        const q = search.trim().toLowerCase();
        const filtered = items.filter(i => [i.name, i.username, i.email, i.title].join(" ").toLowerCase().includes(q));
        list.replaceChildren(...filtered.map(renderRow));
        if (!filtered.length) list.append(h("li", {}, emptyState({ title: q ? "Ничего не найдено" : "Здесь пока пусто" })));
      }
      if (["components", "users", "builds"].includes(tab)) {
        const filter = h("div", { class: "admin-filter" });
        if (tab === "components") {
          const select = selectInput("Категория", SLOTS.map(s => [s, categoryName(s)]), slug);
          select.onchange = () => { slug = select.value; search = ""; load(); };
          filter.append(select);
        }
        filter.append(h("label", { class: "search" }, icon("search"), h("input", { class: "input", type: "search",
          "aria-label": "Поиск", placeholder: "Поиск", value: search, onInput: event => { search = event.target.value; renderList(); } })));
        panel.append(filter);
      }
      panel.append(list);
      renderList();
    } catch (e) {
      if (mine === version) panel.replaceChildren(errorState({ message: e.message, onRetry: load }));
    }
  }

  load();
  return { element, destroy() { version++; clearTimeout(clearStatus); controller.abort(); } };
}
