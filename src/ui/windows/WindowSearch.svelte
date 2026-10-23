<!--
  WindowSearch.svelte — recherche LOCALE d'une fenêtre de section : ne propose que les lignes de SA fenêtre
  (`searchInWindow`, voir windowSearch.ts), jamais celles d'une autre section — la palette « Aller à » (Ctrl+K) reste
  la seule recherche transversale. Choisir un résultat repositionne la fenêtre déjà ouverte (`windows.open` sur le même
  id : scroll + surlignage de l'ancre ; éditeur de préréglage ou vue Discord au besoin), sans en ouvrir une autre.
  À poser dans le `header` de WindowBody (fixe, hors du défilement). `data-search-global` : le filtre propre à une
  section (liste de raccourcis, exclusions…) garde la priorité pour Ctrl+F.
-->
<script lang="ts">
  import { Search, X, CornerDownLeft } from "@lucide/svelte";
  import { windows } from "$lib/stores/app/windows.svelte";
  import type { WindowId } from "$lib/stores/app/windowsModel";
  import { anchorOf, searchInWindow, type LocalEntry } from "$lib/stores/prefs/windowSearch";

  let {
    windowId,
    placeholder = "Rechercher dans cette section…",
    ariaLabel = "Rechercher dans cette section",
    emptyLabel = "Aucune ligne de cette section ne correspond à",
  }: {
    windowId:     WindowId;
    placeholder?: string;
    ariaLabel?:   string;
    emptyLabel?:  string;
  } = $props();

  let query   = $state("");
  let focused = $state(false);
  let active  = $state(0);
  let input   = $state<HTMLInputElement | null>(null);

  const results = $derived(searchInWindow(windowId, query));
  const open    = $derived(focused && query.trim().length > 0);

  // La sélection revient en haut quand la requête change.
  $effect(() => { query; active = 0; });

  function choose(e: LocalEntry) {
    // Toujours l'id de CETTE fenêtre : la recherche locale ne change jamais de section.
    void windows.open({
      id: windowId,
      anchor: anchorOf(e),
      ...(e.sub ? { sub: e.sub } : {}),
      ...(e.editor ? { editor: true } : {}),
    });
    query = "";
    input?.blur();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" && results.length) {
      e.preventDefault();
      active = (active + 1) % results.length;
    } else if (e.key === "ArrowUp" && results.length) {
      e.preventDefault();
      active = (active - 1 + results.length) % results.length;
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      if (query) query = "";
      else input?.blur();
    }
  }
</script>

<div class="ss-wrap">
  <div class="ss-field">
    <Search class="w-3 h-3 ss-icon" />
    <input
      bind:this={input}
      bind:value={query}
      onfocus={() => (focused = true)}
      onblur={() => (focused = false)}
      onkeydown={onKeydown}
      type="text"
      class="ss-input"
      data-search-field
      data-search-global
      {placeholder}
      aria-label={ariaLabel}
      role="combobox"
      aria-expanded={open}
      aria-controls="ss-results"
      autocomplete="off"
      spellcheck="false"
    />
    {#if query}
      <button type="button" class="ss-clear" aria-label="Effacer la recherche"
        onmousedown={(e) => e.preventDefault()}
        onclick={() => { query = ""; input?.focus(); }}>
        <X class="w-3 h-3" />
      </button>
    {/if}
  </div>

  {#if open}
    <ul class="ss-results" id="ss-results" role="listbox">
      {#if results.length === 0}
        <li class="ss-empty">{emptyLabel} « {query.trim()} ».</li>
      {:else}
        {#each results as r, i (`${r.sub ?? ""}|${r.label}`)}
          <li role="option" aria-selected={i === active}>
            <button
              type="button"
              class="ss-item"
              class:ss-item--active={i === active}
              onmousedown={(e) => e.preventDefault()}
              onmouseenter={() => (active = i)}
              onclick={() => choose(r)}
            >
              <span class="ss-label">{r.label}</span>
              <span class="ss-section">{r.section}</span>
              {#if i === active}<CornerDownLeft class="w-3 h-3 ss-enter" />{/if}
            </button>
          </li>
        {/each}
      {/if}
    </ul>
  {/if}
</div>

<style>
  .ss-wrap {
    position: relative;
    padding: var(--win-search-py, 10px) var(--win-search-px, 32px);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .ss-field {
    position: relative;
    max-width: 420px;
  }
  :global(.ss-field .ss-icon) {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-subtext2);
    pointer-events: none;
  }
  .ss-input {
    width: 100%;
    padding: var(--win-search-in-py, 7px) 30px;
  }
  .ss-clear {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    padding: 4px;
    color: var(--color-subtext);
    background: transparent;
    border: none;
  }
  .ss-clear:hover { color: var(--color-text); }

  .ss-results {
    position: absolute;
    z-index: 30;
    left: var(--win-search-px, 32px);
    right: var(--win-search-px, 32px);
    max-width: 420px;
    top: calc(100% - 4px);
    margin: 0;
    padding: 4px;
    list-style: none;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.28);
    max-height: 320px;
    overflow-y: auto;
  }
  .ss-item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    text-align: left;
    background: transparent;
    border: none;
    border-radius: var(--radius-xs);
  }
  .ss-item--active {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
  }
  .ss-label {
    font-size: var(--fs-sm);
    color: var(--color-text);
  }
  .ss-section {
    margin-left: auto;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  :global(.ss-item .ss-enter) {
    color: var(--color-subtext2);
    align-self: center;
    flex-shrink: 0;
  }
  .ss-empty {
    padding: 10px 8px;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
</style>