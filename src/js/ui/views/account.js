import { h, rerender } from "../dom.js";
import { icon } from "../icons.js";
import { navigate } from "../router.js";
import { toast } from "../toast.js";
import { confirmDialog } from "../confirm.js";
import { confirmDiscard } from "../guards.js";
import { formatDate, plural } from "../format.js";
import { emptyState, errorState, skeletonBlock, spinner } from "../components/states.js";
import { field, applyServerErrors } from "../components/form.js";
import { sessionStore, signOut } from "../../state/session.js";
import { SLOTS, categoryName } from "../../state/catalog.js";
import { builderStore, loadBuild, newBuild } from "../../state/builder.js";
import { listBuilds, deleteBuild, updateBuild } from "../../api/builds.js";
import { isAbort } from "../../api/http.js";

const PAGE_SIZE = 6;

function editDialog(build, onSaved) {
  const title = field({ id: "edit-title", label: "Название", maxLength: 120, required: true, value: build.title });
  const description = h("textarea", { id: "edit-description", class: "input", rows: 4, maxLength: 2000, value: build.description ?? "" });
  const alert = h("p", { class: "form-error", role: "alert", hidden: true });
  const submit = h("button", { type: "submit", class: "btn btn--primary" }, "Сохранить");
  const dialog = h("dialog", { class: "dialog dialog--md", "aria-labelledby": "edit-heading" },
    h("form", { class: "dialog__body", novalidate: true, onSubmit: async (event) => {
      event.preventDefault();
      alert.hidden = true; title.setError(null);
      if (!title.input.value.trim()) { title.setError("Введите название сборки."); return title.input.focus(); }
      submit.disabled = true;
      submit.replaceChildren(spinner("Сохранение"), "Сохраняем…");
      try {
        const saved = await updateBuild(build.id, { title: title.input.value.trim(), description: description.value });
        dialog.close();
        const current = builderStore.get();
        if (current.buildId === saved.id && !current.dirty) {
          builderStore.set({ title: saved.title, description: saved.description ?? "" });
        }
        onSaved(saved);
      } catch (error) {
        alert.hidden = false;
        alert.textContent = applyServerErrors(error, { title });
        submit.disabled = false;
        submit.replaceChildren("Сохранить");
      }
    } },
    h("h2", { id: "edit-heading", class: "dialog__title" }, "Изменить сборку"),
    alert, title.element,
    h("div", { class: "field" }, h("label", { class: "field__label", for: "edit-description" }, "Описание"), description),
    h("p", { class: "muted small" }, "Чтобы поменять комплектующие, откройте сборку в конфигураторе."),
    h("div", { class: "dialog__actions" },
      h("button", { type: "button", class: "btn btn--ghost", onClick: () => dialog.close() }, "Отмена"), submit)));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  title.input.select();
}

