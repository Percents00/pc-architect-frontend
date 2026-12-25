import { h } from "../dom.js";
import { icon } from "../icons.js";
import { navigate } from "../router.js";
import { field, applyServerErrors } from "../components/form.js";
import { spinner } from "../components/states.js";
import { safePath } from "../format.js";
import { signIn } from "../../state/session.js";
import { toast } from "../toast.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginView({ query }) {
  const next = safePath(query.get("next"));
  const email = field({ id: "login-email", label: "Email", type: "email", autocomplete: "username", maxLength: 254, required: true, inputmode: "email" });
  const password = field({ id: "login-password", label: "Пароль", type: "password", password: true, autocomplete: "current-password", maxLength: 128, required: true });
  const alert = h("p", { class: "form-error", role: "alert", hidden: true });
  const submit = h("button", { type: "submit", class: "btn btn--primary btn--block" }, "Войти");

  const fail = (text) => { alert.hidden = !text; alert.textContent = text ?? ""; };

  const form = h("form", { class: "auth-form", novalidate: true, onSubmit: async (event) => {
    event.preventDefault();
    fail(null); email.setError(null); password.setError(null);
    let bad = false;
    if (!EMAIL.test(email.input.value.trim())) { email.setError("Введите корректный email."); bad = true; }
    if (!password.input.value) { password.setError("Введите пароль."); bad = true; }
    if (bad) return (email.input.getAttribute("aria-invalid") ? email : password).input.focus();

    submit.disabled = true;
    submit.replaceChildren(spinner("Вход"), "Входим…");
    try {
      await signIn(email.input.value.trim(), password.input.value);
      toast("Вы вошли в учётную запись.", "success");
      navigate(next, { replace: true });
    } catch (error) {
      password.input.value = "";
      fail(error.status === 429 && error.retryAfter
        ? `${error.message} Повторите примерно через ${Math.ceil(error.retryAfter / 60)} мин.` : applyServerErrors(error, { email, password }));
      password.input.focus();
      submit.disabled = false;
      submit.replaceChildren("Войти");
    }
  } }, alert, email.element, password.element, submit);

  const element = h("section", { class: "page page--narrow" },
    h("div", { class: "auth-card panel" },
      h("div", { class: "auth-card__icon" }, icon("user", { size: 26 })),
      h("h1", { class: "page__title", tabindex: "-1" }, "Вход"),
      h("p", { class: "muted" }, "Войдите, чтобы сохранять сборки и открывать их с любого устройства."),
      form,
      h("p", { class: "auth-card__alt muted" }, "Нет учётной записи? ", h("a", { href: `#/register${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}` }, "Зарегистрироваться"))));
  return { element, title: "Вход", destroy() {} };
}
