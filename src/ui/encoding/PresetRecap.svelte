<!--
  PresetRecap — onglet « Récap » de la fiche d'un preset (Préréglages › Bibliothèque) : TOUT le preset sur une page, rangé
  par thème (Vidéo, Qualité, Audio, Pistes et langues, Conteneur, Nommage), pour ne pas chercher onglet par onglet.
  « Modifier › » ouvre l'onglet d'édition du thème. « Comparer avec… » passe en tableau à deux colonnes nommées (ce preset,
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

  let { preset, presets, onsection, onswap }: {
    /** Preset affiché (enregistré, ou brouillon en cours d'édition). */
    preset: EncodePreset;
    /** Presets proposés dans « Comparer avec… ». */
    presets: EncodePreset[];
    /** « Modifier › » d'un thème. */
    onsection: (id: RecapSection) => void;
    /** Inverser : affiche le preset comparé (absent en édition). */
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
  const rows = $derived(comparePresets(preset, other ?? preset));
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
    <span class={["rc-outcome", !outcome && "rc-outcome--none"]} title={outcome ? outcomeTitle(outcome) : undefined}>{outcome ? outcomeLine(outcome) : NO_OUTCOME}</span>
    <span class="rc-line font-mono" title={line}>{line}</span>
    <span class="rc-gap"></span>
    <Select
      size="sm"
      class="rc-select"
      aria-label="Comparer avec un autre préréglage"
      value={other?.id ?? null}
      onchange={(v) => (cmpId = v)}
      options={[{ value: null, label: "Comparer avec…" }, ...presets.filter((p) => p.id !== preset.id).map((p) => ({ value: p.id, label: p.label }))]}
    />
    {#if other}
      {#if onswap}
        <Button variant="ghost" size="sm" class="rc-tool" aria-label="Inverser les deux préréglages" title="Inverser" onclick={swap}><ArrowLeftRight class="ico" /></Button>
      {/if}
      <span class="rc-count" role="status">{diffCount === 0 ? "Aucune différence" : `${diffCount} différence${diffCount > 1 ? "s" : ""}`}</span>
    {/if}
  </div>

  <!-- Tableau unique : Réglage | ce préréglage, et une colonne de plus quand on compare (même mise en page). -->
  <div class="cm" class:cm--two={!other} role="table" aria-label={other ? `Comparaison de ${preset.label} et ${other.label}` : `Récap de ${preset.label}`}>
    <div class="cm-row cm-head" role="row">
      <span role="columnheader" class="cm-k">Réglage</span>
      <span role="columnheader" class="cm-a">{preset.label}{#if other} <span class="cm-tag">ce préréglage</span>{/if}</span>
      {#if other}<span role="columnheader" class="cm-b">{other.label}</span>{/if}
    </div>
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
      {#each FLAT as g (g.title)}{@render group(g)}{/each}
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
  .rc { min-height: 0; display: flex; flex-direction: column; gap: var(--sp-6); container: preset-recap / inline-size; }
  .rc-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); }
  /* Résultat (texte courant, mis en avant) puis résumé technique (mono, un cran en retrait). */
  .rc-outcome { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body-lg); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .rc-outcome--none { font-size: var(--fs-sm); color: var(--color-subtext); }
  .rc-line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-subtext); }
  .rc-gap { flex: 1 1 0; }
  .rc-top :global(.rc-select) { width: 220px; }
  .rc-top :global(.btn.rc-tool) { padding: var(--sp-2); min-width: 0; }
  .rc-count { font-size: var(--fs-xs); color: var(--color-subtext); }

  .rc-v--none { color: var(--color-subtext2); }

  /* Tableau : Réglage | ce préréglage (| l'autre, en comparaison). */
  .cm { display: flex; flex-direction: column; min-width: 0; }
  .cm-row {
    display: grid; grid-template-columns: minmax(120px, 1fr) minmax(0, 2fr) minmax(0, 2fr); gap: var(--sp-5); align-items: baseline;
    padding: var(--sp-3) var(--sp-4); border-bottom: 1px solid var(--row-line); font-size: var(--fs-sm);
  }
  .cm--two .cm-row { grid-template-columns: minmax(120px, 1fr) minmax(0, 4fr); }
  .cm-head {
    position: sticky; top: 0; z-index: 1; align-items: center; padding-top: var(--sp-4); padding-bottom: var(--sp-4);
    background: var(--color-layer-0); border-bottom: 1px solid var(--color-border);
  }
  .cm-head .cm-a, .cm-head .cm-b { font-weight: 600; color: var(--color-text); }
  .cm-head .cm-k { font-size: var(--fs-xs); }
  .cm-tag { margin-left: var(--sp-2); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext2); }
  .cm-k { color: var(--color-subtext); }
  .cm-a, .cm-b { min-width: 0; color: var(--color-text); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  /* Ligne qui diffère : teinte et liseré de la sélection, valeur de l'autre préréglage en accent. */
  .cm-row--diff { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .cm-row--diff .cm-b { color: var(--color-accent); font-weight: 600; }
  .cm-same { color: var(--color-subtext2); }
  .cm-gh {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3);
    padding: var(--sp-5) var(--sp-4) var(--sp-2); border-bottom: 1px solid var(--color-border);
  }
  .cm-gt { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .cm-gh :global(.btn.rc-edit), .cm-same-row :global(.btn.rc-edit) { gap: var(--sp-1); padding: 0 var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .cm-gh :global(.btn.rc-edit:hover), .cm-same-row :global(.btn.rc-edit:hover) { color: var(--color-text); }
  .cm-same-row {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    padding: var(--sp-4); border-bottom: 1px solid var(--row-line); font-size: var(--fs-sm); color: var(--color-subtext);
  }
  .rc-foot { margin: 0; padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }

</style>
