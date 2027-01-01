<!--
  AutoAssignment — Encodage › Attribution automatique. En-tête : le mode (« Un seul préréglage », celui de la barre
  d'outils, ou « Selon des règles », réglage `assignMode`). Dessous, les règles et la règle choisie (AutoPresetRules) ; en
  mode « un seul préréglage », elles restent modifiables et la fiche dit qu'elles ne s'appliquent pas.
  Les fichiers chargés sont passés avec ce qui a été détecté (type, résolution, codecs) et ce qu'ils recevraient :
  calcul pur (#lib/stores/encoding/autoPreview, mêmes règles que l'attribution réelle).
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { encodingExample } from "#lib/encoding/encodingExample.svelte";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import { Shuffle } from "@lucide/svelte";
  import { Segmented } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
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
  const title = $derived.by(() => {
    if (!on) return `Tous les fichiers reçoivent « ${globalLabel} »`;
    const n = encoder.autoPresetRules.filter((r) => r.enabled).length;
    return n === 0 ? "Aucune règle active" : n === 1 ? "Une règle choisit le préréglage" : `${n} règles choisissent le préréglage`;
  });
  const detail = $derived.by(() => {
    const o = encodingExample.outcome;
    if (!o) return "Un choix fait à la main n'est jamais remplacé";
    if (exampleFile.file?.encode_settings) return "Fichier choisi : il a ses propres réglages";
    const why = o.kind === "manual" ? "choisi à la main, " : !on ? "" : o.kind === "rule" ? `la règle ${o.ruleIndex + 1} donne ` : "aucune règle, ";
    return `Fichier choisi : ${why}« ${encodingExample.presetLabel()} »`;
  });

  const MODES = [
    { id: "none", label: "Un seul préréglage" },
    { id: "rules", label: "Selon des règles" },
  ] as const;
</script>

<ServicePage label="Attribution automatique" example>
  {#snippet header()}
    <ServiceHeader {title} {detail} color="var(--color-success)">
      {#snippet mark()}<Shuffle class="ico" />{/snippet}
      {#snippet actions()}<Segmented options={MODES} value={on ? "rules" : "none"} onchange={(id) => encoder.setAssignMode(id)} label="Mode d'attribution" />{/snippet}
    </ServiceHeader>
  {/snippet}
  <AutoPresetRules active={on} {rows} />
</ServicePage>
