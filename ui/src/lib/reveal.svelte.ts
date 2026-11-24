// Revealed private entries. The real text lives only here, in memory, and is
// dropped after 30 seconds or when the window loses focus.
import { api } from "./api";
import { revealGuard } from "./revealGuard";
const guard = revealGuard();

export const REVEAL_SECONDS = 30;

interface Shown {
  text: string;
  description: string;
}

const shown = $state<Record<number, Shown>>({});
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export const reveals = {
  /** The real text of a revealed entry, or undefined while it is blurred. */
  get(id: number): Shown | undefined {
    return shown[id];
  },
  /** Fetch the real text and start the 30-second timer. */
  async show(id: number) {
    const current = guard.begin(id);
    const r = await api.reveal(id);
    if (!current()) return;
    shown[id] = { text: r.text, description: r.description };
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => reveals.hide(id), REVEAL_SECONDS * 1000));
  },
  /** Re-read a revealed entry after an edit, without restarting the timer. */
  async refresh(id: number) {
    if (!shown[id]) return;
    const current = guard.begin(id);
    const r = await api.reveal(id);
    if (!current() || !shown[id]) return;
    shown[id] = { text: r.text, description: r.description };
  },
  hide(id: number) {
    guard.hide(id);
    clearTimeout(timers.get(id));
    timers.delete(id);
    delete shown[id];
  },
  hideAll() {
    guard.hideAll();
    for (const id of [...timers.keys()]) reveals.hide(id);
  },
};
