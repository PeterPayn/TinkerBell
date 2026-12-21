// One icon for how a task stands with the PC (same drawing as ui/src/PhoneMark.svelte).
// both: linked, in sync. pending: a change here waits for the next Send to PC (dot). to_phone: this phone keeps its
// own changes and sends none, the PC's still arrive (arrow).
const BODY = '<rect x="13.5" y="1.5" width="6" height="13" rx="1.5"/>';
const PATHS = {
  both: '<path d="M2 6.5a4 4 0 0 1 7-1.5M10 2v3H7M9 9.5a4 4 0 0 1-7 1.5M1 14v-3h3"/>',
  pending: '<path d="M2 6.5a4 4 0 0 1 7-1.5M10 2v3H7M9 9.5a4 4 0 0 1-7 1.5M1 14v-3h3"/><circle cx="21.5" cy="3" r="2" fill="currentColor" stroke="none"/>',
  to_phone: '<path d="M1.5 8h9M8 5l3 3-3 3"/>',
};
export function phoneIconSvg(state, scale = 1) {
  return `<svg viewBox="0 0 24 16" width="${24 * scale}" height="${16 * scale}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${BODY}${PATHS[state]}</svg>`;
}
