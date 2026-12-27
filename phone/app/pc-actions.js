// The actions sheet of a PC task.
import { SNOOZE_CHOICES, snoozeUntil } from "../snooze.js";
import { renderSuggest } from "./composer.js";
import { els } from "./dom.js";
import { toast } from "./feedback.js";
import { linger, render } from "./list.js";
import { session } from "./session.js";
import { persist, state } from "./store.js";
import { toggleLaptop } from "./task-actions.js";
import { brief } from "./util.js";

// ---- actions on a laptop entry: Done, Edit text, Waiting, Important, snooze, Drop (the row's ⋯ button)
// `outcome` names what changed and offers Undo (the inverse is the old value); without it the caller gives its own feedback.
export function change(e, prop, value, outcome = "") {
  const was = { value: e[prop], timing: e.timing };
  e[prop] = value;
  e.at = Date.now();
  // A snooze change settles a snooze that ran out (same rule as the laptop's timing_at).
  if (prop === "snooze") e.timing = Math.floor(e.at / 1000);
  persist();
  render();
  els.actSheet.hidden = true;
  if (outcome) {
    toast(outcome, { label: "Undo", run: () => {
      e[prop] = was.value;
      if (prop === "snooze") e.timing = was.timing;
      e.at = Date.now();
      persist();
      render();
    } });
  }
}

export function openActions(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e) return;
  const button = (label, on, run, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.className = cls;
    b.classList.toggle("on", on);
    b.addEventListener("click", run);
    return b;
  };
  const head = document.createElement("h3");
  head.textContent = "Snooze";
  const nowSecs = Math.floor(Date.now() / 1000);
  const dropped = e.status === "dropped";
  els.actTitle.textContent = e.text;
  const doneButton = button(e.done ? "Done (tap to reopen)" : "Mark done", e.done, () => { els.actSheet.hidden = true; toggleLaptop(id); }, e.done ? "" : "primary");
  // A done entry is closed on the laptop, so only reopening makes sense.
  if (e.done) {
    els.actBody.replaceChildren(doneButton);
    els.actSheet.hidden = false;
    return;
  }
  els.actBody.replaceChildren(
    doneButton,
    button("Edit text", false, () => startEditLap(id)),
    ...(dropped ? [button("Deleted (tap to bring back)", true, () => change(e, "status", "open", `Brought back: ${brief(e.text)}`))] : [
      button(e.status === "waiting" ? "Waiting (tap to set back to Open)" : "Set to Waiting", e.status === "waiting", () => change(e, "status", e.status === "waiting" ? "open" : "waiting", `${e.status === "waiting" ? "Back to Open" : "Set to Waiting"}: ${brief(e.text)}`)),
    ]),
    button(e.important ? "Important (tap to remove)" : "Mark important", e.important, () => change(e, "important", !e.important, `${e.important ? "Importance removed" : "Marked important"}: ${brief(e.text)}`)),
    head,
    ...SNOOZE_CHOICES.map(([choice, label]) => button(label, false, () => change(e, "snooze", snoozeUntil(choice, nowSecs), `Snoozed (${label}): ${brief(e.text)}`))),
    ...(e.snooze ? [button("Clear snooze", false, () => change(e, "snooze", null, `Snooze cleared: ${brief(e.text)}`))] : []),
    ...(dropped ? [] : [button("Delete task", false, () => {
      const was = e.status;
      linger("laptop:" + id);
      change(e, "status", "dropped");
      toast(`Deleted: ${brief(e.text)}`, { label: "Undo", run: () => change(e, "status", was) });
    }, "danger")]),
  );
  els.actSheet.hidden = false;
}

function startEditLap(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e) return;
  session.editingId = null;
  session.editingLap = id;
  els.actSheet.hidden = true;
  els.field.value = session.editFrom = e.text;
  render();
  els.field.focus();
  renderSuggest();
}

export function initPcActions() {
  els.actClose.addEventListener("click", () => { els.actSheet.hidden = true; });
}