export function AccountView() {
  const view = { page: 1, status: "loading", items: [], total: 0, error: "", busyId: null };
  let controller = null;
  let seq = 0;

  const list = h("div", { class: "build-list" });
  const pager = h("nav", { class: "pager", "aria-label": "Страницы списка сборок" });
  const count = h("p", { class: "muted", role: "status" });

  async function load(page = view.page) {
    controller?.abort();
    controller = new AbortController();
    const mine = ++seq;
    view.status = "loading"; view.page = page; view.error = "";
    render();
    try {
      const data = await listBuilds({ page, pageSize: PAGE_SIZE, signal: controller.signal });
      if (mine !== seq) return;
      if (!data.items.length && data.total > 0 && page > 1) return load(page - 1);
      Object.assign(view, { items: data.items, total: data.total, status: "ready" });
    } catch (error) {
      if (mine !== seq || isAbort(error)) return;
      Object.assign(view, { status: "error", error: error.message });
    }
    render();
  }

  async function open(build) {
    if (!(await confirmDiscard("Открыть сборку"))) return;
    view.busyId = build.id; render();
    try {
      await loadBuild(build);
      toast(`Открыта сборка «${build.title}».`, "success");
      navigate("/");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      view.busyId = null; render();
    }
  }

  async function remove(build) {
    const ok = await confirmDialog({ title: "Удалить сборку?", message: `Сборка «${build.title}» будет удалена без возможности восстановления.`, confirmLabel: "Удалить", danger: true });
    if (!ok) return;
    view.busyId = build.id; render();
    try {
      await deleteBuild(build.id);
      if (builderStore.get().buildId === build.id) builderStore.set({ buildId: null, dirty: true });
      toast("Сборка удалена.", "success");
      view.busyId = null;
      load(view.items.length === 1 && view.page > 1 ? view.page - 1 : view.page);
    } catch (error) {
      toast(error.status === 404 ? "Сборка уже удалена." : error.message, "error");
      view.busyId = null;
      load();
    }
  }

  function buildCard(build) {
    const filled = SLOTS.filter((slot) => build.selection[`${slot}_id`]);
    const busy = view.busyId === build.id;
    return h("article", { class: "build" },
      h("div", { class: "build__main" },
        h("h3", { class: "build__title" }, build.title),
        build.description && h("p", { class: "build__desc" }, build.description),
        h("ul", { class: "slot-dots", "aria-label": `Выбрано компонентов: ${filled.length} из ${SLOTS.length}` },
          SLOTS.map((slot) => h("li", { class: `slot-dot${build.selection[`${slot}_id`] ? " is-on" : ""}`, title: `${categoryName(slot)}${build.selection[`${slot}_id`] ? "" : " — не выбрано"}` }, icon(slot, { size: 16 })))),
        h("p", { class: "muted small" }, `${filled.length} из ${SLOTS.length} ${plural(filled.length, "компонент", "компонента", "компонентов")} · обновлена ${formatDate(build.updated_at)}`)),
      h("div", { class: "build__actions" },
        h("button", { type: "button", class: "btn btn--primary btn--sm", disabled: busy, onClick: () => open(build) }, busy ? [spinner("Загрузка"), "Открываем…"] : "Открыть"),
        h("button", { type: "button", class: "btn btn--secondary btn--sm", disabled: busy, onClick: () => editDialog(build, () => { toast("Сборка обновлена.", "success"); load(); }) }, icon("edit", { size: 14 }), "Изменить"),
        h("button", { type: "button", class: "btn btn--ghost-danger btn--sm", disabled: busy, onClick: () => remove(build) }, icon("trash", { size: 14 }), "Удалить")));
  }

  function render() {
    count.textContent = view.status === "ready" ? `Всего сборок: ${view.total}` : "";
    if (view.status === "loading" && !view.items.length) rerender(list, skeletonBlock(3));
    else if (view.status === "error") rerender(list, errorState({ message: view.error, onRetry: () => load() }));
    else if (!view.total) {
      rerender(list, emptyState({ iconName: "folder", title: "Пока нет сохранённых сборок", text: "Здесь появятся сборки, которые вы сохраните в конфигураторе.",
        action: h("button", { type: "button", class: "btn btn--primary", onClick: createNew }, icon("plus", { size: 16 }), "Создать сборку") }));
    } else {
      rerender(list, h("div", { class: view.status === "loading" ? "is-stale" : "", "aria-busy": String(view.status === "loading") }, view.items.map(buildCard)));
    }
    const pages = Math.max(1, Math.ceil(view.total / PAGE_SIZE));
    pager.hidden = view.status === "error" || pages <= 1;
    pager.replaceChildren(
      h("button", { type: "button", class: "btn btn--secondary btn--sm", disabled: view.page <= 1 || view.status === "loading", onClick: () => load(view.page - 1) }, "Назад"),
      h("span", { class: "muted" }, `Страница ${view.page} из ${pages}`),
      h("button", { type: "button", class: "btn btn--secondary btn--sm", disabled: view.page >= pages || view.status === "loading", onClick: () => load(view.page + 1) }, "Далее"));
  }

  async function createNew() {
    if (!(await confirmDiscard("Начать новую"))) return;
    newBuild();
    navigate("/");
  }

  const user = sessionStore.get().user;
  const logout = h("button", { type: "button", class: "btn btn--secondary btn--sm", onClick: async () => {
    logout.disabled = true;
    if (!(await confirmDiscard("Выйти"))) { logout.disabled = false; return; }
    try { await signOut(); toast("Вы вышли из учётной записи.", "success"); navigate("/"); }
    catch (error) { toast(error.message, "error"); logout.disabled = false; }
  } }, icon("logout", { size: 16 }), "Выйти");

  render();
  load(1);

  const element = h("section", { class: "page" },
    h("div", { class: "page__head" }, h("h1", { class: "page__title", tabindex: "-1" }, "Личный кабинет")),
    h("div", { class: "panel profile" },
      h("span", { class: "profile__avatar", "aria-hidden": "true" }, user.username.slice(0, 1).toUpperCase()),
      h("div", { class: "profile__info" }, h("p", { class: "profile__name" }, user.username), h("p", { class: "muted" }, user.email)),
      logout),
    h("div", { class: "section-head" },
      h("h2", { class: "section-title" }, "Мои сборки"),
      h("button", { type: "button", class: "btn btn--primary btn--sm", onClick: createNew }, icon("plus", { size: 16 }), "Новая сборка")),
    h("p", { class: "muted small" }, "Сборки видны только вам."),
    count, list, pager);

  return { element, title: "Личный кабинет", destroy() { controller?.abort(); seq++; } };
}
