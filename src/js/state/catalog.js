import { createStore } from "./store.js";
import { fetchCategories, fetchComponent } from "../api/catalog.js";

export const SLOTS = ["cpu", "motherboard", "gpu", "ram", "psu", "case", "cooler", "ssd"];

export const FALLBACK_NAMES = {
  ssd: "Накопитель SSD", cpu: "Процессор (CPU)", motherboard: "Материнская плата", gpu: "Видеокарта (GPU)",
  ram: "Оперативная память (RAM)", psu: "Блок питания (PSU)", case: "Корпус", cooler: "Система охлаждения",
};

export const categoriesStore = createStore({ status: "idle", items: [], error: null });

let categoriesPromise = null;

export function loadCategories(force = false) {
  const { status } = categoriesStore.get();
  if (!force && (status === "ready" || categoriesPromise)) return categoriesPromise ?? Promise.resolve();
  categoriesStore.set({ status: "loading", error: null });
  categoriesPromise = fetchCategories()
    .then((items) => categoriesStore.set({ status: "ready", items }))
    .catch((error) => categoriesStore.set({ status: "error", error: error.message }))
    .finally(() => { categoriesPromise = null; });
  return categoriesPromise;
}

export function categoryName(slug) {
  return categoriesStore.get().items.find((item) => item.code_slug === slug)?.name ?? FALLBACK_NAMES[slug] ?? slug;
}

/** Порядок слотов из каталога, иначе — порядок по контракту. */
export function slotOrder() {
  const fromApi = categoriesStore.get().items.map((item) => item.code_slug).filter((slug) => SLOTS.includes(slug));
  return fromApi.length === SLOTS.length ? fromApi : SLOTS;
}

const cache = new Map();
export const forget = (id) => cache.delete(id);
export const remember = (items) => items.forEach((item) => cache.set(item.id, item));

export async function getComponent(id) {
  if (cache.has(id)) return cache.get(id);
  const item = await fetchComponent(id);
  cache.set(item.id, item);
  return item;
}
