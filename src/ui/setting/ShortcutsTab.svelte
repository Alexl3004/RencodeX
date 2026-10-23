<!-- ShortcutsTab.svelte — édition des raccourcis. Lit/écrit directement le store. -->
<script lang="ts">
  import { RotateCcw, Pencil, Check, X, Search } from "@lucide/svelte";
  import {
    shortcutsStore,
    bindingLabel,
    bindingText,
    type ShortcutId,
    type Binding,
  } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { Button, Field, SettingGroup, SettingRow, TabView } from "$components/base";
  import { SHORTCUTS_FILTER_TAB, WINDOW_TABS } from "$lib/ui/windowTabs";
  import { shortcutTabOf } from "$lib/ui/shortcutsTabs";
  import KeyCapture from "$components/KeyCapture.svelte";

  let editingId = $state<ShortcutId | null>(null);
  let pendingBind = $state<Binding | null>(null);

  // ── Filtre ────────────────────────────────────────────────────────────────
  let filter = $state("");

  /** Minuscules + sans accents : « eteindre » trouve « Éteindre ». */
  const norm = (str: string) =>
    str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  /** Tous les mots saisis doivent être présents (ET), dans n'importe quel ordre. */
  const terms = $derived(norm(filter).split(/\s+/).filter(Boolean));

  function matches(s: { id: ShortcutId; group: string; description: string; binding: Binding }) {
    if (editingId === s.id) return true; // ne jamais faire disparaître la ligne en cours d'édition
    if (terms.length === 0) return true;
    const hay = norm(
      `${s.description} ${s.group} ${bindingText(s.binding)} ${bindingLabel(s.binding).join(" ")}`,
    );
    return terms.every((t) => hay.includes(t));
  }

  const groups = $derived(
    [...new Set(shortcutsStore.shortcuts.map((s) => s.group))]
      .map((g) => ({
        label: g,
        shortcuts: shortcutsStore.shortcuts.filter((s) => s.group === g && matches(s)),
      }))
      .filter((g) => g.shortcuts.length > 0),
  );

  /** Filtre actif : un seul onglet « Résultats filtrés » remplace les onglets (le panneau sélectionné d'avant est restauré à l'effacement). */
  const filtering = $derived(terms.length > 0);
  const groupsOf = (tab: string) => groups.filter((g) => shortcutTabOf(g.label) === tab);

  const total = $derived(shortcutsStore.shortcuts.length);
  const shown = $derived(groups.reduce((n, g) => n + g.shortcuts.length, 0));

  const conflictWith = $derived(
    pendingBind && editingId ? (shortcutsStore.conflict(pendingBind, editingId) ?? null) : null,
  );

  function onFilterKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && filter) {
      e.preventDefault();
      e.stopPropagation();
      filter = "";
    }
  }

  function startEdit(id: ShortcutId) {
    editingId = id;
    pendingBind = null;
  }
  function cancelEdit() {
    editingId = null;
    pendingBind = null;
  }
  function confirmEdit() {
    if (!editingId || !pendingBind || conflictWith) return;
    shortcutsStore.set(editingId, pendingBind);
    cancelEdit();
  }
</script>

