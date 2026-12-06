<!--
  ResultReport — rapport de fin d'un fichier, affiché dans l'onglet Infos de l'inspecteur (vue FICHIER).
  Le lot, lui, reste dans la revue de fin de lot (EndReview). Ce composant ne calcule rien : il rend le modèle
  `buildResultReport` (composé des helpers existants : resultSummary, verify, qualityMetric…).

  États : terminé (OK / avertissements / échecs / sans vérification) · échec d'encodage · erreur d'analyse.
  Actions : ouvrir la destination, copier le chemin, réessayer (échec), « Vérification » (ouvre l'onglet
  Vérification de l'inspecteur : critères détaillés, ré-encodage ciblé, action différée sur la source).
  `compact` (Résumé de l'inspecteur, cycle de vie : Rapport) : synthèse, actions, cause courte d'un échec, sections
  « Taille et débit » et « Qualité » seulement ; « Rapport complet » (à droite du titre de la première section) ouvre l'onglet Infos (rapport entier).
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Check, ChevronRight, Copy, FolderOpen, RotateCcw, ShieldCheck } from "@lucide/svelte";
  import { Badge, Button } from "#components/base";
  import KvGroup from "./KvGroup.svelte";
  import KvRow from "./KvRow.svelte";
  import VerifyBadge from "#components/verify/VerifyBadge.svelte";
  import QualityBadge from "#components/verify/QualityBadge.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { filePresetCell, presetCodecBadge } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { codecShortLabel } from "#lib/fileTable/rowSignals";
  import type { AppFile } from "#lib/stores/types";
  import { buildResultReport, compactSizeRows, reportActions, type ReportContext } from "#lib/inspector/resultReportModel";

  let { file, compact = false }: { file: AppFile; compact?: boolean } = $props();
  const COMPACT_SECTIONS = new Set(["size", "quality"]);

  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  let settings = $derived(encoder.settingsFor(file.preset_id));
  let ctx = $derived<ReportContext>({
    presetText:
      filePresetCell(encoder.filePresetState(file), globalPresetLabel, null).text +
      (file.crf_override !== undefined ? ` · CQ ${file.crf_override}` : ""),
    outputCodec: presetCodecBadge(settings),
    sourceCodec: codecShortLabel(file),
    qualityEnabled: encoder.qualityMetric !== "none",
    encoding: encoder.encoding,
    outputDir: encoder.outputDir,
  });
  let view = $derived(buildResultReport(file, ctx));
  let sections = $derived(
    compact
      ? view.sections
          .filter((s) => COMPACT_SECTIONS.has(s.id))
          .map((s) => (s.id === "size" ? { ...s, rows: compactSizeRows(s.rows) } : s))
      : view.sections,
  );
  let actions = $derived(reportActions(file, ctx));
  let result = $derived(file.result);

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
</script>

<!-- Suite du rapport court : à droite du titre de sa première section (en pied, elle coûtait une ligne au Résumé ;
     dans la rangée d'actions, elle passait seule à la ligne quand l'inspecteur est étroit). -->
{#snippet fullReport()}
  <Button size="sm" variant="ghost" title="Ouvrir le rapport complet (onglet Infos)" onclick={() => inspector.setActiveTab("infos")}>
    Rapport complet <ChevronRight class="ico" />
  </Button>
{/snippet}

{#if view.state !== "none"}
  <div class="flex flex-col" aria-label="Rapport de fin — {file.filename}">
    <!-- Synthèse : badges + phrase sur une seule ligne qui se replie si besoin -->
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-4">
      <Badge pill tone={BADGE_TONE[view.tone]}>{view.title}</Badge>
      {#if result?.verify}<VerifyBadge report={result.verify} compact onopen={() => inspector.setActiveTab("verification")} />{/if}
      {#if result?.quality_metric && result.quality_score !== undefined}
        <QualityBadge metric={result.quality_metric} score={result.quality_score} />
      {/if}
      {#if view.headline}<span class="min-w-0 text-meta text-subtext">{view.headline}</span>{/if}
    </div>

    <!-- Actions -->
    <!-- Même retrait que la synthèse au-dessus (px-3) : les boutons ne touchent pas le bord du panneau. -->
    <div class="flex flex-wrap items-center gap-1 px-3 pt-2 pb-1" role="group" aria-label="Actions sur le résultat">
      {#if actions.retry.visible}
        <Button size="sm" variant="primary" disabled={!actions.retry.enabled} title={actions.retry.title}
          onclick={() => encoder.retryFailed([file.path])}>
          <RotateCcw class="ico" /> Réessayer
        </Button>
      {/if}
      {#if actions.openDestination.visible}
        <Button size="sm" variant="secondary" disabled={!actions.openDestination.path} title={actions.openDestination.title} onclick={reveal}>
          <FolderOpen class="ico" /> Ouvrir
        </Button>
      {/if}
      {#if actions.copyPath.visible}
        <Button size="sm" variant="secondary" disabled={!actions.copyPath.path} title={actions.copyPath.title}
          onclick={() => copy("path", actions.copyPath.path)}>
          {#if copied === "path"}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Chemin{/if}
        </Button>
      {/if}
      {#if view.failure && view.failure.lines.length > 0}
        <Button size="sm" variant="secondary" title="Copier les dernières lignes ffmpeg" onclick={() => copy("log", view.failure?.copyText ?? null)}>
          {#if copied === "log"}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Journal{/if}
        </Button>
      {/if}
      {#if actions.advanced.visible}
        <Button size="sm" variant="ghost" title="Ouvrir l'onglet Vérification : critères détaillés, ré-encodage ciblé, action sur la source"
          onclick={() => inspector.setActiveTab("verification")}>
          <ShieldCheck class="ico" /> Vérification
        </Button>
      {/if}
    </div>

    <!-- Échec : cause, piste de résolution, dernières lignes ffmpeg -->
    {#if view.failure}
      <KvGroup title="Cause">
        <div class="px-3 py-1">
          <p class="m-0 text-meta text-text break-words select-text" title={view.failure.detail}>{view.failure.short}</p>
          {#if view.failure.hint}<p class="m-0 mt-1 text-meta text-accent-ink">→ {view.failure.hint}</p>{/if}
          {#if compact}
            <!-- Résumé : la cause seule ; les dernières lignes ffmpeg sont dans le rapport complet. -->
          {:else if view.failure.lines.length > 0}
            <pre class="log" aria-label="Dernières lignes ffmpeg">{view.failure.lines.join("\n")}</pre>
          {:else}
            <p class="m-0 mt-1 text-meta text-subtext">Aucun message ffmpeg n'a été capturé — voir les logs pour le détail.</p>
          {/if}
        </div>
      </KvGroup>
    {/if}

    <!-- Sections : encodage, taille et débit, qualité, source, sortie -->
    {#each sections as s, i (s.id)}
      <KvGroup title={s.title} actions={compact && i === 0 ? fullReport : undefined}>
        {#each s.rows as r (r.key)}
          <KvRow label={r.label} value={r.value} tone={r.tone} mono={r.mono} hint={r.hint} />
        {/each}
      </KvGroup>
    {/each}

    {#if compact && sections.length === 0}
      <div class="flex justify-end px-3 pt-1 pb-2">{@render fullReport()}</div>
    {/if}
  </div>
{/if}

<style>
  .log {
    margin: var(--sp-2) 0 0; padding: var(--sp-2) var(--sp-3); max-height: 120px; overflow: auto;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); line-height: 1.4;
    white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; cursor: text;
    color: var(--color-subtext); background: var(--color-layer-2);
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  }
</style>
