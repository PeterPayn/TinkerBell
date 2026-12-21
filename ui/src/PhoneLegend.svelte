<script lang="ts">
  import PhoneMark from "./PhoneMark.svelte";
  // The three marks and what each means; used on the Phone screen and in Help.
  const marks: { state: "both" | "pending" | "to_phone"; text: string }[] = [
    { state: "both", text: "Linked: both sides update each other" },
    { state: "pending", text: "A change here waits for the next Send to phone" },
    { state: "to_phone", text: "The phone keeps its own changes; yours still arrive" },
  ];
</script>

<ul class="phone-legend">
  {#each marks as m (m.state)}<li><span class="phone-mark" class:pending={m.state === "pending"}><PhoneMark state={m.state} scale={1.2} /></span>{m.text}</li>{/each}
</ul>
