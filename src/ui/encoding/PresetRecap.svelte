<!--
  PresetRecap — onglet « Récap » de la fiche d'un préréglage (Préréglages › Bibliothèque) : TOUT le préréglage sur une page, rangé
  par thème (Vidéo, Qualité, Audio, Pistes et langues, Conteneur, Nommage), pour ne pas chercher onglet par onglet.
  « Modifier › » ouvre l'onglet d'édition du thème. « Comparer avec… » passe en tableau à deux colonnes nommées (ce préréglage,
  l'autre) : les lignes qui diffèrent sont teintées (valeur de droite en accent), les identiques disent « identique », et
  les thèmes entièrement identiques se replient en une ligne (« Afficher » les déplie).
  Lecture seule : les valeurs viennent de `comparePresets` / `libraryLine` (aucune nouvelle logique de preset).
-->
<script lang="ts" module>
  /** Onglet d'édition ouvert par « Modifier › » (identifiants des sections de PresetsTab). */
  export type RecapSection = "general" | "video" | "quality" | "container" | "tracks";
</script>

<script lang="ts">
  import { ArrowLeftRight, ChevronRight } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import type { EncodePreset } from "#lib/stores/types";
  import { comparePresets, type CompareRow } from "#lib/stores/encoding/presetCompare";
  import { libraryLine } from "#lib/stores/encoding/presetsListModel";
  import { NO_OUTCOME, outcomeLine, outcomeTitle, presetOutcome } from "#lib/stores/encoding/presetOutcome";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";

  let { preset, presets, onsection, onswap }: {
    /** Preset affiché (enregistré, ou brouillon en cours d'édition). */
    preset: EncodePreset;
    /** Presets proposés dans « Comparer avec… ». */
    presets: EncodePreset[];
    /** « Modifier › » d'un thème. */
    onsection: (id: RecapSection) => void;
    /** Inverser : affiche le préréglage comparé (absent en édition). */
    onswap?: (id: string) => void;
  } = $props();

  const GROUPS: readonly { title: string; section: RecapSection; rows: readonly string[] }[][] = [
    [
      { title: "Vidéo", section: "video", rows: ["mode", "codec", "dv"] },
      { title: "Qualité", section: "quality", rows: ["crf", "speed", "aq", "multipass"] },
    ],
    [
      { title: "Audio", section: "video", rows: ["audio"] },
      { title: "Pistes et langues", section: "tracks", rows: ["langs"] },
    ],
    [
      { title: "Conteneur", section: "container", rows: ["container", "metadata"] },
      { title: "Nommage", section: "general", rows: ["naming"] },
    ],
  ];

  let cmpId = $state<string | null>(null);
  /** Comparaison : thèmes entièrement identiques dépliés. */
  let showSame = $state(false);

  const other = $derived(cmpId && cmpId !== preset.id ? (presets.find((p) => p.id === cmpId) ?? null) : null);
  const rows = $derived(comparePresets(preset, other ?? preset, encoder.containerDefault));
  const byId = $derived(new Map<string, CompareRow>(rows.map((r) => [r.id, r])));
  const diffCount = $derived(other ? rows.filter((r) => r.diff).length : 0);
  const line = $derived(libraryLine(preset));
  /** Ce que donne ce préréglage sur l'historique de l'utilisateur (même calcul que la bibliothèque). */
  const outcome = $derived(presetOutcome(preset, stats.encodedFiles));

  /** Lignes d'un groupe. */
  function groupRows(ids: readonly string[]): CompareRow[] {
    return ids.map((id) => byId.get(id)).filter((r): r is CompareRow => !!r);
  }
  const FLAT = GROUPS.flat();
  /** Comparaison : thèmes avec au moins une différence, et thèmes entièrement identiques (repliés par défaut). */
  const diffGroups = $derived(FLAT.filter((g) => groupRows(g.rows).some((r) => r.diff)));
  const sameGroups = $derived(FLAT.filter((g) => !groupRows(g.rows).some((r) => r.diff)));
  const sameCount = $derived(sameGroups.reduce((n, g) => n + groupRows(g.rows).length, 0));
  function swap() {
    if (!other || !onswap) return;
    const back = preset.id;
    onswap(other.id);
    cmpId = back;
  }
</script>

<div class="rc">
  <div class="rc-top">
    <!-- Maquette L4-01 : « Comparer avec… » à gauche ; le résultat mesuré et le résumé technique restent à droite. -->
    <span class="rc-cmp-l">Comparer avec…</span>
    <Select
      size="md"
      class="rc-select"
      aria-label="Comparer avec un autre préréglage"
      value={other?.id ?? null}
      onchange={(v) => (cmpId = v)}
      options={[{ value: null, label: "Aucun" }, ...presets.filter((p) => p.id !== preset.id).map((p) => ({ value: p.id, label: p.label }))]}
    />
    {#if other}
      {#if onswap}
        <Button variant="ghost" size="sm" class="rc-tool" aria-label="Inverser les deux préréglages" title="Inverser" onclick={swap}><ArrowLeftRight class="ico" /></Button>
      {/if}
      <span class="rc-count" role="status">{diffCount === 0 ? "Aucune différence" : `${diffCount} différence${diffCount > 1 ? "s" : ""}`}</span>
    {/if}
    <span class="rc-gap"></span>
    <span class={["rc-outcome", !outcome && "rc-outcome--none"]} title={outcome ? outcomeTitle(outcome) : line}>{outcome ? outcomeLine(outcome) : NO_OUTCOME}</span>
  </div>

  <!-- Tableau unique : Réglage | ce préréglage, et une colonne de plus quand on compare (même mise en page). -->
  <div class="cm" class:cm--two={!other} role="table" aria-label={other ? `Comparaison de ${preset.label} et ${other.label}` : `Récap de ${preset.label}`}>
    {#if other}
      <div class="cm-row cm-head" role="row">
        <span role="columnheader" class="cm-k">Réglage</span>
        <span role="columnheader" class="cm-a">{preset.label} <span class="cm-tag">ce préréglage</span></span>
        <span role="columnheader" class="cm-b">{other.label}</span>
      </div>
    {/if}
    {#snippet group(g: (typeof FLAT)[number])}
      <div class="cm-gh" role="row">
        <span role="rowheader" class="cm-gt">{g.title}</span>
        <Button variant="ghost" size="sm" class="rc-edit" onclick={() => onsection(g.section)}>Modifier<ChevronRight class="ico-sm" aria-hidden="true" /></Button>
      </div>
      {#each groupRows(g.rows) as r (r.id)}
        <div class="cm-row" class:cm-row--diff={!!other && r.diff} role="row">
          <span role="cell" class="cm-k">{r.label}</span>
          <span role="cell" class="cm-a" class:rc-v--none={r.a === "—"}>{r.a}</span>
          {#if other}<span role="cell" class="cm-b" class:cm-same={!r.diff}>{r.diff ? r.b : "identique"}</span>{/if}
        </div>
      {/each}
    {/snippet}
    {#if !other}
      <!-- Sans comparaison : les thèmes par paires, en deux colonnes (Vidéo | Qualité, Audio | Pistes…) : le Récap
           tient dans la fiche sans défiler. -->
      <div class="cm-grid">
        {#each GROUPS as pair, pi (pi)}
          {#each pair as g (g.title)}<div class="cm-col" role="rowgroup">{@render group(g)}</div>{/each}
        {/each}
      </div>
    {:else}
      {#each diffGroups as g (g.title)}{@render group(g)}{/each}
      {#if sameGroups.length > 0}
        {#if showSame}
          {#each sameGroups as g (g.title)}{@render group(g)}{/each}
        {/if}
        <div class="cm-same-row">
          <span>{sameGroups.map((g) => g.title).join(" · ")} : {sameCount} réglage{sameCount > 1 ? "s" : ""} identique{sameCount > 1 ? "s" : ""}</span>
          <Button variant="ghost" size="sm" class="rc-edit" aria-expanded={showSame} onclick={() => (showSame = !showSame)}>{showSame ? "Masquer" : "Afficher"}</Button>
        </div>
      {/if}
    {/if}
  </div>

  <p class="rc-foot">
    « Modifier » ouvre l'onglet de la section (Vidéo, Qualité, Audio…). Modifier un préréglage ne change pas celui qui est utilisé pour encoder : pour ça, choisissez « Utiliser ».
  </p>
</div>

<style>
  .rc { min-height: 0; display: flex; flex-direction: column; gap: var(--sp-5); container: preset-recap / inline-size; }
  .rc-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-6); }
  .rc-cmp-l { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .rc-outcome { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .rc-outcome--none { color: var(--color-subtext2); }
  .rc-gap { flex: 1 1 0; }
  .rc-top :global(.rc-select) { width: 220px; }
  .rc-top :global(.btn.rc-tool) { padding: var(--sp-2); min-width: 0; }
  .rc-count { font-size: var(--fs-xs); color: var(--color-subtext); }

  .rc-v--none { color: var(--color-subtext2); }

  /* Maquette L4-01 : tableau dense, sans filet par ligne ; une section = titre 12/600, filet au-dessus. */
  .cm { display: flex; flex-direction: column; min-width: 0; }
  .cm-row {
    display: grid; grid-template-columns: 236px minmax(0, 1fr) minmax(0, 1fr); gap: var(--sp-5); align-items: baseline;
    padding: var(--sp-1) 0; font-size: var(--fs-sm);
  }
  .cm--two .cm-row { grid-template-columns: 236px minmax(0, 1fr); }
  .cm-head { position: sticky; top: 0; z-index: 1; align-items: center; padding: var(--sp-2) 0; background: var(--color-layer-1); }
  .cm-head .cm-k, .cm-head .cm-a, .cm-head .cm-b { font-size: var(--fs-xs); color: var(--color-subtext); font-weight: 400; }
  .cm-tag { margin-left: var(--sp-2); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext2); }
  .cm-k { color: var(--color-subtext); }
  .cm-a, .cm-b { min-width: 0; color: var(--color-text); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .cm-row--diff { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .cm-row--diff .cm-b { color: var(--color-accent); font-weight: 600; }
  .cm-same { color: var(--color-subtext2); }
  .cm-gh {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3);
    margin-top: var(--sp-3); padding: var(--sp-3) 0 var(--sp-1); border-top: 1px solid var(--color-border);
  }
  .cm-head + .cm-gh { margin-top: 0; border-top: 0; padding-top: var(--sp-1); }
  /* Récap sans comparaison : deux colonnes de thèmes ; filet au-dessus de chaque paire sauf la première. */
  .cm-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--sp-7); }
  .cm-col { min-width: 0; display: flex; flex-direction: column; padding: var(--sp-3) 0; border-top: 1px solid var(--color-border); }
  .cm-col:nth-child(-n + 2) { padding-top: 0; border-top: 0; }
  .cm-col > .cm-gh { margin-top: 0; padding-top: 0; border-top: 0; }
  .cm-col .cm-row { grid-template-columns: minmax(7rem, 2fr) minmax(0, 3fr); }
  @container preset-recap (max-width: 720px) {
    .cm-grid { grid-template-columns: minmax(0, 1fr); }
    .cm-col:nth-child(2) { padding-top: var(--sp-3); border-top: 1px solid var(--color-border); }
  }
  .cm-gt { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .cm-gh :global(.btn.rc-edit), .cm-same-row :global(.btn.rc-edit) { gap: var(--sp-1); min-height: 0; padding: 0 var(--sp-2); font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); }
  .cm-gh :global(.btn.rc-edit:hover), .cm-same-row :global(.btn.rc-edit:hover) { color: var(--color-text); }
  .cm-same-row {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    padding: var(--sp-4) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-subtext);
  }
  .rc-foot { margin: 0; padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
