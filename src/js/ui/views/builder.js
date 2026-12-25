import { h, rerender, setChildren } from "../dom.js";
import { icon } from "../icons.js";
import { navigate } from "../router.js";
import { toast } from "../toast.js";
import { confirmDiscard } from "../guards.js";
import { buildCost, priceSummary, rubles } from "../prices.js";
import { openPresets, downloadBuild } from "../components/build-tools.js";
import { slotCard } from "../components/slot-card.js";
import { bannerStrip } from "../components/banner.js";
import { renderAudit, statusMeta } from "../components/audit.js";
import { createCatalogBrowser } from "../components/catalog-browser.js";
import { spinner } from "../components/states.js";
import { SLOTS, categoryName, loadCategories, categoriesStore, slotOrder } from "../../state/catalog.js";
import { sessionStore } from "../../state/session.js";
import {
  builderStore, selectedCount, removeComponent, setRamCount, setTitle, setDescription,
  clearBuild, saveBuild, retryValidation,
} from "../../state/builder.js";

function openPicker(slot) {
  const browser = createCatalogBrowser({
    category: slot, lockCategory: true, pickLabel: "Выбрать",
    onPicked: () => dialog.close(),
  });
  const dialog = h("dialog", { class: "dialog dialog--lg", "aria-labelledby": "picker-title" },
    h("div", { class: "dialog__head" },
      h("h2", { id: "picker-title", class: "dialog__title" }, categoryName(slot)),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Закрыть", onClick: () => dialog.close() }, icon("close", { size: 20 }))),
    h("div", { class: "dialog__scroll" }, browser.element));
  dialog.addEventListener("close", () => {
    browser.destroy();
    dialog.remove();
    document.querySelector(`[data-focus-key="choose-${slot}"]`)?.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.showModal();
  if (matchMedia("(pointer: fine)").matches) browser.focus();
}

const slotLabels = {
  cpu: "CPU", motherboard: "Плата", gpu: "GPU", ram: "ОЗУ",
  psu: "БП", case: "Корпус", cooler: "Кулер", ssd: "SSD",
};

export function BuilderView() {
  loadCategories();

  const title = h("input", { type: "text", class: "input input--title", maxLength: 120, "aria-label": "Название сборки", value: builderStore.get().title,
    placeholder: "Название сборки", onInput: (e) => setTitle(e.target.value) });
  const description = h("textarea", { class: "input", rows: 2, maxLength: 2000, placeholder: "Описание (необязательно)", "aria-label": "Описание сборки",
    value: builderStore.get().description, onInput: (e) => setDescription(e.target.value) });
  const edit = h("button", { class: "icon-btn", type: "button", "aria-label": "Изменить название и описание", "aria-expanded": "false",
    onClick: () => {
      description.hidden = !description.hidden;
      edit.setAttribute("aria-expanded", String(!description.hidden));
      edit.replaceChildren(icon(description.hidden ? "edit" : "check", { size: 18 }));
      if (!description.hidden) { title.focus(); title.select(); }
    } }, icon("edit", { size: 18 }));
  description.hidden = true;
  const clear = h("button", { type: "button", class: "btn btn--ghost clear", onClick: doClear }, icon("trash", { size: 18 }), "Очистить");
  const presets = h("button", { type: "button", class: "btn btn--secondary presets", onClick: openPresets }, icon("layers", { size: 19 }), "Готовые сборки");
  const progress = h("nav", { class: "completion", "aria-label": "Перейти к комплектующим" });
  const price = h("div", { class: "build-price" });
  const state = h("p", { class: "build-state", role: "status" });
  const message = h("p", { class: "form-error", role: "alert", hidden: true });
  const actions = h("div", { class: "toolbar" });
  const slots = h("ol", { class: "slots", "aria-label": "Компоненты сборки" });
  const audit = h("section", { class: "audit", "aria-label": "Результат проверки", "aria-busy": "false" });
  const bar = h("div", { class: "summary-bar" });

  function renderMeta() {
    const s = builderStore.get();
    if (document.activeElement !== title && title.value !== s.title) title.value = s.title;
    if (document.activeElement !== description && description.value !== s.description) description.value = s.description;
    setChildren(state,
      s.buildId && h("span", { class: "tag" }, "Сохранённая сборка"),
      s.dirty && h("span", { class: "dirty" }, "Есть несохранённые изменения"));
    message.hidden = !s.saveError;
    message.textContent = s.saveError ?? "";
  }

  function renderActions() {
    const s = builderStore.get();
    const authed = Boolean(sessionStore.get().user);
    const count = selectedCount(s);
    const busy = s.saving || s.opening;
    clear.disabled = busy || (!count && !s.buildId && !s.dirty);
    presets.disabled = busy;
    const label = authed ? (s.buildId ? "Сохранить изменения" : "Сохранить в кабинет") : "Войти, чтобы сохранить";
    const save = h("button", { type: "button", class: "btn btn--primary", disabled: busy, "data-focus-key": "save",
      onClick: () => doSave(false) }, s.saving ? [spinner("Сохранение"), "Сохраняем…"] : [icon("save", { size: 18 }), label]);
    rerender(actions, [save,
      authed && s.buildId && h("button", { type: "button", class: "btn btn--secondary", disabled: busy, onClick: () => doSave(true) }, "Сохранить как новую"),
      h("button", { type: "button", class: "btn btn--secondary", disabled: !count || s.validation.status === "loading", onClick: downloadBuild },
        icon("download", { size: 18 }), "Скачать список")]);
  }

  function conflictsBySlot(validation) {
    const map = {};
    if (validation.result) for (const issue of validation.result.issues) for (const slot of issue.slots ?? []) (map[slot] ||= []).push(issue.message);
    return map;
  }

  function renderSlots() {
    const s = builderStore.get();
    const count = selectedCount(s);
    const conflicts = s.validation.status === "ready" ? conflictsBySlot(s.validation) : {};
    const segments = slotOrder().map(slot => {
      const component = s.components[slot];
      const issue = conflicts[slot]?.length;
      const label = `${categoryName(slot)} — ${component?.name ?? "не выбрано"}${issue ? ", конфликт" : ""}`;
      return h("button", { type: "button", class: issue ? "conflict" : component ? "on" : "",
        "aria-label": label, title: label, "data-focus-key": `goto-${slot}`,
        onClick: () => {
          const card = slots.querySelector(`[data-slot="${slot}"]`);
          card.scrollIntoView({ block: "center" });
          card.querySelector(`[data-focus-key="choose-${slot}"]`).focus({ preventScroll: true });
        } }, icon(issue ? "alert" : component ? "check" : slot, { size: 15 }), slotLabels[slot]);
    });
    rerender(progress, [
      h("div", { class: "completion__text" }, "Комплектующие",
        h("span", {}, h("b", {}, String(count)), " из ", String(SLOTS.length))),
      h("div", { class: "segments" }, segments)]);
    price.replaceChildren(priceSummary(s));
    rerender(slots, slotOrder().map((slot) => slotCard({
      slot, components: s.components, ramCount: s.ramCount, conflicts: conflicts[slot],
      boardSlots: slot === "ram" ? s.components.motherboard?.ram_slots_count : null,
      onChoose: openPicker, onRemove: removeComponent, onRam: setRamCount,
    })));
  }

  function renderAuditPanel() {
    const s = builderStore.get();
    audit.setAttribute("aria-busy", String(s.validation.status === "loading"));
    audit.classList.toggle("is-stale", s.validation.status === "loading" && Boolean(s.validation.result));
    rerender(audit, renderAudit(s.validation, { onRetry: retryValidation }));
    const meta = statusMeta(s.validation);
    const cost = buildCost(s);
    bar.replaceChildren(
      h("span", { class: `badge badge--${meta.tone}` }, meta.label),
      h("span", { class: "muted" }, selectedCount(s) ? rubles(cost.total) : `0/${SLOTS.length}`),
      h("button", { type: "button", class: "btn btn--secondary btn--sm", onClick: () => document.querySelector(".builder__aside").scrollIntoView({ block: "start" }) }, "Подробнее"));
  }

  async function doSave(asNew) {
    if (!sessionStore.get().user) return navigate("/login?next=%2F");
    try {
      const { created } = await saveBuild({ asNew });
      toast(created ? "Сборка сохранена в личном кабинете." : "Изменения сохранены.", "success");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  async function doClear() {
    if (!(await confirmDiscard("Очистить"))) return;
    clearBuild();
    if (!description.hidden) edit.click();
    toast("Сборка очищена.");
  }

  const unsub = [
    builderStore.subscribe((s, prev) => {
      if (s.components !== prev.components || s.ramCount !== prev.ramCount || s.validation !== prev.validation) renderSlots();
      if (s.validation !== prev.validation || s.components !== prev.components) renderAuditPanel();
      if (s.title !== prev.title || s.description !== prev.description || s.buildId !== prev.buildId || s.dirty !== prev.dirty || s.saveError !== prev.saveError) renderMeta();
      if (s.validation.status !== prev.validation.status || s.saving !== prev.saving || s.opening !== prev.opening || s.components !== prev.components ||
          s.dirty !== prev.dirty || s.buildId !== prev.buildId) renderActions();
    }),
    sessionStore.subscribe(renderActions),
    categoriesStore.subscribe(renderSlots),
  ];
  renderMeta(); renderActions(); renderSlots(); renderAuditPanel();

  const element = h("section", { class: "page builder" },
    h("div", { class: "builder__head" },
      h("h1", { class: "page__title", tabindex: "-1" }, "Конфигуратор ПК"),
      h("div", { class: "builder__controls" }, presets, clear)),
    bannerStrip(),
    h("div", { class: "builder__grid" },
      slots,
      h("aside", { class: "panel builder__aside", "aria-label": "Моя сборка" },
        h("div", { class: "build-title" }, title, edit), description,
        h("div", { class: "showcase" },
          h("img", { src: "/assets/pc.webp", alt: "Иллюстрация системного блока", width: 252, height: 252 })),
        progress, audit, price, message, actions, state)),
    bar);

  const mobile = matchMedia("(max-width: 960px)");
  function placeProgress() {
    if (mobile.matches) slots.before(progress);
    else audit.before(progress);
  }
  placeProgress();
  mobile.addEventListener("change", placeProgress);
  return { element, title: "Конфигуратор", destroy() {
    mobile.removeEventListener("change", placeProgress);
    unsub.forEach((stop) => stop());
    document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
  } };
}
