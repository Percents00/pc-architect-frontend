import { h } from "./ui/dom.js";
import { mountToasts } from "./ui/toast.js";
import { mountHeader } from "./ui/header.js";
import { startRouter } from "./ui/router.js";
import { BuilderView } from "./ui/views/builder.js";
import { CatalogView } from "./ui/views/catalog.js";
import { LoginView } from "./ui/views/login.js";
import { RegisterView } from "./ui/views/register.js";
import { AccountView } from "./ui/views/account.js";
import { AdminView } from "./ui/views/admin.js";
import { NotFoundView } from "./ui/views/not-found.js";
import { initSession, sessionStore } from "./state/session.js";
import { builderStore } from "./state/builder.js";
import { toast } from "./ui/toast.js";

const root = document.getElementById("app");
const main = h("main", { id: "main", class: "main", tabindex: "-1" });

mountHeader(root);
root.append(main);
mountToasts(document.body);

document.querySelector(".skip-link")?.addEventListener("click", (event) => {
  event.preventDefault();
  main.focus();
});

startRouter({
  outlet: main,
  routes: [
    { path: "/", title: "Конфигуратор", view: BuilderView },
    { path: "/catalog", title: "Каталог", view: CatalogView },
    { path: "/login", title: "Вход", guard: "guest", view: LoginView },
    { path: "/register", title: "Регистрация", guard: "guest", view: RegisterView },
    { path: "/account", title: "Личный кабинет", guard: "auth", view: AccountView },
    { path: "/admin", title: "Админ-панель", guard: "staff", view: AdminView },
    { path: "*", title: "Не найдено", view: NotFoundView },
  ],
});

initSession().then(() => {
  if (sessionStore.get().checkFailed) toast("Не удалось проверить сеанс: сервер недоступен. Вы работаете как гость.", "error");
});

window.addEventListener("beforeunload", (event) => {
  const s = builderStore.get();
  if (s.dirty) { event.preventDefault(); event.returnValue = ""; }
});
