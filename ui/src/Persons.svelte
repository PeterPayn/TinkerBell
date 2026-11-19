<script lang="ts">
  import { api, type PersonCount } from "./lib/api";

  let {
    persons,
    filters,
    ontoggle,
    onchange,
    onundo,
  }: {
    persons: PersonCount[];
    filters: number[];
    ontoggle: (id: number) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
  } = $props();

  let editId = $state<number | null>(null);
  let error = $state("");
  const editing = $derived(persons.find((p) => p.id === editId) ?? null);

  async function run(job: () => Promise<unknown>): Promise<boolean> {
    let ok = true;
    try {
      await job();
      error = "";
    } catch (e) {
      error = String(e);
      ok = false;
    }
    onchange();
    return ok;
  }

  async function remove(p: PersonCount) {
    editId = null;
    if (!(await run(() => api.deletePerson(p.id)))) return;
    onundo(`Person "${p.name}" deleted.`, async () => {
      await api.restorePerson(p.id);
      onchange();
    });
  }
</script>

{#if persons.length > 0}
  <section class="folders persons" aria-label="Persons">
    <h2>Persons</h2>
    <ul class="f-tree">
      {#each persons as p (p.id)}
        <li>
          <div class="f-row" class:on={filters.includes(p.id)}>
            <button type="button" class="f-name" onclick={() => ontoggle(p.id)}>
              <span class="f-text">+{p.name}</span>
              <span class="count">{p.count || ""}</span>
            </button>
            <button type="button" class="f-edit" aria-label="Edit person {p.name}" onclick={() => (editId = editId === p.id ? null : p.id)}>✎</button>
          </div>
        </li>
      {/each}
    </ul>
    {#if editing}
      {#key editing.id}
        <div class="f-editor">
          <label class="d-label" for="person-name">Name</label>
          <input id="person-name" class="d-input" value={editing.name}
            onchange={(e) => run(() => api.renamePerson(editing.id, e.currentTarget.value))} />
          <div class="f-line">
            <button type="button" class="chip danger" onclick={() => remove(editing)}>Delete person</button>
            <button type="button" class="chip" onclick={() => (editId = null)}>Close</button>
          </div>
        </div>
      {/key}
    {/if}
    {#if error}<p class="info">{error}</p>{/if}
  </section>
{/if}
