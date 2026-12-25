import { h } from "../dom.js";
import { icon } from "../icons.js";
import { navigate } from "../router.js";
import { field, applyServerErrors } from "../components/form.js";
import { spinner } from "../components/states.js";
import { safePath } from "../format.js";
import { signIn, signUp } from "../../state/session.js";
import { toast } from "../toast.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function RegisterView({ query }) {
  const next = safePath(query.get("next"));
  const username = field({ id: "reg-username", label: "Имя пользователя", autocomplete: "username", minLength: 3, maxLength: 40, required: true,
    hint: "3–40 символов: латинские буквы, цифры и «_»." });
  const email = field({ id: "reg-email", label: "Email", type: "email", autocomplete: "email", maxLength: 254, required: true });
  const password = field({ id: "reg-password", label: "Пароль", type: "password", password: true, autocomplete: "new-password", maxLength: 128, required: true,
    hint: "От 12 до 128 символов. Не используйте простые пароли и свои имя или email." });
  const confirm = field({ id: "reg-confirm", label: "Повторите пароль", type: "password", password: true, autocomplete: "new-password", maxLength: 128, required: true });
  const alert = h("p", { class: "form-error", role: "alert", hidden: true });
  const submit = h("button", { type: "submit", class: "btn btn--primary btn--block" }, "Создать учётную запись");
  const fields = { username, email, password, password_confirm: confirm };

  const fail = (text) => { alert.hidden = !text; alert.textContent = text ?? ""; };

  function validate() {
    const errors = [];
    const rules = [
      [username, /^[A-Za-z0-9_]{3,40}$/.test(username.input.value.trim()), "3–40 символов: латинские буквы, цифры и «_»."],
      [email, EMAIL.test(email.input.value.trim()), "Введите корректный email."],
      [password, password.input.value.length >= 12 && password.input.value.length <= 128, "Пароль должен содержать от 12 до 128 символов."],
      [confirm, password.input.value === confirm.input.value, "Пароли не совпадают."],
    ];
    for (const [item, ok, text] of rules) { item.setError(ok ? null : text); if (!ok) errors.push(item); }
    return errors;
  }

  const form = h("form", { class: "auth-form", novalidate: true, onSubmit: async (event) => {
    event.preventDefault();
    fail(null);
    const errors = validate();
    if (errors.length) return errors[0].input.focus();

    const credentials = { email: email.input.value.trim(), password: password.input.value };
    submit.disabled = true;
    submit.replaceChildren(spinner("Регистрация"), "Создаём учётную запись…");
    try {
      await signUp({ username: username.input.value.trim(), ...credentials, password_confirm: confirm.input.value });
    } catch (error) {
      fail(applyServerErrors(error, fields));
      Object.values(fields).find((item) => item.input.getAttribute("aria-invalid"))?.input.focus();
      submit.disabled = false;
      submit.replaceChildren("Создать учётную запись");
      return;
    }
    try {
      await signIn(credentials.email, credentials.password);
      toast("Учётная запись создана. Добро пожаловать!", "success");
      navigate(next, { replace: true });
    } catch {
      toast("Учётная запись создана. Войдите, используя email и пароль.", "success");
      navigate(`/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`, { replace: true });
    }
  } }, alert, username.element, email.element, password.element, confirm.element, submit);

  const element = h("section", { class: "page page--narrow" },
    h("div", { class: "auth-card panel" },
      h("div", { class: "auth-card__icon" }, icon("user", { size: 26 })),
      h("h1", { class: "page__title", tabindex: "-1" }, "Регистрация"),
      h("p", { class: "muted" }, "Создайте учётную запись, чтобы хранить личные сборки."),
      form,
      h("p", { class: "auth-card__alt muted" }, "Уже есть учётная запись? ", h("a", { href: `#/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}` }, "Войти"))));
  return { element, title: "Регистрация", destroy() {} };
}
