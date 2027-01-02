<!-- ShortcutsTab.svelte — Paramètres › Raccourcis : état en tête, catégories à gauche, liste à droite. Lit et écrit
     directement le store. Le filtre cherche dans toutes les catégories. -->
<script lang="ts">
  import { Keyboard } from "@lucide/svelte";
  import {
    shortcutsStore,
    bindingLabel,
    bindingText,
    type ShortcutId,
    type Binding,
  } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { Button, EmptyState, SearchField } from "#components/base";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceFoot from "./service/ServiceFoot.svelte";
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

  const ALL = "Tous", CUSTOM = "Personnalisés";
  let category = $state(ALL);
  const overrides = $derived(shortcutsStore.exportOverrides() as Record<string, unknown>);
  const isCustom = (id: ShortcutId) => id in overrides;
  const all = $derived(shortcutsStore.shortcuts);
  const categories = $derived([...new Set(all.map((s) => s.group))].map((label) => ({ label, count: all.filter((s) => s.group === label).length })));
  const rows = $derived(all.filter((s) => (terms.length > 0 || category === ALL || editingId === s.id || (category === CUSTOM ? isCustom(s.id) : s.group === category)) && matches(s)));

  // ── État en tête ──────────────────────────────────────────────────────────
  const custom = $derived(Object.keys(overrides).length);
  // Une même touche dans deux catégories peut être voulue (contextes différents) : seuls les doublons d'une même
  // catégorie comptent comme conflits.
  const conflicts = $derived(all.filter((s) => all.some((o) => o.id !== s.id && o.group === s.group && shortcutsStore.conflict(s.binding, s.id)?.id === o.id)).length);
  const detail = $derived(
    `${custom ? `${custom} personnalisé${custom > 1 ? "s" : ""}` : "Tous par défaut"}, ${conflicts ? `${conflicts} touches en double dans une même catégorie` : "aucune touche en double"}`);

  const conflictWith = $derived(
    pendingBind && editingId ? (shortcutsStore.conflict(pendingBind, editingId) ?? null) : null,
  );

  /** « Tout réinitialiser » : deux clics, le second exécute. */
  let confirmAll = $state(false);
  function resetAll() {
    if (!confirmAll) {
      confirmAll = true;
      setTimeout(() => (confirmAll = false), 4000);
      return;
    }
    confirmAll = false;
    shortcutsStore.reset();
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

<ServicePage label="Raccourcis">
  {#snippet header()}
    <ServiceHeader title="{all.length} raccourcis clavier" {detail} instant color="var(--color-{conflicts ? 'warning' : 'success'})">
      {#snippet mark()}<Keyboard class="ico" />{/snippet}
      {#snippet actions()}<Button variant={confirmAll ? "danger" : "secondary"} class="sc-all" disabled={!custom} onclick={resetAll}>{confirmAll ? "Confirmer ?" : "Tout réinitialiser…"}</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  <ServiceGrid cols="nav">
    <ServicePanel title="Catégories">
      <div class="cats">
        {#each [{ label: ALL, count: all.length }, { label: CUSTOM, count: custom }, ...categories] as c (c.label)}
          {@const on = terms.length ? c.label === ALL : category === c.label}
          <Button variant="ghost" class={on ? "sc-cat sc-cat--on" : "sc-cat"} aria-pressed={on} onclick={() => { category = c.label; filter = ""; }}>
            <span class="cat" title={c.label}>{c.label}</span><span class="count">{c.count}</span>
          </Button>
        {/each}
      </div>
    </ServicePanel>

    <ServicePanel title={terms.length ? "Résultats" : category}>
      <div class="bar">
        <SearchField class="sc-search" hotkey bind:value={filter} placeholder="Filtrer par action ou par touche" label="Filtrer les raccourcis" />
        <span class="count" aria-live="polite">{rows.length < all.length ? `${rows.length} / ${all.length}` : all.length} raccourcis</span>
      </div>
      <div class="list" role="list" aria-label="Raccourcis">
        {#each rows as s (s.id)}
          {@const editing = editingId === s.id}
          <div class={["row", editing && "row--on"]} role="listitem">
            <span class="name">{s.description}<small>{s.group}</small></span>
            {#if isCustom(s.id) && !editing}<small class="tag">Personnalisé</small>{/if}
            <span class="keys">
              {#if editing}
                <KeyCapture bind:value={pendingBind} />
                {#if conflictWith}<span class="conflict">Déjà utilisé : {conflictWith.description}</span>{/if}
              {:else}
                {#each bindingLabel(s.binding) as key, i}{#if i > 0}<span class="plus">+</span>{/if}<kbd class="key">{key}</kbd>{/each}
              {/if}
            </span>
            <span class="acts">
              {#if editing}
                <Button variant="secondary" onclick={confirmEdit} disabled={!pendingBind || !!conflictWith}>Valider</Button>
                <Button variant="ghost" onclick={cancelEdit}>Annuler</Button>
              {:else}
                <Button variant="secondary" onclick={() => startEdit(s.id)} aria-label="Modifier « {s.description} »">Modifier</Button>
                {#if isCustom(s.id)}<Button variant="ghost" onclick={() => shortcutsStore.reset(s.id)} aria-label="Rétablir « {s.description} »">Rétablir</Button>{/if}
              {/if}
            </span>
          </div>
        {:else}
          <EmptyState variant="zone" title={terms.length ? `Aucun raccourci pour « ${filter.trim()} »` : "Aucun raccourci personnalisé"}
            description={terms.length ? "Essayez un autre mot ou une touche." : "Ceux que vous modifiez apparaîtront ici."} />
        {/each}
      </div>
      <ServiceFoot note="Échap annule la saisie. Une touche déjà prise est refusée, avec le nom de l'autre action." />
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

<style>
  .cats { display: flex; flex-direction: column; gap: var(--sp-1); margin: 0 calc(-1 * var(--sp-4)); }
  .cats :global(.btn.sc-cat) { justify-content: space-between; padding: 0 var(--sp-4); font-weight: 400; }
  .cats :global(.btn.sc-cat--on) { background-color: var(--row-selected); font-weight: 600; }
  .cat { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { flex: none; font-size: var(--fs-xs); font-weight: 400; font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--color-subtext); }
  .bar { display: flex; align-items: center; gap: var(--sp-5); margin-bottom: var(--sp-4); }
  .bar :global(.sc-search) { flex: 1 1 0; min-width: 0; }
  .list { flex: 1 1 calc(var(--ctl-h-lg) * 8); min-height: calc(var(--ctl-h-lg) * 8); height: 0; overflow-y: auto; }
  .row { display: flex; align-items: center; gap: var(--sp-5); min-height: calc(var(--ctl-h-lg) + var(--sp-4)); padding: var(--sp-1) var(--sp-4); border-bottom: 1px solid var(--color-border); font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .row:hover { background: var(--row-hover); }
  .row--on { background: var(--row-selected); }
  .name { flex: 1 1 0; min-width: 0; }
  small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tag { flex: none; }
  .keys { flex: none; width: calc(var(--ctl-h-lg) * 4); }
  .row--on .keys { width: auto; }
  /* Largeur fixe : « Rétablir » et la saisie ne décalent pas les touches. */
  .acts { flex: none; display: flex; gap: var(--sp-3); width: calc(var(--ctl-h-lg) * 4.5); }
  :global(.btn.sc-all) { min-width: calc(var(--ctl-h-lg) * 4); }
  .plus { margin: 0 var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .key {
    display: inline-flex; align-items: center; justify-content: center; min-width: var(--ctl-h-sm); padding: 1px var(--sp-3); font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs); font-weight: 500; white-space: nowrap; color: var(--color-text); background: var(--color-layer-1);
    border: 1px solid var(--color-border2); border-bottom-width: 2px; border-radius: var(--r-ctl);
  }
  .conflict { margin-left: var(--sp-4); font-size: var(--fs-xs); color: var(--color-warning); }
  /* Une colonne : les catégories se suivent sur la ligne. */
  @container win (max-width: 660px) { .cats { flex-flow: row wrap; } }
  @container win (max-width: 760px) { .tag { display: none; } }
</style>
