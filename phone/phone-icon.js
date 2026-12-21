// One icon for how a task stands with the PC (same drawing as ui/src/PhoneMark.svelte).
// both: linked, in sync. pending: a change here waits for the next Send to PC (phone filled in). to_phone: this phone
// keeps its own changes and sends none, the PC's still arrive (arrow).
const PHONE = (fill) => `<rect x="13.5" y="1.5" width="6" height="13" rx="1.5" fill="${fill}"/>`;
const LOOP = '<path d="M1.5 6a4.7 4.7 0 0 1 9 0m0-3.2V6H7.3M10.5 10a4.7 4.7 0 0 1-9 0m0 3.2V10h3.2"/>';
const ARROW = '<path d="M1.5 8h9m-3-3 3 3-3 3"/>';
export function phoneIconSvg(state, scale = 1) {
  const body = PHONE(state === "pending" ? "currentColor" : "none") + (state === "to_phone" ? ARROW : LOOP);
  return `<svg viewBox="0 0 24 16" width="${24 * scale}" height="${16 * scale}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
