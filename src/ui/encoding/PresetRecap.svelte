<!--
  PresetRecap — onglet « Récap » de la fiche d'un preset (Préréglages › Bibliothèque) : TOUT le preset sur une page, rangé
  par thème (Vidéo, Qualité, Audio, Pistes et langues, Conteneur, Nommage), pour ne pas chercher onglet par onglet.
  « Modifier › » ouvre l'onglet d'édition du thème. « Comparer avec… » met une autre valeur en regard : les lignes qui
  diffèrent portent le repère d'accent, « Seulement les différences » masque le reste.
  Lecture seule : les valeurs viennent de `comparePresets` / `libraryLine` (aucune nouvelle logique de preset).
-->
<script lang="ts" module>
  /** Onglet d'édition ouvert par « Modifier › » (identifiants des sections de PresetsTab). */
  export type RecapSection = "general" | "video" | "quality" | "container" | "tracks";
</script>

<script lang="ts">
  import { ArrowLeftRight, ChevronRight } from "@lucide/svelte";
  import { Button, Select, Switch } from "#components/base";
  import type { EncodePreset } from "#lib/stores/types";
  import { comparePresets, type CompareRow } from "#lib/stores/encoding/presetCompare";
  import { libraryLine } from "#lib/stores/encoding/presetsListModel";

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
  let onlyDiff = $state(false);

  const other = $derived(cmpId && cmpId !== preset.id ? (presets.find((p) => p.id === cmpId) ?? null) : null);
  const rows = $derived(comparePresets(preset, other ?? preset));
  const byId = $derived(new Map<string, CompareRow>(rows.map((r) => [r.id, r])));
  const diffCount = $derived(other ? rows.filter((r) => r.diff).length : 0);
  const line = $derived(libraryLine(preset));

  /** Lignes d'un groupe (les identiques masquées si « Seulement les différences »). */
  function groupRows(ids: readonly string[]): CompareRow[] {
    return ids.map((id) => byId.get(id)).filter((r): r is CompareRow => !!r && (!other || !onlyDiff || r.diff));
  }
  function swap() {
    if (!other || !onswap) return;
    const back = preset.id;
    onswap(other.id);
    cmpId = back;
  }
</script>

<div class="rc">
  <div class="rc-top">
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
      <span class="rc-only">Seulement les différences <Switch checked={onlyDiff} onchange={(v) => (onlyDiff = v)} label="Seulement les différences" /></span>
    {/if}
  </div>

  <div class="rc-cols">
    {#each GROUPS as col, ci (ci)}
      <div class="rc-col">
        {#each col as g (g.title)}
          {@const list = groupRows(g.rows)}
          <section class="rc-grp" aria-label={g.title}>
            <header class="rc-gh">
              <h3 class="rc-gt">{g.title}</h3>
              <Button variant="ghost" size="sm" class="rc-edit" onclick={() => onsection(g.section)}>Modifier<ChevronRight class="ico-sm" aria-hidden="true" /></Button>
            </header>
            {#each list as r (r.id)}
              <div class="rc-row" class:rc-row--diff={!!other && r.diff}>
                <span class="rc-k">{r.label}</span>
                <span class="rc-v" class:rc-v--none={r.a === "—"}>{r.a}</span>
                {#if other}
                  <span class="rc-b" title="{other.label}">{r.b}{#if r.diff}<span class="sr-only"> (différent)</span>{/if}</span>
                {/if}
              </div>
            {:else}
              <p class="rc-empty">Aucune différence.</p>
            {/each}
          </section>
        {/each}
      </div>
    {/each}
  </div>

  <p class="rc-foot">
    {other ? `Colonne de droite : ${other.label}. ` : ""}« Modifier » ouvre l'onglet du thème ; modifier un preset l'active, ses réglages s'appliquent à l'encodage.
  </p>
</div>

<style>
  .rc { min-height: 0; display: flex; flex-direction: column; gap: var(--sp-6); container: preset-recap / inline-size; }
  .rc-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); }
  .rc-line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .rc-gap { flex: 1 1 0; }
  .rc-top :global(.rc-select) { width: 220px; }
  .rc-top :global(.btn.rc-tool) { padding: var(--sp-2); min-width: 0; }
  .rc-count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rc-only { display: inline-flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-sm); color: var(--color-subtext); }

  .rc-cols { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-7); align-items: start; }
  .rc-col { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-7); }
  .rc-grp { min-width: 0; display: flex; flex-direction: column; }
  .rc-gh { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding-bottom: var(--sp-2); border-bottom: 1px solid var(--color-border); }
  .rc-gt { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .rc-gh :global(.btn.rc-edit) { gap: var(--sp-1); padding: 0 var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .rc-gh :global(.btn.rc-edit:hover) { color: var(--color-text); }
  .rc-row {
    display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: var(--sp-2) var(--sp-4); align-items: baseline;
    padding: var(--sp-3) 0 var(--sp-3) var(--sp-3); border-bottom: 1px solid var(--row-line); font-size: var(--fs-sm);
  }
  .rc-row--diff { box-shadow: var(--sh-row-bar-strong); }
  .rc-k { color: var(--color-subtext); }
  .rc-v { min-width: 0; color: var(--color-text); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .rc-v--none { color: var(--color-subtext2); }
  .rc-row--diff .rc-v { font-weight: 600; }
  .rc-b { grid-column: 2; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .rc-empty { margin: 0; padding: var(--sp-3) 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .rc-foot { margin: 0; padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext); }

  @container preset-recap (max-width: 960px) { .rc-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @container preset-recap (max-width: 600px) { .rc-cols { grid-template-columns: minmax(0, 1fr); } }
</style>
