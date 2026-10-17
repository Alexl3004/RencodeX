<!--
  Résumé compact du résultat d'un fichier terminé, affiché sous sa ligne à la place du panneau de
  pistes en lecture seule :
    · « done »  → une ligne de chiffres (taille, qualité, encodage, débit, source), la sortie et le
                  préréglage, puis les seuls contrôles à regarder ; « Rapport complet » ouvre la
                  modale de vérification (tous les contrôles).
    · « error » → cause + piste de résolution, contexte, dernières lignes ffmpeg (`error_msg`) ;
                  « Détail » ouvre la modale d'erreur (sortie complète).
-->
<script lang="ts">
  import type { AppFile } from "$lib/stores/types";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { verifyReportUi } from "$lib/stores/encoding/verifyReportUi.svelte";
  import { formatQualityScoreExact } from "$lib/stores/encoding/qualityMetric";
  import { VERIFY_CHECK_LABEL, VERIFY_STATUS_ICON, verifyHeadline } from "$lib/stores/encoding/verify";
  import {
    bitrateSummary, encodeStats, failureHint, failureRaw, failureTail, sizeSummary, sourceSummary,
  } from "$lib/stores/encoding/resultSummary";
  import { summarizeFailure } from "$lib/stores/encoding/errorExplain";
  import { filePresetCell } from "$lib/stores/encoding/filePreset";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { sizeGuardTooltip } from "$lib/stores/encoding/sizeGuard";
  import { formatSize, formatTime } from "$lib/utils";
  import VerifyBadge from "$components/verify/VerifyBadge.svelte";
  import QualityBadge from "$components/verify/QualityBadge.svelte";
  import { CircleX, Copy, Check, RotateCcw, ExternalLink } from "@lucide/svelte";

  /** Ouvre la modale d'erreur du fichier (ancrée près du bouton). */
  let { file, onopenerror }: { file: AppFile; onopenerror?: (x: number, y: number) => void } = $props();

  /** Contrôles non OK listés au plus ; le reste est dans le rapport complet. */
  const MAX_PROBLEMS = 4;
  /** Lignes ffmpeg affichées ; la sortie complète est dans la modale. */
  const LOG_LINES = 6;

  let isError = $derived(file.status === "error");
  let result = $derived(file.result);
  let size = $derived(sizeSummary(file));
  let enc = $derived(encodeStats(file));
  let rate = $derived(bitrateSummary(file));
  let src = $derived(sourceSummary(result));
  let qualityExact = $derived(formatQualityScoreExact(result?.quality_metric, result?.quality_score));
  let report = $derived(result?.verify);
  let problems = $derived(report ? report.checks.filter((c) => c.status !== "ok") : []);

  // Préréglage appliqué au fichier (même résolution que le panneau de pistes).
  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");
  let presetCell = $derived(filePresetCell(encoder.filePresetState(file), globalPresetLabel, null));
  let presetText = $derived(presetCell.text + (file.crf_override !== undefined ? ` · CRF ${file.crf_override}` : ""));

  let raw = $derived(failureRaw(file));
  let lines = $derived(failureTail(raw, LOG_LINES));
  let failure = $derived(summarizeFailure(raw));
  let hint = $derived(failureHint(raw));
  // Même condition que la modale d'erreur : échec d'encodage rejouable (error_msg défini).
  let canRetry = $derived(isError && file.error_msg !== undefined && !encoder.encoding);
  let copied = $state(false);

  async function copyTail() {
    try {
      await navigator.clipboard.writeText(failureTail(raw).join("\n"));
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement
    }
  }

  function openError(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onopenerror?.(r.left, r.bottom + 4);
  }

  // Contexte du fichier en erreur : ce qu'on tentait d'encoder, sur une seule ligne.
  let context = $derived(
    [
      formatSize(file.size_mb),
      file.duration_secs > 0 ? formatTime(file.duration_secs) : "",
      file.container ?? "",
      presetText,
      result && result.encode_secs > 0 ? `échec après ${formatTime(result.encode_secs)}` : "",
    ].filter(Boolean),
  );
</script>

