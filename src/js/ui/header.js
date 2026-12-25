import { h } from "./dom.js";
import { icon } from "./icons.js";
import { sessionStore, signOut } from "../state/session.js";
import { builderStore, selectedCount } from "../state/builder.js";
import { SLOTS } from "../state/catalog.js";
import { navigate, parseHash } from "./router.js";
import { toast } from "./toast.js";
import { confirmDiscard } from "./guards.js";

export function mountHeader(parent) {
  const nav = h("nav", { class: "nav", id: "site-nav", "aria-label": "Основная навигация" });
  const session = h("div", { class: "session" });
  const toggle = h("button", { type: "button", class: "icon-btn nav-toggle", "aria-label": "Меню", "aria-expanded": "false", "aria-controls": "site-nav",
    onClick: () => setMenu(toggle.getAttribute("aria-expanded") !== "true") }, icon("menu", { size: 22 }));
  const header = h("header", { class: "site-header" },
    h("div", { class: "site-header__inner" },
      h("a", { class: "logo", href: "#/", "aria-label": "PC-ARCHITECT — на главную" }, h("img", { src: "/favicon.svg", width: 32, height: 36, alt: "" }), h("span", {}, "PC", h("b", {}, "Architect"))),
      toggle, nav, session));
  parent.append(header);

  function setMenu(open) {
    toggle.setAttribute("aria-expanded", String(open));
    header.classList.toggle("is-open", open);
    toggle.replaceChildren(icon(open ? "close" : "menu", { size: 22 }));
  }

  function renderNav() {
    const { path } = parseHash();
    const count = selectedCount();
    const links = [
      ["/", "Конфигуратор", "sliders", path !== "/" && count ? `${count}/${SLOTS.length}` : null],
      ["/catalog", "Каталог", "grid"],
      ["/account", "Мои сборки", "folder"],
    ];
    if (sessionStore.get().user?.is_staff) links.push(["/admin", "Управление", "shield"]);
    nav.replaceChildren(...links.map(([to, label, symbol, badge]) =>
      h("a", { class: "nav__link", href: `#${to}`, "aria-current": path === to ? "page" : null, onClick: () => setMenu(false) },
        icon(symbol, { size: 18 }), label, badge && h("span", { class: "nav__badge", "aria-label": `выбрано компонентов: ${badge}` }, badge))));
  }

  function renderSession() {
    const { status, user } = sessionStore.get();
    if (status === "loading") return session.replaceChildren(h("span", { class: "skeleton skeleton--pill", "aria-label": "Проверяем сеанс", role: "status" }));
    if (!user) {
      return session.replaceChildren(
        h("a", { class: "btn btn--ghost btn--sm", href: "#/login", onClick: () => setMenu(false) }, icon("user", { size: 17 }), "Войти"),
        h("a", { class: "btn btn--secondary btn--sm", href: "#/register", onClick: () => setMenu(false) }, "Регистрация"));
    }
    const logout = h("button", { type: "button", class: "btn btn--ghost btn--sm", onClick: async () => {
      logout.disabled = true;
      if (!(await confirmDiscard("Выйти"))) { logout.disabled = false; return; }
      try {
        await signOut();
        toast("Вы вышли из учётной записи.", "success");
        navigate("/");
      } catch (error) {
        toast(error.message, "error");
        logout.disabled = false;
      }
    } }, icon("logout", { size: 16 }), "Выйти");
    session.replaceChildren(
      h("a", { class: "user-chip", href: "#/account", onClick: () => setMenu(false), "aria-label": `Личный кабинет: ${user.username}` },
        h("span", { class: "user-chip__avatar", "aria-hidden": "true" }, user.username.slice(0, 1).toUpperCase()), h("span", { class: "user-chip__name" }, user.username)),
      logout);
  }

  header.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && header.classList.contains("is-open")) {
      setMenu(false);
      toggle.focus();
    }
  });
  sessionStore.subscribe(() => { renderNav(); renderSession(); });
  builderStore.subscribe((s, prev) => { if (s.components !== prev.components) renderNav(); });
  window.addEventListener("hashchange", () => { renderNav(); setMenu(false); });
  renderNav();
  renderSession();
}
