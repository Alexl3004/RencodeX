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
  import { Segmented, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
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

  // Direction B : chiffres clés en tête de page.
  const stats = $derived.by((): StatItem[] => {
    const rules = encoder.autoPresetRules;
    const activeRules = rules.filter((r) => r.enabled).length;
    const fallback = presets.find((p) => p.id === encoder.autoFallbackPresetId)?.label ?? globalLabel;
    return [
      { label: "Mode", value: on ? "Selon des règles" : "Un seul préréglage", detail: on ? "Règles appliquées à l'ajout" : globalLabel, tone: on ? "ok" : "off" },
      { label: "Règles actives", value: `${activeRules} / ${rules.length}`, detail: "Par ordre de priorité", tone: activeRules ? "ok" : "off" },
      { label: "Fichiers pris par une règle", value: rows.length ? `${ruled} / ${rows.length}` : "—", detail: rows.length ? "Fichiers chargés" : "Aucun fichier chargé", tone: !rows.length ? "off" : ruled ? "ok" : "warn" },
      { label: "Sinon", value: fallback, detail: "Fichier qu'aucune règle ne prend", tone: "ok" },
    ];
  });

  const MODES = [
    { id: "none", label: "Un seul préréglage" },
    { id: "rules", label: "Selon des règles" },
  ] as const;
</script>

<!-- Maquette L4-03 : titre, puis le segmenté du mode à gauche et l'explication à côté ; pas de filet. -->
<div class="aa">
  <header class="aa-page">
    <h1>Attribution automatique</h1>
    <p>Le préréglage que reçoit chaque fichier ajouté, selon des règles sur son type, sa résolution et ses codecs.</p>
  </header>
  <SettingStats items={stats} label="Attribution automatique" />
  <!-- Direction B : le mode dans une carte pleine largeur, puis les règles et leur fiche en deux cartes. -->
  <section class="aa-head" aria-label="Mode d'attribution">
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
  </section>

  <AutoPresetRules active={on} {rows} />
</div>

<style>
  .aa {
    height: 100%; min-height: 0; overflow-y: auto; box-sizing: border-box;
    display: flex; flex-direction: column; gap: var(--sp-7); padding: var(--win-pad-page, 28px 32px 40px);
  }
  .aa-page h1 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .aa-page p { margin: var(--sp-2) 0 0; max-width: 780px; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .aa-head {
    flex: none; display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .aa-head h2 { margin: 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .aa-line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-5); }
  .aa-line p { flex: 1 1 20rem; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .aa-line strong { font-weight: 600; color: var(--color-text); }
</style>
