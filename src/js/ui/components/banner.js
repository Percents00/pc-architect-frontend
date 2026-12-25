import { request } from "../../api/http.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";

export function bannerContent(item, preview = false) {
  const url = URL.canParse(item.target_url) ? new URL(item.target_url) : null;
  const external = url?.protocol === "https:" && !url.username && !url.password;
  const domain = external ? url.hostname.replace(/^www\./, "") : "";
  const attrs = preview || !external ? {} : { href: url.href, target: "_blank", rel: "sponsored noopener noreferrer" };
  const monogram = item.title.trim().slice(0, 1).toUpperCase();
  const theme = domain ? domain.charCodeAt(0) % 3 : 0;
  return h(attrs.href ? "a" : "div", { class: "promo__link promo--" + theme, ...attrs },
    item.image && h("img", { class: "promo__creative", src: item.image, alt: "", onError: e => e.target.remove() }),
    h("span", { class: "promo__details" },
      h("span", { class: "promo__mark", "aria-hidden": "true" }, monogram),
      h("span", { class: "promo__copy" },
        h("span", { class: "promo__label" }, "Реклама", domain && h("span", {}, domain)),
        h("strong", {}, item.title), item.subtitle && h("span", { class: "promo__subtitle" }, item.subtitle)),
      h("span", { class: "promo__action" }, "Перейти", icon("external", { size: 15 }))));
}

export function bannerStrip(start = 0) {
  const strip = h("aside", { class: "promo", "aria-label": "Реклама", hidden: true });
  request("/api/banners/").then(({ items }) => {
    if (!items.length || !strip.isConnected) return;
    let index = start % items.length;
    const slide = h("div", { class: "promo__slide", "aria-live": "polite" });
    const number = h("span", {}, "");
    function show(step) {
      index = (index + step + items.length) % items.length;
      slide.replaceChildren(bannerContent(items[index]));
      number.textContent = `${index + 1} / ${items.length}`;
    }
    strip.append(slide);
    if (items.length > 1) strip.append(h("div", { class: "promo__nav" },
      h("button", { class: "icon-btn", "aria-label": "Предыдущий баннер", onClick: () => show(-1) }, icon("left", { size: 16 })),
      number,
      h("button", { class: "icon-btn", "aria-label": "Следующий баннер", onClick: () => show(1) }, icon("right", { size: 16 }))));
    show(0);
    strip.hidden = false;
  }).catch(() => { strip.hidden = true; });
  return strip;
}