<div class="rs" class:rs--error={isError} aria-label="Résultat — {file.filename}">
  {#if isError}
    <div class="rs-head">
      <span class="rs-title rs-title--error"><CircleX class="w-3.5 h-3.5" /> Échec de l'encodage</span>
      <span class="rs-ctx">{context.join(" · ")}</span>
      <span class="spacer"></span>
      {#if lines.length > 0}
        <button type="button" class="link-btn" onclick={copyTail} title="Copier les dernières lignes">
          {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
        </button>
      {/if}
      {#if onopenerror}
        <button type="button" class="link-btn" onclick={openError} title="Ouvrir le détail de l'erreur">
          <ExternalLink class="w-3 h-3" /> Détail
        </button>
      {/if}
      {#if canRetry}
        <button type="button" class="link-btn" onclick={() => encoder.retryFailed([file.path])} title="Relancer l'encodage de ce fichier">
          <RotateCcw class="w-3 h-3" /> Réessayer
        </button>
      {/if}
    </div>
    {#if file.error_msg === undefined && !raw}
      <p class="rs-note">Erreur d'analyse du fichier — aucune sortie ffmpeg disponible.</p>
    {:else}
      <p class="rs-cause" title={failure.detail}>{failure.short}{#if hint}<span class="rs-hint"> → {hint}</span>{/if}</p>
      {#if lines.length > 0}
        <pre class="rs-log" aria-label="Dernières lignes ffmpeg">{lines.join("\n")}</pre>
      {:else}
        <p class="rs-note">Aucun message ffmpeg n'a été capturé — voir les logs pour le détail.</p>
      {/if}
    {/if}
  {:else}
    <div class="rs-head">
      <span class="rs-title">Résultat</span>
      {#if report}<VerifyBadge {report} compact />{/if}
      {#if qualityExact}<QualityBadge metric={result?.quality_metric} score={result?.quality_score} />{/if}
      {#if report}<span class="rs-headline">{verifyHeadline(report)}</span>{/if}
      <span class="spacer"></span>
      {#if report}
        <button type="button" class="link-btn" onclick={() => verifyReportUi.open(file.path)} title="Ouvrir le rapport de vérification complet">
          <ExternalLink class="w-3 h-3" /> Rapport complet
        </button>
      {/if}
    </div>

    <dl class="rs-stats" aria-label="Chiffres">
      <div>
        <dt>Taille</dt>
        <dd>
          {size.before}{#if size.after} → <strong>{size.after}</strong>
            <span class="muted" class:warn={size.heavier} title={size.saved}>({size.delta}{#if size.heavier}, plus lourd{:else if file.video_copy}, copie vidéo{/if})</span>
          {/if}
        </dd>
      </div>
      {#if result?.size_guard}
        <div><dt class="warn">Garde-fou</dt><dd class="warn" title={sizeGuardTooltip(result.size_guard)}>{result.size_guard.discarded ? "sortie supprimée" : "sortie plus lourde"}</dd></div>
      {/if}
      <div><dt>Encodage</dt><dd>{enc.encodeTime}{#if enc.speed} <span class="muted">({enc.speed})</span>{/if}</dd></div>
      {#if rate.after}
        <div><dt>Débit</dt><dd>{rate.before} → <strong>{rate.after}</strong></dd></div>
      {/if}
      {#if src}
        <div><dt>Source</dt><dd class:bad={src.failed} title={src.target ?? src.message}>{src.label}</dd></div>
      {/if}
    </dl>

    <p class="rs-out">
      <span class="muted">Sortie</span> <span class="mono" title={file.output_name + file.output_ext}>{file.output_name}{file.output_ext}</span>
      <span class="muted">· {presetText}{#if file.container} · {file.container}{/if}</span>
    </p>

    {#if problems.length > 0}
      <ul class="rs-problems" aria-label="Contrôles à vérifier">
        {#each problems.slice(0, MAX_PROBLEMS) as c (c.id)}
          <li class="rs-problem rs-problem--{c.status}" title={c.expected || c.actual ? `attendu : ${c.expected || "—"} · constaté : ${c.actual || "—"}` : undefined}>
            <span class="icon" aria-hidden="true">{VERIFY_STATUS_ICON[c.status]}</span>
            <span class="label">{VERIFY_CHECK_LABEL[c.id] ?? c.id}</span>
            <span class="msg">{c.message}</span>
          </li>
        {/each}
        {#if problems.length > MAX_PROBLEMS}
          <li class="rs-more">+ {problems.length - MAX_PROBLEMS} autre{problems.length - MAX_PROBLEMS > 1 ? "s" : ""} dans le rapport complet</li>
        {/if}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .rs { display: flex; flex-direction: column; gap: 4px; padding: 5px 12px 6px; background: var(--color-panel); border: 1px solid var(--color-border2); border-radius: var(--radius-sm); cursor: default; font-size: var(--fs-xs); }
  .rs--error { border-color: color-mix(in srgb, var(--color-danger) 55%, var(--color-border2)); }
  .rs-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .rs-title { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; font-size: var(--fs-2xs); font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--color-subtext2); }
  .rs-title--error { color: var(--color-danger); }
  .rs-headline, .rs-ctx { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }
  .spacer { flex: 1; }
  .link-btn { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; padding: 0; border: none; background: none; cursor: pointer; font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-accent); }
  .link-btn:hover { text-decoration: underline; }
  .link-btn:focus-visible { outline: 1px solid var(--color-accent); outline-offset: 2px; }

  /* Chiffres : une seule rangée qui passe à la ligne si la fenêtre est étroite. */
  .rs-stats { display: flex; flex-wrap: wrap; gap: 2px 18px; margin: 0; }
  .rs-stats > div { display: flex; gap: 6px; min-width: 0; }
  .rs-stats dt { color: var(--color-subtext2); white-space: nowrap; }
  .rs-stats dd { margin: 0; font-family: var(--font-mono), monospace; color: var(--color-text); min-width: 0; overflow-wrap: anywhere; }
  .muted { color: var(--color-subtext); }
  .warn { color: var(--color-warning); }
  .bad { color: var(--color-danger); }
  .mono { font-family: var(--font-mono), monospace; color: var(--color-text); overflow-wrap: anywhere; }
  .rs-out { margin: 0; min-width: 0; overflow-wrap: anywhere; }

  .rs-problems { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
  .rs-problem { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
  .rs-problem .icon { font-family: var(--font-mono), monospace; font-weight: 700; }
  .rs-problem .label { font-weight: 600; white-space: nowrap; }
  .rs-problem .msg { color: var(--color-subtext); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rs-problem--warning .icon, .rs-problem--warning .label { color: var(--color-warning); }
  .rs-problem--failed .icon, .rs-problem--failed .label { color: var(--color-danger); }
  .rs-more { font-style: italic; color: var(--color-subtext2); }

  .rs-cause { margin: 0; color: var(--color-text); overflow-wrap: anywhere; }
  .rs-hint { color: var(--color-accent); }
  .rs-note { margin: 0; font-style: italic; color: var(--color-subtext2); }
  .rs-log {
    margin: 0; padding: 4px 8px; max-height: 120px; overflow: auto;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); line-height: 1.4;
    white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; cursor: text;
    color: var(--color-subtext); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  }
</style>
