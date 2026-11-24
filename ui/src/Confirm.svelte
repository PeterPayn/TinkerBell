<script lang="ts">
  import Modal from "./Modal.svelte";

  // Asks before a mass action (several entries at once) and says how many are changed.
  let { title, text, action, danger = false, onconfirm, oncancel }: {
    title: string;
    text: string;
    action: string;
    danger?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

</script>

<!-- Focus starts on Cancel: a stray Enter never confirms a mass change. -->
<Modal label={title} cls="confirm" role="alertdialog" focus=".cancel" onclose={oncancel}>
    <header class="d-head"><span class="d-title">{title}</span></header>
    <p class="d-note">{text}</p>
    <div class="confirm-btns">
      <button type="button" class="chip cancel" onclick={oncancel}>Cancel</button>
      <button type="button" class="chip" class:danger class:accent={!danger} onclick={onconfirm}>{action}</button>
    </div>
</Modal>
