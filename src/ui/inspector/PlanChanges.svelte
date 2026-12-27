<!--
  PlanChanges — « Ce qui va changer » : première section du Résumé d'un fichier prêt ou en file (cycle de vie : Plan).
  Avant l'encodage, ce que le fichier va devenir en deux lignes : vidéo (codec source → codec de sortie ; le préréglage est dans Réglages, juste dessous) et
  taille (source → sortie estimée, gain). En file d'un lot en cours : heure de départ prévue. Les pistes conservées, le
  nom et le dossier de sortie suivent dans les sections du Résumé. Lecture seule ; mêmes calculs que la file
  (fileEstimates, frise du lot) et le rapport de fin (codecShortLabel, presetCodecBadge).
  Pendant l'encodage : bloc « Encodage en cours » (EncodingProgress) ; une fois terminé : rapport (ResultReport compact).
-->
<script lang="ts">
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { presetCodecBadge } from "#lib/stores/encoding/filePreset";
  import { crfEffect } from "#lib/stores/encoding/crfScale";
  import { codecShortLabel } from "#lib/fileTable/rowSignals";
  import { LOW_GAIN_LABEL, estimateSizeLabel, formatGain } from "#lib/fileTable/outputEstimate";
  import { formatSize } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";

  let { file }: { file: AppFile } = $props();

  const settings = $derived(encoder.fileSettings(file));
  const target = $derived(presetCodecBadge(settings));
  const estimate = $derived(fileEstimates.forFile(file));
  const eta = $derived(batchRun.eta.get(file.path));
</script>

<ConfigSection title="Ce qui va changer" flush>
  <ConfigRow label="Vidéo">
    {#if target}
      <!-- Maquette L2-01 : « H.264 → H.265 Main 10 » (NVENC HEVC sort toujours en Main 10, 10 bits). -->
      <span class="pc-from">{codecShortLabel(file)}</span><span class="pc-arrow" aria-hidden="true">→</span>{target}{target === "H.265" ? " Main 10" : ""}
    {:else}
      {codecShortLabel(file)} conservée<span class="pc-dim">, sans réencodage</span>
    {/if}
  </ConfigRow>
  <ConfigRow label="Taille" title={estimate?.kind === "encode" ? `Estimation : ${estimate.basis}` : undefined}>
    {#if estimate?.kind === "copy"}
      {formatSize(estimate.sourceMb)}<span class="pc-sep" aria-hidden="true">·</span><span class="pc-dim">quasi inchangée (copie des flux)</span>
    {:else if estimate?.kind === "lowGain"}
      {formatSize(estimate.sourceMb)}<span class="pc-sep" aria-hidden="true">·</span><span class="pc-dim">{LOW_GAIN_LABEL} (vidéo déjà compacte)</span>
    {:else if estimate}
      <span class="pc-from">{formatSize(estimate.sourceMb)}</span><span class="pc-arrow" aria-hidden="true">→</span>{estimate.kind === "encode" ? `≈ ${formatSize(estimate.expectedMb, 0)}` : estimateSizeLabel(estimate)}
      {#if estimate.kind === "encode"}<span class="pc-gain" class:pc-gain--up={estimate.gainPct > 0}>{formatGain(estimate.gainPct)}</span>{/if}
    {:else}
      <span class="pc-from">{file.size_mb > 0 ? formatSize(file.size_mb) : "—"}</span>
      {#if file.status === "ready"}<span class="pc-sep" aria-hidden="true">·</span><span class="pc-dim">sortie estimée après un premier encodage comparable</span>{/if}
    {/if}
  </ConfigRow>
  {#if target}
    <ConfigRow label="Qualité">{crfEffect(settings.crf, settings.videoCodec)}<span class="pc-sep" aria-hidden="true">·</span><span class="pc-dim">CQ {settings.crf}</span></ConfigRow>
  {/if}
  {#if estimate?.kind === "copy" && file.status === "ready"}
    <!-- Copie des flux : dire pourquoi la taille ne bouge pas et comment la réduire (sinon « Lancer » semble ne rien faire). -->
    <p class="pc-note">Copie sans réencodage : aucune réduction. Choisissez un préréglage d'encodage pour gagner de la place.</p>
  {/if}
  {#if eta !== undefined && encoder.encoding && !encoder.paused}
    <ConfigRow label="Départ prévu" value="vers {clock(eta)}" />
  {/if}
</ConfigSection>

<style>
  /* Maquette L2-01 : source et sortie dans la même couleur, flèche discrète, gain en vert à 8 px. */
  .pc-from { color: var(--color-text); }
  .pc-arrow { margin: 0 var(--sp-2); color: var(--color-text); }
  .pc-dim { color: var(--color-subtext); }
  .pc-sep { margin: 0 var(--sp-2); color: var(--color-subtext2); }
  .pc-gain { margin-left: var(--sp-4); font-weight: 600; color: var(--color-success); font-variant-numeric: tabular-nums; }
  .pc-gain--up { color: var(--color-warning); }
  /* Même retrait que les lignes (ConfigRow : sp-6) : la section est « flush ». */
  .pc-note { margin: var(--sp-2) 0 0; padding: 0 var(--sp-6); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
