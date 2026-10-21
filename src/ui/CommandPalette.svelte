<!--
  CommandPalette.svelte — palette de commandes (Ctrl+K par défaut, configurable).
  Liste toutes les actions du store de raccourcis (Fichiers, Encodage, Navigation, Interface),
  avec leur raccourci actuel. Exécution via l'évènement `app:run-shortcut` : mêmes gardes
  métier que le clavier (pas de « Vider la session » pendant un encodage, etc.).
  Les actions propres à la ligne focalisée (touches I, A, F…) n'y figurent pas.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Search } from "@lucide/svelte";
  import { shortcutsStore, bindingLabel, type ShortcutId } from "$lib/stores/prefs/shortcuts.store.svelte";

  let { onclose }: { onclose: () => void } = $props();

  const GROUPS = ["Fichiers", "Encodage", "Inspecteur", "Navigation", "Interface"];
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  type Cmd = { id: ShortcutId; group: string; label: string; keys: string[]; hay: string };

  const all = $derived<Cmd[]>(
    shortcutsStore.shortcuts
      .filter((s) => GROUPS.includes(s.group) && s.id !== "command-palette")
      .map((s) => ({
        id: s.id, group: s.group,
        // Les descriptions du store portent parfois un détail entre parenthèses : on le garde pour la recherche seulement.
        label: s.description.replace(/\s*\(.*\)\s*$/, ""),
        keys: bindingLabel(s.binding),
        hay: norm(`${s.group} ${s.description}`),
      })),
  );

  let query = $state("");
  let active = $state(0);
  let inputEl: HTMLInputElement | undefined = $state();
  let listEl: HTMLUListElement | undefined = $state();

  const results = $derived.by<Cmd[]>(() => {
    const tokens = norm(query).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return all;
    return all
      .filter((c) => tokens.every((t) => c.hay.includes(t)))
      .sort((a, b) => a.hay.indexOf(tokens[0]) - b.hay.indexOf(tokens[0]));
  });

  $effect(() => { void results; active = 0; });

  async function run(c: Cmd | undefined) {
    if (!c) return;
    onclose();
    await tick();
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: c.id }));
  }

  function scrollActive() {
    void tick().then(() => listEl?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onclose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(active + 1, results.length - 1); scrollActive(); }
    else if (e.key === "ArrowUp")   { e.preventDefault(); active = Math.max(active - 1, 0); scrollActive(); }
    else if (e.key === "Enter")     { e.preventDefault(); void run(results[active]); }
  }

  onMount(() => inputEl?.focus());
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" data-surface="modal-backdrop" role="dialog" aria-modal="true" aria-label="Palette de commandes" tabindex="-1" onclick={onclose}>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="panel" data-surface="palette" onclick={(e) => e.stopPropagation()} onkeydown={onKey}>
    <div class="search">
      <Search size={15} aria-hidden="true" />
      <input
        bind:this={inputEl}
        bind:value={query}
        type="text"
        class="q"
        role="combobox"
        aria-expanded="true"
        aria-controls="cp-list"
        aria-activedescendant={results[active] ? `cp-${results[active].id}` : undefined}
        placeholder="Taper une commande…"
        autocomplete="off"
        spellcheck="false"
      />
    </div>

    <ul class="list" id="cp-list" role="listbox" bind:this={listEl}>
      {#each results as c, i (c.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id={`cp-${c.id}`}
          role="option"
          aria-selected={i === active}
          class="row"
          class:row--on={i === active}
          onmousemove={() => (active = i)}
          onclick={() => run(c)}
        >
          <span class="grp">{c.group}</span>
          <span class="lbl">{c.label}</span>
          <span class="keys">
            {#each c.keys as k, ki}{#if ki > 0}<span class="plus">+</span>{/if}<kbd>{k}</kbd>{/each}
          </span>
        </li>
      {:else}
        <li class="none">Aucune commande ne correspond.</li>
      {/each}
    </ul>

    <footer class="foot"><kbd>↑</kbd><kbd>↓</kbd> naviguer · <kbd>↵</kbd> exécuter · <kbd>Échap</kbd> fermer</footer>
  </div>
</div>

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 9100;
    display: flex; justify-content: center; align-items: flex-start;
    padding-top: 14vh;
    background: rgba(0, 0, 0, 0.35);
  }
  .panel {
    width: min(560px, 92vw);
    max-height: 62vh;
    display: flex; flex-direction: column;
    background: var(--color-panel);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-card);
    box-shadow: var(--sh-modal);
    overflow: hidden;
  }
  .search {
    display: flex; align-items: center; gap: var(--sp-4);
    padding: 0 var(--sp-5);
    height: 44px;
    border-bottom: 1px solid var(--color-border);
    color: var(--color-subtext);
  }
  .q {
    flex: 1; min-width: 0; height: 100%;
    border: none !important; background: transparent !important; outline: none !important;
    font-family: inherit !important; font-size: var(--fs-md); color: var(--color-text);
  }
  .list { margin: 0; padding: var(--sp-2); list-style: none; overflow-y: auto; flex: 1; }
  .row {
    display: grid; grid-template-columns: 78px 1fr auto; align-items: center; gap: var(--sp-4);
    height: 32px; padding: 0 var(--sp-4);
    border-radius: var(--r-ctl); cursor: default;
    font-size: var(--fs-sm); color: var(--color-text);
  }
  .row--on { background: color-mix(in srgb, var(--color-accent) 16%, transparent); }
  .grp { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .keys { display: inline-flex; align-items: center; gap: 2px; }
  .plus { color: var(--color-subtext2); font-size: var(--fs-2xs); }
  kbd {
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs);
    padding: 1px 5px; border-radius: var(--r-ctl);
    background: var(--color-surface); border: 1px solid var(--color-border);
    color: var(--color-subtext);
  }
  .none { padding: var(--sp-6); text-align: center; color: var(--color-subtext); font-size: var(--fs-sm); }
  .foot {
    display: flex; align-items: center; gap: var(--sp-2);
    padding: var(--sp-3) var(--sp-5);
    border-top: 1px solid var(--color-border);
    font-size: var(--fs-2xs); color: var(--color-subtext2);
  }
</style>
