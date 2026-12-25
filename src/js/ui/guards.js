import { builderStore } from "../state/builder.js";
import { confirmDialog } from "./confirm.js";

/** Спрашивает подтверждение, если в конструкторе есть несохранённые изменения. */
export async function confirmDiscard(actionLabel = "Продолжить") {
  const state = builderStore.get();
  if (!state.dirty) return true;
  return confirmDialog({
    title: "Есть несохранённые изменения",
    message: "Если продолжить, несохранённые изменения могут быть потеряны.",
    confirmLabel: actionLabel, danger: true,
  });
}
