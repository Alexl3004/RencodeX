<!--
  AutoAssignment — section « Attribution automatique » (page desktop, sans défilement de page) :
    · en haut, le mode en segmenté : « Un seul préréglage » (celui de la barre d'outils) ou « Selon des règles »
      (même réglage `assignMode`) ;
    · dessous, les règles en liste + fiche (AutoPresetRules) ; mode « un seul préréglage » : elles restent
      modifiables (on prépare ses règles) et la fiche dit qu'elles ne s'appliquent pas.
  Les fichiers chargés sont passés avec ce qui a été détecté (type, résolution, codecs) et ce qu'ils recevraient :
  calcul pur (#lib/stores/encoding/autoPreview, mêmes règles que l'attribution réelle).
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { Segmented } from "#components/base";
  import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { previewAssignments } from "#lib/stores/encoding/autoPreview";
  import { sourceInfo } from "#lib/stores/encoding/autoPreset";
  import type { AppFile } from "#lib/stores/types";
  import AutoPresetRules, { type AssignRow } from "./AutoPresetRules.svelte";

  const on = $derived(encoder.assignMode === "rules");
  const presets = $derived(encoder.allEncodePresets());
  const globalLabel = $derived(presets.find((p) => p.id === encoder.activePresetId)?.label ?? "Réglages modifiés");

  /** Chaque fichier chargé : valeurs détectées et préréglage qu'il recevrait si les règles s'appliquaient. */
  const rows = $derived.by<AssignRow[]>(() => {
    const keyOf = (f: unknown) => detectProfileKey(f as AppFile);
    const preview = previewAssignments(encoder.files, encoder.autoPresetRules, presets, keyOf, true, encoder.autoFallbackPresetId);
    return encoder.files.map((f, i) => ({
      path: f.path,
      filename: f.filename,
      info: sourceInfo(f.streams, keyOf(f)),
      outcome: preview[i].outcome,
      editable: encoder.canSetFilePreset(f),
    }));
  });
  const ruled = $derived(rows.filter((r) => r.outcome.kind === "rule").length);

  const MODES = [
    { id: "none", label: "Un seul préréglage" },
    { id: "rules", label: "Selon des règles" },
  ] as const;
</script>

<!-- Maquette L4-03 : titre, puis le segmenté du mode à gauche et l'explication à côté ; pas de filet. -->
<div class="aa">
  <header class="aa-head">
    <h2>Préréglage des nouveaux fichiers</h2>
    <div class="aa-line">
      <Segmented options={MODES} value={on ? "rules" : "none"} onchange={(id) => encoder.setAssignMode(id)} label="Mode d'attribution" />
      <p>
        {#if on}
          Chaque fichier chargé est pris par une règle ou choisi à la main{rows.length > 0 ? ` · ${ruled} / ${rows.length} fichiers chargés pris par une règle` : ""}.
        {:else}
          Tous les nouveaux fichiers prennent <strong>{globalLabel}</strong> (barre d'outils) ; les règles ci-dessous sont prêtes mais ne s'appliquent pas.
        {/if}
        <span title="Clic droit sur le fichier › Rendre aux règles">Un préréglage choisi à la main n'est jamais remplacé.</span>
      </p>
    </div>
  </header>

  <AutoPresetRules active={on} {rows} />
</div>

<style>
  .aa { height: 100%; min-height: 0; display: flex; flex-direction: column; }
  .aa-head { flex: none; display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-6) var(--sp-7) var(--sp-3); }
  .aa-head h2 { margin: 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .aa-line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-5); }
  .aa-line p { flex: 1 1 20rem; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .aa-line strong { font-weight: 600; color: var(--color-text); }
</style>