<!-- Un groupe de raccourcis = une SettingGroup ; chaque onglet montre les groupes qui lui sont attribués (shortcutsTabs.ts). -->
{#snippet groupList(list: typeof groups)}
  {#each list as group (group.label)}
    <SettingGroup title={group.label}>
      {#each group.shortcuts as s (s.id)}
        <SettingRow title={s.description} class={editingId === s.id ? "row--editing" : ""}>
          {#if editingId === s.id}
            {#if conflictWith}
              <span class="conflict">⚠ Conflit : {conflictWith.description}</span>
            {/if}
            <KeyCapture bind:value={pendingBind} />
            <button type="button" class="icon-btn-inline" onclick={confirmEdit}
              disabled={!pendingBind || !!conflictWith} title="Confirmer" aria-label="Confirmer">
              <Check class="w-3.5 h-3.5" />
            </button>
            <button type="button" class="icon-btn-inline" onclick={cancelEdit}
              title="Annuler" aria-label="Annuler">
              <X class="w-3.5 h-3.5" />
            </button>
          {:else}
            <span class="keys-wrap">
              {#each bindingLabel(s.binding) as key, i}
                {#if i > 0}<span class="plus">+</span>{/if}
                <kbd class="key">{key}</kbd>
              {/each}
            </span>
            <button type="button" class="icon-btn-inline" onclick={() => startEdit(s.id)}
              title="Modifier" aria-label="Modifier">
              <Pencil class="w-3.5 h-3.5" />
            </button>
            <button type="button" class="icon-btn-inline" onclick={() => shortcutsStore.reset(s.id)}
              title="Réinitialiser ce raccourci" aria-label="Réinitialiser ce raccourci">
              <RotateCcw class="w-3.5 h-3.5" />
            </button>
          {/if}
        </SettingRow>
      {/each}
    </SettingGroup>
  {/each}
{/snippet}

{#snippet tabNav()}{@render groupList(groupsOf("nav"))}{/snippet}
{#snippet tabFiles()}{@render groupList(groupsOf("files"))}{/snippet}
{#snippet tabEncoding()}{@render groupList(groupsOf("encoding"))}{/snippet}
{#snippet tabKeyboard()}{@render groupList(groupsOf("keyboard"))}{/snippet}
{#snippet tabInspector()}{@render groupList(groupsOf("inspector"))}{/snippet}
{#snippet tabResults()}
  {#if groups.length === 0}
    <div class="empty">Aucun raccourci ne correspond à « {filter.trim()} ».</div>
  {/if}
  {@render groupList(groups)}
{/snippet}

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Raccourcis clavier</h2>
      <p class="section-desc">
        Personnalisez les raccourcis. Les modifications sont appliquées
        immédiatement et enregistrées localement.
      </p>
    </div>
    <Button class="shrink-0" onclick={() => shortcutsStore.reset()}>
      <RotateCcw class="w-3.5 h-3.5 shrink-0" /> Réinitialiser tout
    </Button>
  </header>

  <div class="search-block">
    <div class="search-wrap">
      <Search class="w-3 h-3 search-icon" />
      <Field
        class="search-input"
        data-search-field
        bind:value={filter}
        onkeydown={onFilterKeydown}
        placeholder="Filtrer par action, groupe ou touche…"
        aria-label="Filtrer les raccourcis"
        autocomplete="off"
        spellcheck={false}
      />
      {#if filter}
        <button type="button" class="search-clear" onclick={() => (filter = "")}
          title="Effacer le filtre" aria-label="Effacer le filtre">
          <X class="w-3 h-3" />
        </button>
      {/if}
    </div>
    <span class="search-count" aria-live="polite">
      {filter.trim() ? `${shown} / ${total}` : `${total}`} raccourcis
    </span>
  </div>

  <TabView
    label="Sections des raccourcis"
    tabs={filtering
      ? [{ ...SHORTCUTS_FILTER_TAB, content: tabResults }]
      : [
          { ...WINDOW_TABS["settings-shortcuts"][0], content: tabNav },
          { ...WINDOW_TABS["settings-shortcuts"][1], content: tabFiles },
          { ...WINDOW_TABS["settings-shortcuts"][2], content: tabEncoding },
          { ...WINDOW_TABS["settings-shortcuts"][3], content: tabKeyboard },
          { ...WINDOW_TABS["settings-shortcuts"][4], content: tabInspector },
        ]}
  />
</section>

<style>
  /* Mise en page alignée sur les autres pages de réglages */
  .content-section {
    padding: var(--win-pad-page, 28px 32px);
    display: flex;
    flex-direction: column;
    gap: var(--win-gap, 24px);
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 4px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }
  .icon-btn-inline {
    color: var(--color-subtext);
    background: transparent;
    border: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .icon-btn-inline:hover:not(:disabled) {
    color: var(--color-text);
  }
  .icon-btn-inline:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* Filtre */
  .search-block {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .search-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  :global(.search-wrap .search-icon) {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-subtext2);
    pointer-events: none;
  }
  .search-wrap :global(.search-input) { width: 100%; padding-left: 30px; padding-right: 30px; }
  .search-clear {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    color: var(--color-subtext);
    background: transparent;
    border: none;
  }
  .search-clear:hover {
    color: var(--color-text);
  }
  .search-count {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .empty {
    padding: 24px 12px;
    text-align: center;
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--r-card);
  }

  /* Ligne en cours d'édition (classe passée à SettingRow → :global). */
  :global(.row--editing) { background: color-mix(in srgb, var(--color-accent) 8%, transparent); }
  .keys-wrap {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    margin-right: 4px;
  }
  .plus {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    margin: 0 1px;
  }
  .key {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 26px;
    height: 22px;
    padding: 0 6px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-text);
    background: var(--color-panel2);
    border: 1px solid var(--color-border2);
    border-bottom-width: 2px;
    border-radius: var(--r-ctl);
    white-space: nowrap;
  }
  .conflict {
    font-size: var(--fs-xs);
    color: var(--color-warning);
    white-space: nowrap;
  }
</style>