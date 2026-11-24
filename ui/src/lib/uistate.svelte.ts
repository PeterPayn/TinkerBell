import { api } from "./api";

// Small remembered screen state (sidebar sections open or closed, the last phone transfer, the
// test-task position). It lives in the database `settings` table under keys that start with `ui.`
// and loads once, before the first window is drawn. A failed save leaves the value for this run only.
const store = $state<{ values: Record<string, string> }>({ values: {} });
let loading: Promise<void> | null = null;

export function loadUiState(): Promise<void> {
  loading ??= api
    .uiState()
    .then((v) => void (store.values = { ...v, ...store.values }))
    .catch(() => {
      // No database (dev server): everything starts at its default.
    });
  return loading;
}

export const uiState = {
  get(key: string): string | undefined {
    return store.values[key];
  },
  set(key: string, value: string) {
    store.values[key] = value;
    void api.setUiState(key, value).catch(() => {});
  },
};
