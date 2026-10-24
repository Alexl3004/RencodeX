<!--
  ResultReport — rapport de fin d'un fichier, affiché dans l'onglet Infos de l'inspecteur (vue FICHIER).
  Le lot, lui, reste dans BatchSummaryModal. Ce composant ne calcule rien : il rend le modèle
  `buildResultReport` (composé des helpers existants : resultSummary, verify, qualityMetric…).

  États : terminé (OK / avertissements / échecs / sans vérification) · échec d'encodage · erreur d'analyse.
  Actions : ouvrir la destination, copier le chemin, réessayer (échec), « Ré-encoder / source… »
  (ouvre VerifyReportModal, qui garde le ré-encodage ciblé et l'action différée sur la source).
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Check, Copy, FolderOpen, RotateCcw, SlidersHorizontal } from "@lucide/svelte";
  import { Badge, Button, SettingGroup, SettingRow } from "#components/base";
  import VerifyBadge from "#components/verify/VerifyBadge.svelte";
  import QualityBadge from "#components/verify/QualityBadge.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { verifyReportUi } from "#lib/stores/encoding/verifyReportUi.svelte";
  import { filePresetCell, presetCodecBadge } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { codecShortLabel } from "#lib/fileTable/rowSignals";
  import type { AppFile } from "#lib/stores/types";
  import { buildResultReport, reportActions, type ReportContext, type ReportTone } from "#lib/inspector/resultReportModel";

  let { file }: { file: AppFile } = $props();

  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");
  let settings = $derived(encoder.settingsFor(file.preset_id));
  let ctx = $derived<ReportContext>({
    presetText:
      filePresetCell(encoder.filePresetState(file), globalPresetLabel, null).text +
      (file.crf_override !== undefined ? ` · CRF ${file.crf_override}` : ""),
    outputCodec: presetCodecBadge(settings),
    sourceCodec: codecShortLabel(file),
    qualityEnabled: encoder.qualityMetric !== "none",
    encoding: encoder.encoding,
    outputDir: encoder.outputDir,
  });
  let view = $derived(buildResultReport(file, ctx));
  let actions = $derived(reportActions(file, ctx));
  let result = $derived(file.result);

  // Critères OK : repliés tant qu'il y a des anomalies (comme dans la modale), dépliés sinon.
  let okShownFor = $state<string | null>(null);
  let hasAnomalies = $derived(!!view.criteria && (view.criteria.tally.warning > 0 || view.criteria.tally.failed > 0));
  let okOpen = $derived(!hasAnomalies || okShownFor === file.path);

  let copied = $state<"path" | "log" | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  async function copy(what: "path" | "log", text: string | null) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copied = what;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = null), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement (comme ailleurs dans l'app)
    }
  }

  async function reveal() {
    const p = actions.openDestination.path;
    if (!p) return;
    try { await invoke("reveal_in_explorer", { path: p }); }
    catch (e) { console.error("reveal_in_explorer", e); }
  }

  const BADGE_TONE: Record<string, "success" | "warn" | "danger" | "muted"> = {
    success: "success", warn: "warn", danger: "danger", muted: "muted",
  };
  const toneClass = (t: ReportTone | undefined) => (t && t !== "default" ? `v--${t}` : "");
</script>

