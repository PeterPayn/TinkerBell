<script lang="ts">
  import { fade, fly } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { tabInk } from "./lib/tabink";
  import Detail from "./Detail.svelte";
  import { reveals } from "./lib/reveal.svelte";
  import Folders from "./Folders.svelte";
  import Persons from "./Persons.svelte";
  import Views from "./Views.svelte";
  import EyeButton from "./EyeButton.svelte";
  import Today from "./Today.svelte";
  import About from "./About.svelte";
  import HelpNote from "./HelpNote.svelte";
  import EndOfDay from "./EndOfDay.svelte";
  import WindowButtons from "./WindowButtons.svelte";
  import Help from "./Help.svelte";
  import Settings from "./Settings.svelte";
  import Section from "./Section.svelte";
  import AddPopover from "./AddPopover.svelte";
  import { reservedNote } from "./lib/entryline";
  import Confirm from "./Confirm.svelte";
  import Phone from "./Phone.svelte";
  import Batch from "./Batch.svelte";
  import bell from "./assets/tinkerbell.png";
  import { droppable } from "./lib/dnd";
  import EntryList from "./EntryList.svelte";
  import Splitter from "./Splitter.svelte";
  import PanelPointer from "./PanelPointer.svelte";
  import { createListState } from "./lib/listState.svelte";
  const vm = createListState();
  let drawer = $derived(vm.drawer);
  let showSettings = $derived(vm.showSettings);
  let showHelp = $derived(vm.showHelp);
  let showAbout = $derived(vm.showAbout);
  let showPhone = $derived(vm.showPhone);
  let showBatch = $derived(vm.showBatch);
  let nudge = $derived(vm.nudge);
  let selected = $derived(vm.selected);
  let inView = $derived(vm.inView);
  let list = $derived(vm.list);
  let counts = $derived(vm.counts);
  let views = $derived(vm.views);
  let currentSpec = $derived(vm.currentSpec);
  let showHiddenTags = $derived(vm.showHiddenTags);
  let tags = $derived(vm.tags);
  let tagFolders = $derived(vm.tagFolders);
  let tagFolderFilters = $derived(vm.tagFolderFilters);
  let filters = $derived(vm.filters);
  let showHiddenPersons = $derived(vm.showHiddenPersons);
  let persons = $derived(vm.persons);
  let personFolders = $derived(vm.personFolders);
  let personFolderFilters = $derived(vm.personFolderFilters);
  let personFilters = $derived(vm.personFilters);
  let helpTopic = $derived(vm.helpTopic);
  let marked = $derived(vm.marked);
  let swapFrom = $derived(vm.swapFrom);
  let colorOf = $derived(vm.colorOf);
  let personColor = $derived(vm.personColor);
  let note = $derived(vm.note);
  let ask = $derived(vm.ask);
  let showEndOfDay = $derived(vm.showEndOfDay);
  let undo = $derived(vm.undo);
  let notice = $derived(vm.notice);
  let screen = $derived(vm.screen);
  let version = $derived(vm.version);
  const { onKey, loadNudge, view, openBrief, dropStatus, dropDelete, applyView, refresh, offerUndo, addTag, addFolder, toggleFolderFilter, toggleFilter, dropTag, addPerson, togglePersonFilter, dropPerson, imported, dismissNudge, say, showFromPhone, panelDelete, panelDone, reviewNext, show, saveNote, undoDelete, lists, statusDrop } = vm;
</script>

<svelte:window onkeydown={(e) => onKey(e)} onblur={() => reveals.hideAll()} onfocus={loadNudge} />

<div class="main-root">
<header class="titlebar">
  <div class="grip" data-tauri-drag-region aria-hidden="true"></div>
  <div class="tb-row" data-tauri-drag-region>
    <button type="button" class="chip menu-btn" data-help="sort" aria-label="Open sidebar" onclick={() => (vm.drawer = !drawer)}>☰</button>
    <span class="theme-mark mark-38" data-tauri-drag-region><img class="tb-icon" src={bell} alt="" draggable="false" data-tauri-drag-region /></span>
    <span class="tb-name" data-help="about" data-tauri-drag-region>TinkerBell</span>
    <nav class="tb-menu" aria-label="App" use:tabInk={`${showSettings}${showPhone}${showHelp}${showAbout}`}>
      <button type="button" class="tb-btn" class:on={!showSettings && !showHelp && !showAbout && !showPhone} data-help="move" onclick={() => view("list")}>Tasks</button>
      <button type="button" class="tb-btn" class:on={showSettings} data-help="settings" onclick={() => view("settings")}>Settings</button>
      <button type="button" class="tb-btn" class:on={showPhone} data-help="phone" onclick={() => view("phone")}>Phone</button>
      <button type="button" class="tb-btn" class:on={showHelp} data-help="help" onclick={() => view("help")}>Help</button>
      <button type="button" class="tb-btn" class:on={showAbout} class:nudge={nudge?.show} data-help="about" onclick={() => view("about")}>About</button>
      <span class="tb-ink" aria-hidden="true"></span>
    </nav>
    <span class="tb-spacer" data-tauri-drag-region></span>
    <WindowButtons kind="main" />
  </div>
