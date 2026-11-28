<!-- ShortcutsTab.svelte — édition des raccourcis. Lit/écrit directement le store. Page à navigation : une
     catégorie par section ; le filtre réduit la liste et affiche toutes les catégories qui correspondent. -->
<script lang="ts">
  import { RotateCcw, Pencil, Check, X } from "@lucide/svelte";
  import {
    shortcutsStore,
    bindingLabel,
    bindingText,
    type ShortcutId,
    type Binding,
  } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { Button, SettingGrid, SettingGroup, SettingPage, SettingRow, SettingStats, SearchField } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import KeyCapture from "#components/KeyCapture.svelte";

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

  const total = $derived(shortcutsStore.shortcuts.length);
  const shown = $derived(groups.reduce((n, g) => n + g.shortcuts.length, 0));

  // Direction B : chiffres clés en tête de page.
  const stats = $derived.by((): StatItem[] => {
    const all = shortcutsStore.shortcuts;
    const custom = Object.keys(shortcutsStore.exportOverrides()).length;
    // Une même touche dans deux catégories peut être voulue (contextes différents) : seuls les doublons d'une même
    // catégorie comptent comme conflits.
    const conflicts = all.filter((s) => all.some((o) => o.id !== s.id && o.group === s.group && shortcutsStore.conflict(s.binding, s.id)?.id === o.id)).length;
    const cats = new Set(all.map((s) => s.group)).size;
    return [
      { label: "Raccourcis", value: String(all.length), detail: `${cats} catégories`, tone: "ok" },
      { label: "Personnalisés", value: String(custom), detail: custom ? "Modifiés par vous" : "Tous par défaut", tone: custom ? "ok" : "off" },
      { label: "Conflits", value: String(conflicts), detail: conflicts ? "Même touche dans une catégorie" : "Aucune touche en double", tone: conflicts ? "warn" : "ok" },
      { label: "Affichés", value: filter.trim() ? `${shown} / ${all.length}` : "Tous", detail: filter.trim() ? `Filtre : « ${filter.trim()} »` : "Aucun filtre", tone: filter.trim() ? "busy" : "off" },
    ];
  });

  const conflictWith = $derived(
    pendingBind && editingId ? (shortcutsStore.conflict(pendingBind, editingId) ?? null) : null,
  );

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

<!-- Un groupe de raccourcis = une SettingGroup, dans l'ordre du store. -->
{#snippet groupList(list: typeof groups)}
  {#each list as group (group.label)}
    <SettingGroup boxed title={group.label}>
      {#each group.shortcuts as s (s.id)}
        <SettingRow title={s.description} class={editingId === s.id ? "sc-row row--editing" : "sc-row"}>
          {#if editingId === s.id}
            {#if conflictWith}
              <span class="conflict">⚠ Conflit : {conflictWith.description}</span>
            {/if}
            <KeyCapture bind:value={pendingBind} />
            <Button variant="ghost" size="sm" class="sc-icon-btn" onclick={confirmEdit}
              disabled={!pendingBind || !!conflictWith} title="Confirmer" aria-label="Confirmer">
              <Check class="ico" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" class="sc-icon-btn" onclick={cancelEdit}
              title="Annuler" aria-label="Annuler">
              <X class="ico" aria-hidden="true" />
            </Button>
          {:else}
            <span class="keys-wrap">
              {#each bindingLabel(s.binding) as key, i}
                {#if i > 0}<span class="plus">+</span>{/if}
                <kbd class="key">{key}</kbd>
              {/each}
            </span>
            <Button variant="ghost" size="sm" class="sc-icon-btn" onclick={() => startEdit(s.id)}
              title="Modifier" aria-label="Modifier">
              <Pencil class="ico" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" class="sc-icon-btn" onclick={() => shortcutsStore.reset(s.id)}
              title="Réinitialiser ce raccourci" aria-label="Réinitialiser ce raccourci">
              <RotateCcw class="ico" aria-hidden="true" />
            </Button>
          {/if}
        </SettingRow>
      {/each}
    </SettingGroup>
  {/each}
{/snippet}


<!-- Page à navigation : une catégorie à la fois ; le filtre cherche dans toutes les catégories (toutes visibles). -->
<SettingPage title="Raccourcis" nav showAll={filter.trim() !== ""} heading description="Cliquez sur un raccourci pour le modifier. Échap annule la saisie.">
  {#snippet toolbar()}
  <div class="search-block">
    <SearchField class="search-wrap" hotkey bind:value={filter} placeholder="Filtrer par action, groupe ou touche…" label="Filtrer les raccourcis" />
    <span class="search-count" aria-live="polite">
      {filter.trim() ? `${shown} / ${total}` : `${total}`} raccourcis
    </span>
    <Button class="shrink-0" onclick={() => shortcutsStore.reset()}>
      <RotateCcw class="ico shrink-0" /> Réinitialiser tout
    </Button>
  </div>

  {/snippet}
  <SettingStats items={stats} label="État des raccourcis" />
  {#if groups.length === 0}
    <div class="empty">Aucun raccourci ne correspond à « {filter.trim()} ».</div>
  {/if}
  <!-- Direction B : une carte par catégorie, deux par ligne. -->
  <SettingGrid>
    {@render groupList(groups)}
  </SettingGrid>
</SettingPage>

<style>
  /* Lignes de raccourci compactes (beaucoup d'entrées par carte). */
  :global(.sg--boxed > .sg-body > .setting-row.sc-row) { --sr-min-h: var(--ctl-h-lg); padding-block: var(--sp-2); }
  /* Boutons-icônes des lignes (<Button ghost>) : carrés de 24 px, texte atténué au repos. */
  :global(.btn.sc-icon-btn) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  :global(.btn.sc-icon-btn:hover:not(:disabled)) { color: var(--color-text); }

  /* Filtre */
  .search-block {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    gap: var(--sp-5);
  }
  .search-block > :global(.btn) { margin-left: auto; }
  .search-block > :global(.search-wrap) {
    flex: 0 1 32rem;
    min-width: 0;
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
    background: var(--color-layer-2);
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
    background: var(--color-layer-1);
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