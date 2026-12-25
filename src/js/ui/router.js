import { sessionStore, sessionReady } from "../state/session.js";
import { h } from "./dom.js";
import { skeletonBlock } from "./components/states.js";

let routes = [];
let outlet;
let current = null;
let ticket = 0;

export function parseHash() {
  const raw = location.hash.slice(1) || "/";
  const [path, search = ""] = raw.split("?");
  return { path: path || "/", query: new URLSearchParams(search) };
}

export function navigate(path, { replace = false } = {}) {
  const target = `#${path}`;
  if (replace) location.replace(target);
  else if (location.hash === target) render();
  else location.hash = target;
}

/** Меняет query в адресной строке без перерисовки страницы. */
export function replaceQuery(params) {
  const { path } = parseHash();
  const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  history.replaceState(null, "", `#${path}${search ? `?${search}` : ""}`);
}

async function render() {
  const mine = ++ticket;
  const { path, query } = parseHash();
  const route = routes.find((item) => item.path === path) ?? routes.find((item) => item.path === "*");

  current?.destroy?.();
  current = null;
  outlet.replaceChildren(h("div", { class: "page page--loading", "aria-busy": "true" }, skeletonBlock(3)));

  if (route.guard) {
    await sessionReady();
    if (mine !== ticket) return;
    const { user } = sessionStore.get();
    if (route.guard !== "guest" && !user) return navigate(`/login?next=${encodeURIComponent(path)}`, { replace: true });
    if (route.guard === "staff" && !user?.is_staff) return navigate("/account", { replace: true });
    if (route.guard === "guest" && user) return navigate("/", { replace: true });
  }

  const view = route.view({ query, navigate });
  current = view;
  outlet.replaceChildren(view.element);
  document.title = `${view.title ?? route.title} — PC-ARCHITECT`;
  window.scrollTo(0, 0);
  (view.element.querySelector("h1") ?? outlet).focus?.({ preventScroll: true });
}

export function startRouter({ outlet: node, routes: list }) {
  outlet = node;
  routes = list;
  window.addEventListener("hashchange", render);
  // Выход (в т.ч. в другой вкладке) на закрытой странице — на вход.
  sessionStore.subscribe((state, prev) => {
    if (prev.user && !state.user && state.status !== "loading") render();
    else if (parseHash().path === "/admin" && prev.user?.is_staff && !state.user?.is_staff) render();
  });
  render();
}
