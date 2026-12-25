import { h } from "./dom.js";
import { icon } from "./icons.js";

const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 0 });
export const rubles = value => currency.format(value);
const priceDate = date => date?.split("-").reverse().join(".");
const priced = item => Number.isSafeInteger(item.price_rub) && item.price_rub > 0;
const lineTotal = (item, quantity) => priced(item) ? rubles(item.price_rub * quantity) : "Нет цены";

export function buildCost({ components, ramCount }) {
  const parts = Object.values(components).filter(Boolean);
  const known = parts.filter(priced);
  const total = known.reduce((sum, part) =>
    sum + part.price_rub * (part.category === "ram" ? ramCount : 1), 0);
  const dates = known.map(part => part.price_checked_at).filter(Boolean).sort();
  return {
    total, missing: parts.length - known.length, dated: dates[0] === dates.at(-1) ? priceDate(dates[0]) : `${priceDate(dates[0])}–${priceDate(dates.at(-1))}`,
    label: parts.length !== known.length ? "По известным ценам" : "Стоимость сборки",
  };
}

export function priceLink(item, quantity = 1) {
  if (!priced(item)) return h("span", { class: "muted small" }, "Нет цены");
  const amount = lineTotal(item, quantity);
  if (!URL.canParse(item.price_url) || new URL(item.price_url).protocol !== "https:") return h("strong", {}, amount);
  const shop = new URL(item.price_url).hostname.replace(/^www\./, "");
  const unit = quantity > 1 ? `${quantity} × ${rubles(item.price_rub)} · ` : "";
  const caption = `${unit}${shop} · ${priceDate(item.price_checked_at)}`;
  return h("a", { class: "price-link", href: item.price_url, target: "_blank", rel: "noopener noreferrer",
    title: caption, "aria-label": `${amount}, ${caption}` },
    h("strong", {}, amount, icon("external", { size: 13 })), h("small", {}, caption));
}

export function priceSummary(state) {
  const cost = buildCost(state);
  return h("div", { class: "cost", "aria-live": "polite" },
    h("div", { class: "metric" }, cost.label, h("strong", {}, rubles(cost.total))),
    cost.missing > 0 && h("p", {}, `Без цены — ${cost.missing} поз.`),
    h("p", {}, cost.dated ? `Цены РФ · ${cost.dated} · без доставки` : "Цены магазинов РФ без доставки"));
}

export function priceText(item, quantity) {
  return `${lineTotal(item, quantity)}${priced(item) ? ` · ${priceDate(item.price_checked_at)} · ${item.price_url}` : ""}`;
}