</header>
<div class="main-body" class:has-detail={selected !== null} class:splitting={vm.panel.splitting} bind:this={vm.panel.mainBody} style:--detail-w={vm.panel.detailW === null ? undefined : `${vm.panel.detailW}px`}>
  <nav class="lists" class:open={drawer} aria-label="Sidebar">
    <div class="specials">
      <button type="button" class="special" class:on={!inView && list === "brief"} data-help="brief" onclick={() => void openBrief()}>Morning brief{vm.briefCount > 0 ? ` (${vm.briefCount})` : ""}</button>
      <button type="button" class="special" data-help="eod" title="Celebrate everything you finished" onclick={() => (vm.showEndOfDay = true)}>End of day{vm.eodCount > 0 ? ` (${vm.eodCount})` : ""}</button>
    </div>
    <Section id="status" title="Status" help="sort">
      {#each lists as l (l.id)}
        {@const target = statusDrop[l.id]}
        <button type="button" class="list" class:on={!inView && list === l.id} onclick={() => ((vm.list = l.id), view("list"))}
          use:droppable={{ ondrop: target ? (ids) => dropStatus(ids, target.status, target.label) : l.id === "deleted" ? dropDelete : undefined }}>
          <span>{l.label}</span><span class="count">{counts[l.id] ?? ""}</span>
        </button>
      {/each}
    </Section>
    <Section id="views" title="Views" help="views">
      <Views {views} current={currentSpec} onapply={applyView} onchange={refresh} onundo={offerUndo} />
    </Section>
    <Section id="folders" title="Tags" help="tags">
      {#snippet action()}<EyeButton head off={!showHiddenTags} pressed={showHiddenTags} label={showHiddenTags ? "Hide the hidden tags again" : "Show hidden tags"} onclick={() => (vm.showHiddenTags = !showHiddenTags)} /><AddPopover label="Add tag or folder" items={[{ label: "Tag", placeholder: "Tag name", onadd: addTag, check: reservedNote }, { label: "Folder", placeholder: "Folder name", folder: true, onadd: (n) => addFolder("tag", n) }]} />{/snippet}
      <Folders showHidden={showHiddenTags} {tags} folders={tagFolders} folderFilters={tagFolderFilters} onfolder={(id, add) => toggleFolderFilter("tag", id, add)} {filters} ontoggle={toggleFilter} onchange={refresh} onundo={offerUndo} ondropto={dropTag} />
    </Section>
    <Section id="persons" title="People" help="persons">
      {#snippet action()}<EyeButton head off={!showHiddenPersons} pressed={showHiddenPersons} label={showHiddenPersons ? "Hide the hidden people again" : "Show hidden people"} onclick={() => (vm.showHiddenPersons = !showHiddenPersons)} /><AddPopover label="Add person or folder" items={[{ label: "Person", placeholder: "Person name", onadd: addPerson }, { label: "Folder", placeholder: "Folder name", folder: true, onadd: (n) => addFolder("person", n) }]} />{/snippet}
      <Persons showHidden={showHiddenPersons} {persons} folders={personFolders} folderFilters={personFolderFilters} onfolder={(id, add) => toggleFolderFilter("person", id, add)} filters={personFilters} ontoggle={togglePersonFilter} onchange={refresh} onundo={offerUndo} ondropto={dropPerson} />
    </Section>
  </nav>

  <div class="screen-stack">
    {#key screen}
      <div class="screen-layer" transition:fade={{ duration: ms() }}>
        {#if showHelp}
          <Help topic={helpTopic} onclear={() => (vm.helpTopic = "")} />
        {:else if showSettings}
          <Settings onimported={imported} />
        {:else if showAbout}
          <About {nudge} ondismiss={dismissNudge} />
        {:else if showBatch}
          <Batch onchange={refresh} onundo={offerUndo} {say} />
        {:else if showPhone}
          <Phone onchange={refresh} say={say} onshow={showFromPhone} />
        {:else}
          <EntryList {vm} />
        {/if}
      </div>
    {/key}
  </div>

  {#if selected !== null || !inView}
    <Splitter panel={vm.panel} />
  {/if}
  {#if selected !== null || !inView}
    <div class="panel-stack">
      {#if selected !== null}
        <div class="panel-layer" in:fly={{ x: 16, duration: ms() }} out:fade={{ duration: ms() }}>
          <Detail id={selected} pinned={marked.includes(selected)} from={swapFrom} onchange={refresh} ondelete={panelDelete} ondone={panelDone} onundo={offerUndo} onclose={() => (vm.selected = null)} reviewNext={reviewNext} nextAny={list === "brief"} />
        </div>
      {:else}
        <div class="panel-layer" transition:fade={{ duration: ms() }}>
          <Today onopen={(id) => void show(id)} onapply={() => void openBrief(false)} tagColor={colorOf} {personColor} {version} />
        </div>
      {/if}
    </div>
  {/if}
  <PanelPointer panel={vm.panel} />
</div>
</div>

{#if note}
  <HelpNote x={note.x} y={note.y} onsave={saveNote} onclose={() => (vm.note = null)} />
{/if}
{#if ask !== null}
  <Confirm title={ask.title} text={ask.text} action={ask.action} danger={ask.danger}
    oncancel={() => (vm.ask = null)}
    onconfirm={() => {
      const job = ask?.run;
      vm.ask = null;
      void job?.();
    }} />
{/if}
{#if showEndOfDay}
  <EndOfDay onclose={() => (vm.showEndOfDay = false)} />
{/if}

{#if undo !== null}
  <div class="toast undo-toast" onpointerenter={() => vm.undoHover(true)} onpointerleave={() => vm.undoHover(false)} transition:fly={{ y: 12, duration: ms() }} role="status">
    <span class="toast-label">{#key undo.label}<span transition:fade={{ duration: ms() }}>{undo.label}</span>{/key}</span>
    <button type="button" class="chip on" onclick={undoDelete}>Undo</button>
  </div>
{/if}

{#if notice !== ""}
  <div class="toast notice" class:raised={undo !== null} transition:fly={{ y: 12, duration: ms() }} role="status">{notice}</div>
{/if}

