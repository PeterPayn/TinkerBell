// Track pending requests as well as displayed entries. Invalidating a request
// prevents its late answer from putting private text back into memory.
export function revealGuard() {
  const generations = new Map<number, number>();
  let next = 0;
  return {
    begin(id: number) {
      const generation = ++next;
      generations.set(id, generation);
      return () => generations.get(id) === generation;
    },
    hide(id: number) { generations.delete(id); },
    hideAll() { generations.clear(); },
  };
}
