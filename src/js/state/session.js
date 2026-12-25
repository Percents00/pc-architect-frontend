import { createStore } from "./store.js";
import * as authApi from "../api/auth.js";

export const sessionStore = createStore({ status: "loading", user: null, checkFailed: false });

authApi.onSessionChange((user) => {
  if (sessionStore.get().status === "loading") return; // итоговый статус выставит initSession
  sessionStore.set({ user, status: user ? "authed" : "guest" });
});

let ready = null;

/** Восстанавливает сеанс (CSRF → refresh). Вызывается один раз при старте. */
export function initSession() {
  ready ||= authApi.restoreSession().then(({ error }) => {
    const user = authApi.currentUser();
    sessionStore.set({ user, status: user ? "authed" : "guest", checkFailed: Boolean(error) });
  });
  return ready;
}

export const sessionReady = () => ready ?? initSession();

export const signIn = (email, password) => authApi.login(email, password);
export const signUp = (data) => authApi.register(data);
export const signOut = () => authApi.logout();
