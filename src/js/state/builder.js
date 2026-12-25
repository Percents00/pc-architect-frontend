import { fitIssues } from "./fit.js";
import { fetchComponents } from "../api/catalog.js";
import { createStore } from "./store.js";
import { SLOTS, getComponent, remember } from "./catalog.js";
import { sessionStore } from "./session.js";
import { checkCompatibility } from "../api/compat.js";
import { createBuild, updateBuild } from "../api/builds.js";
import { isAbort } from "../api/http.js";

export const MAX_RAM = 16;
export const DEFAULT_TITLE = "Моя сборка ПК";

const emptyComponents = () => Object.fromEntries(SLOTS.map((slot) => [slot, null]));
const emptyValidation = { status: "idle", result: null, error: null };

const initial = () => ({
  buildId: null,
  title: DEFAULT_TITLE,
  description: "",
  components: emptyComponents(),
  ramCount: 0,
  dirty: false,
  saving: false,
  saveError: null,
  opening: false,
  validation: emptyValidation,
});

export const builderStore = createStore(initial());
const { get, set } = builderStore;

export const selectedCount = (state = get()) => SLOTS.filter((slot) => state.components[slot]).length;

/** Тело запроса проверки/сохранения: id компонентов + количество RAM. */
export function selectionPayload(state = get()) {
  const payload = {};
  for (const slot of SLOTS) payload[`${slot}_id`] = state.components[slot]?.id ?? null;
  payload.ram_count = state.components.ram ? state.ramCount : 0;
  return payload;
}

// ---------- проверка совместимости (на сервере) ----------
let timer = null;
let controller = null;
let seq = 0;

export function scheduleValidation({ immediate = false } = {}) {
  clearTimeout(timer);
  controller?.abort();
  seq++;
  if (!selectedCount()) {
    set({ validation: emptyValidation });
    return;
  }
  set((s) => ({ validation: { ...s.validation, status: "loading", error: null } }));
  timer = setTimeout(runValidation, immediate ? 0 : 250);
}

async function runValidation() {
  const mine = seq;
  controller = new AbortController();
  try {
    const result = await checkCompatibility(selectionPayload(), { signal: controller.signal });
    if (mine !== seq) return;
    const extra = fitIssues(get().components);
    const combined = extra.length
      ? { ...result, status: "incompatible", is_compatible: false, issues: [...result.issues, ...extra] }
      : result;
    set({ validation: { status: "ready", result: combined, error: null } });
  } catch (error) {
    if (mine !== seq || isAbort(error)) return;
    set({ validation: { status: "error", result: null, error: error.message } });
  }
}

export const retryValidation = () => scheduleValidation({ immediate: true });

// ---------- изменение состава ----------
function changed(patch) {
  const next = { ...get(), ...patch };
  const dirty = Boolean(next.buildId || selectedCount(next) || next.title !== DEFAULT_TITLE || next.description);
  set({ ...patch, dirty, saveError: null });
  scheduleValidation();
}

export function selectComponent(component) {
  remember([component]);
  const slot = component.category;
  const s = get();
  changed({
    components: { ...s.components, [slot]: component },
    ramCount: slot === "ram" ? (s.ramCount || 1) : s.ramCount,
  });
}

export function removeComponent(slot) {
  const s = get();
  changed({ components: { ...s.components, [slot]: null }, ramCount: slot === "ram" ? 0 : s.ramCount });
}

export function setRamCount(value) {
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1 || count > MAX_RAM || !get().components.ram) return false;
  changed({ ramCount: count });
  return true;
}

export function setTitle(title) { set({ title, dirty: true, saveError: null }); }
export function setDescription(description) { set({ description, dirty: true, saveError: null }); }

export function clearBuild() {
  set(initial());
  scheduleValidation();
}

export function newBuild() { clearBuild(); }

// Загружаем все позиции до замены черновика. Отсутствие модели не должно стирать сборку.
export async function applyPreset({ title, models }, signal) {
  const entries = await Promise.all(SLOTS.map(async (category) => {
    const { items, total } = await fetchComponents({ category, q: models[category], signal });
    const matches = total === 1 ? items : items.filter(item => item.name.endsWith(models[category]));
    if (matches.length !== 1 || matches[0].category !== category) {
      throw new Error(`Не удалось однозначно подобрать модель ${models[category]}. Состав сборки не изменился.`);
    }
    return [category, matches[0]];
  }));
  signal.throwIfAborted();
  const components = Object.fromEntries(entries);
  remember(Object.values(components));
  changed({ ...initial(), title, components, ramCount: 2 });
}

/** Открывает сохранённую сборку: подгружает компоненты по ID. */
export async function loadBuild(build) {
  set({ opening: true });
  try {
    const entries = await Promise.all(SLOTS.map(async (slot) => {
      const id = build.selection?.[`${slot}_id`];
      if (!id) return [slot, null];
      try { return [slot, await getComponent(id)]; }
      catch (error) { if (error.status === 404) return [slot, null]; throw error; }
    }));
    const components = Object.fromEntries(entries);
    set({
      buildId: build.id, title: build.title, description: build.description ?? "",
      components, ramCount: components.ram ? Math.max(1, build.selection.ram_count || 1) : 0,
      dirty: false, saveError: null,
    });
    scheduleValidation({ immediate: true });
  } finally {
    set({ opening: false });
  }
}

/** Создаёт новую или обновляет открытую сборку. */
export async function saveBuild({ asNew = false } = {}) {
  const s = get();
  const title = s.title.trim();
  if (!title || title.length > 120) {
    const message = "Название сборки должно содержать от 1 до 120 символов.";
    set({ saveError: message });
    throw new Error(message);
  }
  if (s.description.length > 2000) {
    const message = "Описание не должно превышать 2000 символов.";
    set({ saveError: message });
    throw new Error(message);
  }
  const body = { title, description: s.description, ...selectionPayload(s) };
  const update = Boolean(s.buildId) && !asNew;
  const ownerAtSave = sessionStore.get().user?.id;
  set({ saving: true, saveError: null });
  try {
    const saved = update ? await updateBuild(s.buildId, body) : await createBuild(body);
    const current = get();
    if (current.saving && current.buildId === s.buildId && sessionStore.get().user?.id === ownerAtSave) {
      const edited = current.title !== s.title || current.description !== s.description
        || current.components !== s.components || current.ramCount !== s.ramCount;
      set({ buildId: saved.id, title: edited ? current.title : saved.title, dirty: edited });
    }
    return { build: saved, created: !update };
  } catch (error) {
    if (update && error.status === 404) {
      set({ buildId: null });
      error.message = "Сборка больше не существует. Сохраните её как новую.";
    }
    set({ saveError: error.message });
    throw error;
  } finally {
    set({ saving: false });
  }
}

// Чужая сборка не должна оставаться «открытой» после смены/выхода из учётной записи.
let owner = null;
sessionStore.subscribe(({ user, status }) => {
  if (status === "loading") return;
  const next = user?.id ?? null;
  if (owner !== next) {
    if (get().buildId) set({ buildId: null, dirty: selectedCount() > 0 });
    owner = next;
  }
});