{#if view.state !== "none"}
  <div class="flex flex-col gap-4 p-3" aria-label="Rapport de fin — {file.filename}">
    <!-- Synthèse -->
    <div class="flex flex-wrap items-center gap-2">
      <Badge pill tone={BADGE_TONE[view.tone]}>{view.title}</Badge>
      {#if result?.verify}<VerifyBadge report={result.verify} compact />{/if}
      {#if result?.quality_metric && result.quality_score !== undefined}
        <QualityBadge metric={result.quality_metric} score={result.quality_score} />
      {/if}
    </div>
    {#if view.headline}<p class="m-0 text-body text-text">{view.headline}</p>{/if}

    <!-- Actions -->
    <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Actions sur le résultat">
      {#if actions.retry.visible}
        <Button size="sm" variant="primary" disabled={!actions.retry.enabled} title={actions.retry.title}
          onclick={() => encoder.retryFailed([file.path])}>
          <RotateCcw class="w-3 h-3" /> Réessayer
        </Button>
      {/if}
      {#if actions.openDestination.visible}
        <Button size="sm" variant="secondary" disabled={!actions.openDestination.path} title={actions.openDestination.title} onclick={reveal}>
          <FolderOpen class="w-3 h-3" /> Ouvrir la destination
        </Button>
      {/if}
      {#if actions.copyPath.visible}
        <Button size="sm" variant="secondary" disabled={!actions.copyPath.path} title={actions.copyPath.title}
          onclick={() => copy("path", actions.copyPath.path)}>
          {#if copied === "path"}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> {actions.copyPath.label}{/if}
        </Button>
      {/if}
      {#if view.failure && view.failure.lines.length > 0}
        <Button size="sm" variant="secondary" title="Copier les dernières lignes ffmpeg" onclick={() => copy("log", view.failure?.copyText ?? null)}>
          {#if copied === "log"}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier le journal{/if}
        </Button>
      {/if}
      {#if actions.advanced.visible}
        <Button size="sm" variant="ghost" title="Ouvrir la fenêtre de vérification : ré-encoder avec un autre CRF, déplacer ou mettre la source à la corbeille"
          onclick={() => verifyReportUi.open(file.path)}>
          <SlidersHorizontal class="w-3 h-3" /> Ré-encoder / source…
        </Button>
      {/if}
    </div>

    <!-- Échec : cause, piste de résolution, dernières lignes ffmpeg -->
    {#if view.failure}
      <SettingGroup title="Cause" padded>
        <p class="m-0 text-body text-text break-words select-text" title={view.failure.detail}>{view.failure.short}</p>
        {#if view.failure.hint}<p class="m-0 mt-1 text-meta text-accent">→ {view.failure.hint}</p>{/if}
        {#if view.failure.lines.length > 0}
          <pre class="log" aria-label="Dernières lignes ffmpeg">{view.failure.lines.join("\n")}</pre>
        {:else}
          <p class="m-0 mt-2 text-meta text-subtext">Aucun message ffmpeg n'a été capturé — voir les logs pour le détail.</p>
        {/if}
      </SettingGroup>
    {/if}

    <!-- Sections : encodage, taille et débit, qualité, source, sortie -->
    {#each view.sections as s (s.id)}
      <SettingGroup title={s.title}>
        {#each s.rows as r (r.key)}
          <SettingRow title={r.label}>
            <span class={["v", r.mono && "v--mono", toneClass(r.tone)]} title={r.hint}>{r.value}</span>
          </SettingRow>
        {/each}
      </SettingGroup>
    {/each}

    <!-- Critères de vérification, par thème -->
    {#if view.criteria}
      {@const c = view.criteria}
      <SettingGroup title="Critères de vérification" description="✓ {c.tally.ok} · ! {c.tally.warning} · ✕ {c.tally.failed}">
        {#each c.groups as g (g.id)}
          {#if g.anomalies.length > 0 || okOpen}
            <div class="cg">{g.label}</div>
            {#each g.anomalies as a (a.id)}
              <SettingRow
                title={a.label}
                description={a.expected || a.actual ? `${a.message} — attendu : ${a.expected || "—"} · constaté : ${a.actual || "—"}` : a.message}
                descriptionTone="warn"
              >
                <Badge tone={a.status === "failed" ? "danger" : "warn"}>{a.icon} {a.statusLabel}</Badge>
              </SettingRow>
            {/each}
            {#if okOpen}
              {#each g.oks as o (o.id)}
                <SettingRow title={o.label} description={o.message}>
                  <Badge tone="success">{o.icon} {o.statusLabel}</Badge>
                </SettingRow>
              {/each}
            {/if}
          {/if}
        {/each}
      </SettingGroup>
      {#if hasAnomalies}
        <Button size="sm" variant="secondary" class="self-center" onclick={() => (okShownFor = okOpen ? null : file.path)}>
          {okOpen ? "Masquer les critères OK" : `Afficher les ${c.tally.ok} critères OK`}
        </Button>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .v { min-width: 0; overflow-wrap: anywhere; text-align: right; font-size: var(--fs-sm); color: var(--color-text); user-select: text; }
  .v--mono { font-family: var(--font-mono), monospace; }
  .v--warn { color: var(--color-warning); }
  .v--danger { color: var(--color-danger); }
  .v--muted { color: var(--color-subtext); }
  .v--success { color: var(--color-success); }
  .cg {
    padding: var(--sp-3) var(--sp-5); font-size: var(--fs-2xs); font-weight: 700; letter-spacing: 0.06em;
    text-transform: uppercase; color: var(--color-subtext2); background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
  }
  .log {
    margin: var(--sp-3) 0 0; padding: var(--sp-3) var(--sp-4); max-height: 160px; overflow: auto;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); line-height: 1.4;
    white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; cursor: text;
    color: var(--color-subtext); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  }
</style>
