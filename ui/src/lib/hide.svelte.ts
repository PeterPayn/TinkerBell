// Hide and unhide for sidebar rows (tags and persons).
//
// Pressing the eye on a shown row starts a 2 second pending state: the row stays, the icon
// turns into the struck eye and can be pressed again to cancel. When the time is up the row
// fades out, its space closes, and only then is the item saved as hidden.
// Pressing the struck eye on an already hidden row shows it again at once.

const WAIT_MS = 2000;

function fadeMs(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fade")) || 200;
}

export function createHider(save: (id: number, hidden: boolean) => Promise<unknown>, done: () => void) {
  let pending = $state<Set<number>>(new Set());
  let fading = $state<Set<number>>(new Set());
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  const copy = (s: Set<number>, op: (c: Set<number>) => void) => {
    const c = new Set(s);
    op(c);
    return c;
  };

  async function commit(id: number) {
    timers.delete(id);
    fading = copy(fading, (c) => c.add(id));
    // The fade, then the space closes (the row's own CSS transition), then the real change.
    await new Promise((r) => setTimeout(r, fadeMs() * 2));
    try {
      await save(id, true);
    } finally {
      pending = copy(pending, (c) => c.delete(id));
      fading = copy(fading, (c) => c.delete(id));
      done();
    }
  }

  return {
    isPending: (id: number) => pending.has(id),
    isFading: (id: number) => fading.has(id),
    /** The eye was pressed on a row. `hidden` is its saved state. */
    async press(id: number, hidden: boolean) {
      if (hidden) {
        await save(id, false);
        done();
      } else if (pending.has(id)) {
        if (fading.has(id)) return;
        clearTimeout(timers.get(id));
        timers.delete(id);
        pending = copy(pending, (c) => c.delete(id));
      } else {
        pending = copy(pending, (c) => c.add(id));
        timers.set(id, setTimeout(() => commit(id), WAIT_MS));
      }
    },
  };
}
