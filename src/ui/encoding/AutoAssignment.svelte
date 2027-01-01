<!--
  AutoAssignment — Encodage › Attribution automatique. En-tête : le mode (« Un seul préréglage », celui de la barre
  d'outils, ou « Selon des règles », réglage `assignMode`). Dessous, les règles et la règle choisie (AutoPresetRules) ; en
  mode « un seul préréglage », elles restent modifiables et la fiche dit qu'elles ne s'appliquent pas.
  Les fichiers chargés sont passés avec ce qui a été détecté (type, résolution, codecs) et ce qu'ils recevraient :
  calcul pur (#lib/stores/encoding/autoPreview, mêmes règles que l'attribution réelle).
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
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
  const detail = $derived.by(() => {
    const active = encoder.autoPresetRules.filter((r) => r.enabled).length;
    const rules = `${active} ${active > 1 ? "règles actives" : "règle active"}`;
    const hand = "Un choix fait à la main n'est jamais remplacé.";
    if (!on) return `${active ? `${rules}, prêtes mais pas appliquées` : "Aucune règle active"}. ${hand}`;
    const fallback = presets.find((p) => p.id === encoder.autoFallbackPresetId)?.label ?? globalLabel;
    const ruled = rows.filter((r) => r.outcome.kind === "rule").length;
    return `${rules}${rows.length ? `, ${ruled} fichier${ruled > 1 ? "s" : ""} sur ${rows.length}` : ""}. Sans règle : ${fallback}. ${hand}`;
  });

  const MODES = [
    { id: "none", label: "Un seul préréglage" },
    { id: "rules", label: "Selon des règles" },
  ] as const;
</script>

<ServicePage label="Attribution automatique">
  {#snippet header()}
    <ServiceHeader title={on ? "Le préréglage est choisi selon des règles" : `Tous les nouveaux fichiers prennent ${globalLabel}`} {detail} color="var(--color-success)">
      {#snippet mark()}<Shuffle class="ico" />{/snippet}
      {#snippet actions()}<Segmented options={MODES} value={on ? "rules" : "none"} onchange={(id) => encoder.setAssignMode(id)} label="Mode d'attribution" />{/snippet}
    </ServiceHeader>
  {/snippet}
  <AutoPresetRules active={on} {rows} />
</ServicePage>
