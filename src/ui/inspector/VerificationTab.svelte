<!--
  VerificationTab — onglet « Vérification » de l'inspecteur (ancienne modale VerifyReportModal).
  Mono (1 cible avec rapport) : synthèse (statut, décompte), taille / qualité / source, critères regroupés par thème
    (attendu face à constaté), « Ré-encoder ce fichier » (uniquement si qualité ou taille en défaut : CQ rapide ou
    CQ / préréglage au choix, sans toucher aux réglages globaux), déplacer / corbeille la source après coup.
    Copier le rapport · ouvrir le dossier de sortie.
  Mono sans rapport : état vide (EmptyState) — fichier non terminé, ou vérification désactivée.
  Multi (≥ 2) : même gabarit que le mono — bandeau de statut du lot (pire statut + décompte), verdict (fichiers · vérifiés ·
    sans rapport), bloc « Fichiers » (anomalies d'abord ; les fichiers OK sont masqués tant qu'il y a des anomalies, bouton pour
    les afficher), « Copier les rapports ». Clic sur une ligne → `inspector.focusSingle` (l'onglet reste actif).
    La navigation entre fichiers = la sélection de la table (plus de filtre ni de flèches ← →).
    Multi sans aucun rapport : état vide (EmptyState).
  Aucune cible : fantôme (prop `ghost`) — même structure que le mono (bandeau, verdict, critères, actions), valeurs « — »,
    contrôles désactivés ; l'invite « Sélectionnez un fichier » reste dans l'en-tête de l'inspecteur.
  Échap : referme d'abord le sous-état ouvert (confirmation, sélecteur de CQ) ; sinon le comportement normal de l'inspecteur.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Check, Circle, CircleCheck, CircleX, Copy, FolderInput, FolderOpen, RotateCcw, Trash2, TriangleAlert, X } from "@lucide/svelte";
  import { Badge, Button, EmptyState, Field, Select } from "#components/base";
  import KvGroup from "./KvGroup.svelte";
  import VerdictStrip, { type VerdictItem } from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import KvRow from "./KvRow.svelte";
  import VerifyBadge from "#components/verify/VerifyBadge.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    VERIFY_CHECK_LABEL, VERIFY_GROUP_LABEL, VERIFY_STATUS_ICON, VERIFY_STATUS_LABEL, filesWithReport, formatVerifyReport,
    formatVerifyReports, groupVerifyChecks, sortBySeverity, summarizeVerify, verifyHeadline, worstStatus,
  } from "#lib/stores/encoding/verify";
  import { formatQualityScoreExact, formatQualityShort } from "#lib/stores/encoding/qualityMetric";
  import { durText } from "#lib/encoding/renderModel";
  import { sizeDeltaText } from "#lib/stores/encoding/sizeGuard";
  import {
    canApplySourceLater, isSourceGone, laterConfirmText, moveDirLabel, sourceLaterBlockedReason,
    type LaterSourceAction,
  } from "#lib/stores/encoding/sourceAction";
  import { applySourceActionLater } from "#lib/stores/encoding/sourceActionLater";
  import {
    CRF_MAX, CRF_MIN, REENCODE_REASON_LABEL, canMoveCrf, clampCrf, crfShift, reencodeAdvice,
    reencodeBlockedReason, suggestCrf,
  } from "#lib/stores/encoding/reencode";
  import { presetSummary } from "#lib/stores/encoding/filePreset";
  import { formatSize } from "#lib/utils";
  import { buildCriteria, destinationOf } from "#lib/inspector/resultReportModel";
  import type { AppFile } from "#lib/stores/types";

  // `ghost` : aucune cible → même structure, valeurs « — », rien d'actif.
  let { ghost = false }: { ghost?: boolean } = $props();

  const SOURCE_OUTCOME_LABEL = { moved: "Déplacée", trashed: "À la corbeille", kept: "Conservée", failed: "Action impossible" } as const;
  const STATUS_TONE = { ok: "success", warning: "warn", failed: "danger" } as const;
  const sizeDelta = (f: { original_mb: number; encoded_mb: number }) => sizeDeltaText(f.original_mb, f.encoded_mb);

  // ── Cibles ──────────────────────────────────────────────────────────────────
  let files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  let file = $derived(files.length === 1 ? files[0] : null);
  let multi = $derived(files.length > 1);
  let result = $derived(file?.result ?? null);
  let report = $derived(result?.verify ?? null);

  // ── Mono : synthèse et critères ─────────────────────────────────────────────
  let criteria = $derived(report ? buildCriteria(report) : null);
  let headline = $derived(report ? verifyHeadline(report) : "");
  let status = $derived(report?.status ?? "ok");
  let hasAnomalies = $derived(!!criteria && (criteria.tally.warning > 0 || criteria.tally.failed > 0));
  // Tous les critères sont listés (maquette L2-11) ; avec des anomalies, un bouton masque les critères OK.
  let hideOkFor = $state<string | null>(null);
  let okOpen = $derived(!hasAnomalies || !file || hideOkFor !== file.path);
  let groups = $derived(report ? groupVerifyChecks(report) : []);
  let total = $derived(criteria ? criteria.tally.ok + criteria.tally.warning + criteria.tally.failed : 0);
  /** Titre du bandeau : « Conforme », « 2 avertissements », « 1 échec · 1 avertissement ». */
  let bannerTitle = $derived.by(() => {
    if (!criteria) return "";
    const { warning: w, failed: f } = criteria.tally;
    if (w === 0 && f === 0) return "Conforme";
    return [f > 0 ? `${f} échec${f > 1 ? "s" : ""}` : "", w > 0 ? `${w} avertissement${w > 1 ? "s" : ""}` : ""]
      .filter(Boolean).join(" · ");
  });
  /** Mot court de lecture du score (repères usuels VMAF / SSIM). */
  function qualityWord(metric: string, score: number): string {
    const steps = metric === "vmaf" ? [95, 90, 80] : [0.99, 0.98, 0.95];
    return score >= steps[0] ? "excellent" : score >= steps[1] ? "très bon" : score >= steps[2] ? "correct" : "faible";
  }
  const frNum = (t: string) => t.replace(".", ",");
  type Fact = { label: string; value: string; tone?: "warn" | "danger" | "muted" | "strong"; title?: string };
  let facts = $derived.by<Fact[]>(() => {
    if (!result || !report) return [];
    const q = report.checks.find((c) => c.id === "quality");
    const out: Fact[] = [];
    out.push(result.quality_metric && result.quality_score !== undefined
      ? {
          label: "Score qualité",
          value: `${frNum(formatQualityShort(result.quality_metric, result.quality_score))} · ${qualityWord(result.quality_metric, result.quality_score)}`,
          tone: q && q.status !== "ok" ? (q.status === "failed" ? "danger" : "warn") : "strong",
          title: `${formatQualityScoreExact(result.quality_metric, result.quality_score)}, sortie vs source`,
        }
      : { label: "Score qualité", value: "Non calculé", tone: "muted", title: "Réglage « Score de qualité »" });
    const delta = sizeDelta(result);
    out.push({
      label: "Taille",
      value: `${formatSize(result.original_mb)} → ${formatSize(result.encoded_mb)}${delta ? ` · ${delta}` : ""}`,
      tone: result.size_guard ? "warn" : undefined,
      title: result.size_guard ? "Sortie plus lourde que la source" : undefined,
    });
    const media = result.duration_secs || file?.duration_secs || 0;
    if (result.encode_secs > 0) {
      const speed = media > 0 ? ` · ${frNum((media / result.encode_secs).toFixed(1))}×` : "";
      out.push({ label: "Encodage", value: `${durText(result.encode_secs)}${speed}`, title: "Durée de l'encodage · vitesse par rapport au temps réel" });
    }
    if (result.source_action) {
      out.push({
        label: "Source",
        value: SOURCE_OUTCOME_LABEL[result.source_action.outcome],
        tone: result.source_action.outcome === "failed" ? "warn" : undefined,
        title: result.source_action.target ?? result.source_action.message,
      });
    }
    return out;
  });
  /** Valeur d'un critère à droite : constaté (et l'attendu pour une anomalie) ; à défaut, le message. */
  function checkValue(c: { status: string; expected: string; actual: string; message: string }): string {
    if (!c.actual) return c.message;
    return c.status !== "ok" && c.expected ? `${c.actual} · attendu ${c.expected}` : c.actual;
  }
  const checkTitle = (c: { expected: string; actual: string; message: string }) =>
    c.expected || c.actual ? `${c.message} — attendu : ${c.expected || "—"} · constaté : ${c.actual || "—"}` : c.message;

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  /** Copie `text()` en texte brut ; « Copié » 1,2 s. Mono : un rapport ; multi : tous les rapports du lot. */
  async function copyText(text: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch { /* presse-papiers indisponible : ignoré */ }
  }
  const copyReport = () => (file && report ? copyText(formatVerifyReport(file.filename, report)) : undefined);
  const copyAll = () => copyText(formatVerifyReports(reported));
  let destination = $derived(file ? destinationOf(file, encoder.outputDir) : null);
  async function reveal() {
    // `result.path` est la SOURCE : on vise la sortie réelle (`output_path`), à défaut le dossier de sortie.
    if (!destination) return;
    try { await invoke("reveal_in_explorer", { path: destination.path }); }
    catch (e) { console.error("reveal_in_explorer", e); }
  }

  // ── Action différée sur la source ───────────────────────────────────────────
  // « pending » = en attente de confirmation, « busy » = appel en cours.
  let pending = $state<LaterSourceAction | null>(null);
  let busy = $state(false);
  let canLater = $derived(canApplySourceLater(result));
  let sourceGone = $derived(isSourceGone(result));
  let laterBlocked = $derived(sourceLaterBlockedReason(result));
  let moveDir = $derived(moveDirLabel(encoder.sourceMoveDir));

  async function confirmLater() {
    if (!pending || !file || busy) return;
    const action = pending;
    busy = true;
    try { await applySourceActionLater(file.path, action, encoder.sourceMoveDir); }
    finally { busy = false; pending = null; }
  }

  // ── Ré-encodage ciblé ───────────────────────────────────────────────────────
  let pickerOpen = $state(false);
  let pickCrf = $state("");
  let pickPresetId = $state("");   // "" = garder le préréglage actuel du fichier
  let reencodePending = $state<{ crf: number | undefined; presetId: string | undefined } | null>(null);

  let advice = $derived(reencodeAdvice(file, result));
  let reencodeBlocked = $derived(reencodeBlockedReason(result, encoder.encoding));
  // CQ en vigueur : celui du ré-encodage précédent, sinon préréglage / réglages globaux.
  let currentCrf = $derived(file ? (file.crf_override ?? encoder.settingsFor(file.preset_id).crf) : 0);
  let quickCrf = $derived(advice ? suggestCrf(currentCrf, advice.direction) : currentCrf);
  let quickPossible = $derived(!!advice && canMoveCrf(currentCrf, advice.direction));
  // Préréglages proposables : ceux qui réencodent la vidéo (un « copie vidéo » ne change rien au CQ).
  let presetChoices = $derived(encoder.allEncodePresets().filter((p) => p.videoMode !== "copy"));
  let pickedCrf = $derived(clampCrf(Number(String(pickCrf).replace(",", ".")))); // null = saisie invalide
  /** Libellé complet du préréglage choisi (infobulle : la liste native coupe les noms longs). */
  let pickPresetTitle = $derived.by(() => {
    const p = presetChoices.find((c) => c.id === pickPresetId);
    return p ? `${p.label} — ${presetSummary(p)}` : "Actuel du fichier";
  });
  let presetChanged = $derived(pickPresetId !== "" && pickPresetId !== (file?.preset_id ?? ""));
  // Rien à relancer si on ne change ni le CQ ni le préréglage.
  let pickChanges = $derived((pickedCrf !== null && pickedCrf !== currentCrf) || presetChanged);

  let reChoice = $derived<"quick" | "custom">(pickerOpen || !quickPossible ? "custom" : "quick");
  let reOptions = $derived(advice ? [
    ...(quickPossible ? [{ value: "quick", label: `${advice.direction < 0 ? "Qualité" : "Taille"} (CQ ${quickCrf})` }] : []),
    { value: "custom", label: "Autre réglage…" },
  ] : []);
  function onChoice(v: string) {
    if (v === "custom") openPicker();
    else pickerOpen = false;
  }
  function runReencode() {
    if (reChoice === "quick") askQuick();
    else askPicked();
  }
  function openPicker() {
    pickCrf = String(quickPossible ? quickCrf : currentCrf);
    pickPresetId = "";
    reencodePending = null;
    pickerOpen = true;
  }
  function askQuick() {
    if (!quickPossible) return;
    pickerOpen = false;
    reencodePending = { crf: quickCrf, presetId: undefined };
  }
  function askPicked() {
    if (!pickChanges) return;
    reencodePending = {
      crf: pickedCrf !== null && pickedCrf !== currentCrf ? pickedCrf : undefined,
      presetId: presetChanged ? pickPresetId : undefined,
    };
  }
  function pendingText(p: NonNullable<typeof reencodePending>): string {
    const parts: string[] = [];
    if (p.crf !== undefined) parts.push(crfShift(currentCrf, p.crf));
    if (p.presetId !== undefined) {
      const pr = presetChoices.find((x) => x.id === p.presetId);
      parts.push(pr ? `préréglage « ${pr.label} » (${presetSummary(pr)})` : "autre préréglage");
    }
    return `Ré-encoder ce fichier (${parts.join(", ")}) ? La sortie actuelle sera remplacée ; la source n'est pas touchée.`;
  }
  function confirmReencode() {
    if (!reencodePending || !file || encoder.encoding) return;
    const { crf, presetId } = reencodePending;
    reencodePending = null;
    pickerOpen = false;
    // Le lot tourne jusqu'à la fin du fichier : on ne l'attend pas. On bascule sur Infos, où la progression
    // s'affiche ; le rapport actuel est caduc (la sortie est en cours de remplacement).
    void encoder.reencodeFile(file.path, { crf, presetId });
    inspector.setActiveTab("infos");
  }

  // Changer de fichier annule toute confirmation en attente : elle ne doit jamais viser le suivant.
  $effect(() => { void file?.path; pending = null; pickerOpen = false; reencodePending = null; });

  // Échap : d'abord on referme le sous-état ouvert, un seul niveau par appui. `preventDefault` empêche la page
  // de rendre le focus à la table (elle ignore les événements déjà traités).
  let innerOpen = $derived(!!reencodePending || pickerOpen || (!!pending && !busy));
  let rootEl = $state<HTMLElement | null>(null);
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || !innerOpen) return;
    if (!rootEl || !(e.target instanceof Node) || !rootEl.contains(e.target)) return;
    if (reencodePending) reencodePending = null;
    else if (pickerOpen) pickerOpen = false;
    else if (pending && !busy) pending = null;
    e.preventDefault();
  }

  // ── Multi ───────────────────────────────────────────────────────────────────
  // Anomalies d'abord (échec, avertissement, OK) : le lot se lit de haut en bas par urgence.
  let reported = $derived(sortBySeverity(filesWithReport(files, "all")));
  let counts = $derived(summarizeVerify(files.map((f) => f.result ?? {})));
  let withoutReport = $derived(files.length - counts.total);
  let batchStatus = $derived(worstStatus(reported.map((f) => f.result!.verify!.status)));
  let batchHeadline = $derived(
    counts.failed + counts.warning === 0
      ? "Tous les fichiers sont OK"
      : [
          counts.failed > 0 ? `${counts.failed} en échec` : "",
          counts.warning > 0 ? `${counts.warning} avec avertissement${counts.warning > 1 ? "s" : ""}` : "",
        ].filter(Boolean).join(", "),
  );
  let batchAnomalies = $derived(counts.failed + counts.warning > 0);
  // Même principe que les critères du mono : avec des anomalies, les fichiers OK sont masqués jusqu'à demande.
  let showOkFiles = $state(false);
  let okFilesOpen = $derived(!batchAnomalies || showOkFiles);
  let shownFiles = $derived(okFilesOpen ? reported : reported.filter((f) => f.result!.verify!.status !== "ok"));
  let batchVerdict = $derived<VerdictItem[]>([
    { label: "Fichiers", value: String(files.length) },
    { label: "Vérifiés", value: String(counts.total) },
    withoutReport > 0
      ? { label: "Sans rapport", value: String(withoutReport), title: "Fichier non terminé, ou vérification désactivée" }
      : { label: "Sans rapport", value: "0", tone: "muted" },
  ]);

  // ── Fantôme (aucune cible) : mêmes thèmes et mêmes critères types que le mono, tout à « — » ─────────────────
  const GHOST_GROUPS = [
    { label: VERIFY_GROUP_LABEL.file, rows: [VERIFY_CHECK_LABEL.probe, VERIFY_CHECK_LABEL.duration] },
    { label: VERIFY_GROUP_LABEL.video, rows: [VERIFY_CHECK_LABEL.video_codec, VERIFY_CHECK_LABEL.video_resolution] },
  ] as const;
</script>

<svelte:window onkeydown={onKeydown} />

<!-- Verdict : icône de couleur sémantique devant le libellé (pas de fond teinté). -->
{#snippet statusIcon(s: "ok" | "warning" | "failed")}
  {#if s === "ok"}<CircleCheck class="ico hero-icon hero-icon--ok" aria-hidden="true" />
  {:else if s === "warning"}<TriangleAlert class="ico hero-icon hero-icon--warning" aria-hidden="true" />
  {:else}<CircleX class="ico hero-icon hero-icon--failed" aria-hidden="true" />{/if}
{/snippet}

{#if ghost}
  <!-- Même structure que le mono : bandeau · verdict · critères · actions. Rien d'actif. -->
  <div class="flex flex-col">
    <div class="vpad">
      <div class="hero hero--ok">
        <Circle class="ico hero-icon" aria-hidden="true" />
        <span class="hero-text"><strong>—</strong></span>
        <span class="flex items-center gap-1">
          <Badge pill tone="muted">✓ —</Badge>
          <Badge pill tone="muted">! —</Badge>
          <Badge pill tone="muted">✕ —</Badge>
        </span>
      </div>
    </div>
    <div class="vgap"></div>
    <VerdictStrip items={[
      { label: "Taille", value: "—", tone: "muted" },
      { label: "Qualité", value: "—", tone: "muted" },
      { label: "Source", value: "—", tone: "muted" },
    ]} />
    <div class="flex flex-col">
      <KvGroup title="Critères" aside="✓ — · ! — · ✕ —">
        {#each GHOST_GROUPS as g (g.label)}
          <div class="sub">{g.label}</div>
          {#each g.rows as label (label)}
            <KvRow {label} value="—" tone="muted" />
          {/each}
        {/each}
      </KvGroup>
    </div>
    <div class="vpad flex flex-wrap items-center gap-1">
      <Button size="sm" variant="secondary" disabled><Copy class="ico" /> Copier le rapport</Button>
      <Button size="sm" variant="secondary" disabled><FolderOpen class="ico" /> Ouvrir le dossier</Button>
    </div>
  </div>
{:else if multi}
  <div class="flex flex-col" bind:this={rootEl} aria-label="Vérification — {files.length} fichiers">
    {#if counts.total === 0}
      <EmptyState
        title="Aucun rapport de vérification"
        description="Aucun des {files.length} fichiers sélectionnés n'a de rapport : fichiers non terminés, ou vérification désactivée."
      />
    {:else}
      <!-- 1. Statut du lot -->
      <div class="vpad">
        <div class="hero hero--{batchStatus}">
          {@render statusIcon(batchStatus)}
          <span class="hero-text"><strong>{VERIFY_STATUS_LABEL[batchStatus]}</strong><span>{batchHeadline}</span></span>
          <span class="flex items-center gap-1" role="group" aria-label="Répartition des fichiers">
            <Badge pill tone="success" title="Fichiers OK">✓ {counts.ok}</Badge>
            <Badge pill tone={counts.warning > 0 ? "warn" : "muted"} title="Fichiers avec avertissement">! {counts.warning}</Badge>
            <Badge pill tone={counts.failed > 0 ? "danger" : "muted"} title="Fichiers en échec">✕ {counts.failed}</Badge>
          </span>
        </div>
      </div>
      <!-- 2. Verdict -->
      <div class="vgap"></div>
      <VerdictStrip items={batchVerdict} />
      <!-- 3. Fichiers : anomalies d'abord ; clic → ce fichier seul -->
      <div class="flex flex-col">
        <KvGroup title="Fichiers" aside={`✓ ${counts.ok} · ! ${counts.warning} · ✕ ${counts.failed}`}>
          {#each shownFiles as f (f.path)}
            {@const v = f.result!.verify!}
            <Button
              variant="ghost"
              size="sm"
              class="frow"
              title="Voir la vérification de ce fichier seul"
              onclick={() => inspector.focusSingle(f.path)}
            >
              <span class="flead flead--{v.status}" aria-hidden="true">{VERIFY_STATUS_ICON[v.status]}</span>
              <span class="flex min-w-0 flex-1 flex-col text-left">
                <span class="truncate text-text text-meta" title={f.path}>{f.filename}</span>
                <span class="truncate text-subtext text-2xs" title={verifyHeadline(v)}>{verifyHeadline(v)}</span>
              </span>
            </Button>
          {/each}
        </KvGroup>
        {#if batchAnomalies}
          <Button size="sm" variant="ghost" class="vmore" onclick={() => (showOkFiles = !showOkFiles)}>
            {okFilesOpen ? "Masquer les fichiers OK" : `Afficher les ${counts.ok} fichier${counts.ok > 1 ? "s" : ""} OK`}
          </Button>
        {/if}
      </div>
      <!-- 4. Actions -->
      <div class="vpad flex flex-wrap items-center gap-1" role="group" aria-label="Actions sur les rapports">
        <Button size="sm" variant="secondary" onclick={copyAll} title="Copier les rapports de tous les fichiers vérifiés (texte brut)">
          {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Copier les rapports{/if}
        </Button>
      </div>
    {/if}
  </div>
{:else if !file || !report || !result || !criteria}
  {#if file?.status === "encoding"}
    <EmptyState title="Encodage en cours" description="Le rapport sera disponible à la fin du fichier." />
  {:else}
    <EmptyState title="Aucun rapport de vérification" description="Fichier non terminé, ou vérification désactivée." />
  {/if}
{:else}
  <div class="vt" bind:this={rootEl} aria-label="Rapport de vérification — {file.filename}">
    <!-- 1. Bandeau de statut -->
    <div class="vban vban--{status}" title={headline}>
      {@render statusIcon(status)}
      <div class="vban-t">
        <strong>{bannerTitle}</strong>
        <span>{criteria.tally.ok} critère{criteria.tally.ok > 1 ? "s" : ""} sur {total} OK</span>
      </div>
    </div>
    <!-- 2. Faits : qualité, taille, encodage (et la source quand une action a eu lieu) -->
    <div class="vfacts">
      {#each facts as f (f.label)}
        <div class="vfact" title={f.title}>
          <span class="vfact-l">{f.label}</span>
          <span class={["vfact-v", f.tone && `vfact-v--${f.tone}`]}>{f.value}</span>
        </div>
      {/each}
      {#if result.source_action?.message && result.source_action.outcome === "failed"}
        <p class="vnote vnote--warn">{result.source_action.message}</p>
      {/if}
    </div>
    <!-- 3. Critères par thème, dans l'ordre ; une anomalie garde sa place, colorée -->
    <div class="vcrit">
      {#each groups as g (g.id)}
        {@const shown = okOpen ? g.checks : g.checks.filter((c) => c.status !== "ok")}
        {#if shown.length > 0}
          <div class="vsub">{g.label}</div>
          {#each shown as c (c.id)}
            <div class="vcheck vcheck--{c.status}" title={checkTitle(c)}>
              {#if c.status === "ok"}<Check class="vcheck-i" aria-label="OK" />
              {:else if c.status === "warning"}<TriangleAlert class="vcheck-i" aria-label="Avertissement" />
              {:else}<X class="vcheck-i" aria-label="Échec" />{/if}
              <span class="vcheck-l">{VERIFY_CHECK_LABEL[c.id] ?? c.id}</span>
              <span class="vcheck-v">{checkValue(c)}</span>
            </div>
          {/each}
        {/if}
      {/each}
      {#if hasAnomalies}
        <Button size="sm" variant="ghost" class="vmore" onclick={() => (hideOkFor = okOpen ? file.path : null)}>
          {okOpen ? "Masquer les critères OK" : `Afficher les ${criteria.tally.ok} critères OK`}
        </Button>
      {/if}
    </div>
    <!-- 4. Ré-encodage ciblé : uniquement si un critère de qualité / taille est en défaut -->
    {#if advice}
      <div class="vsec" role="group" aria-label="Ré-encoder ce fichier">
        <div class="vsec-h">
          <span class="vsec-t">Ré-encoder ce fichier</span>
          <span class="vsec-a">{advice.reasons.map((r) => REENCODE_REASON_LABEL[r]).join(" · ")}</span>
        </div>
        {#if reencodePending}
          <p class="confirm-q">{pendingText(reencodePending)}</p>
          <div class="vrow">
            <Button size="md" variant="warn" onclick={confirmReencode} disabled={!!reencodeBlocked}>Confirmer</Button>
            <Button size="md" variant="secondary" onclick={() => (reencodePending = null)}>Annuler</Button>
          </div>
        {:else}
          <div class="vrow">
            <Select
              size="md"
              class="vre-sel"
              value={reChoice}
              options={reOptions}
              onchange={onChoice}
              disabled={!!reencodeBlocked}
              aria-label="Réglage du ré-encodage"
              title={quickPossible
                ? (advice.direction < 0
                    ? "Un CQ plus bas donne plus de débit, donc une meilleure qualité."
                    : "Un CQ plus haut donne moins de débit, donc un fichier plus léger.")
                : `CQ déjà à la limite (${advice.direction < 0 ? CRF_MIN : CRF_MAX}) : choisissez un autre préréglage.`}
            />
            <Button size="md" variant="secondary" class="vre-btn" onclick={runReencode}
              disabled={!!reencodeBlocked || (reChoice === "quick" ? !quickPossible : !pickChanges)}
              title={reencodeBlocked ?? (reChoice === "custom" && !pickChanges ? "Aucun changement : modifiez le CQ ou le préréglage" : "Ré-encoder avec ce réglage")}>
              <RotateCcw class="ico" /> Ré-encoder
            </Button>
          </div>
          {#if pickerOpen}
            <div class="picker">
              <label class="picker-f picker-f--crf">
                <span class="picker-k">CQ <span class="picker-hint">(actuel {currentCrf})</span></span>
                <Field size="md" mono class="w-18" type="number" min={CRF_MIN} max={CRF_MAX} step="1" inputmode="numeric" bind:value={pickCrf} />
              </label>
              <label class="picker-f">
                <span class="picker-k">Préréglage</span>
                <Select
                  size="md"
                  class="w-full"
                  title={pickPresetTitle}
                  bind:value={pickPresetId}
                  options={[{ value: "", label: "Actuel du fichier" }, ...presetChoices.map((p) => ({ value: p.id, label: `${p.label} — ${presetSummary(p)}` }))]}
                />
              </label>
            </div>
          {/if}
          {#if advice.reasons.length > 1}
            <p class="fix-note">Qualité et taille tirent le CQ en sens inverse : la suggestion rapide suit la qualité.</p>
          {/if}
        {/if}
        {#if reencodeBlocked}<p class="fix-note">{reencodeBlocked}</p>{/if}
      </div>
    {/if}
    <!-- 5. Actions : copier / ouvrir ; la source (déplacer, corbeille) est repliée -->
    <div class="vacts" role="group" aria-label="Actions sur le rapport">
      <Button size="md" variant="ghost" onclick={copyReport} title="Copier le rapport en texte brut">
        {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Copier le rapport{/if}
      </Button>
      <Button size="md" variant="ghost" onclick={reveal} disabled={!destination}
        title="Afficher le fichier encodé dans l'explorateur">
        <FolderOpen class="ico" /> Ouvrir le dossier
      </Button>
    </div>
    {#if !sourceGone}
      <DetailsFold title="Source : déplacer ou mettre à la corbeille">
        <div class="vfold flex flex-wrap items-center gap-2">
          {#if !pending}
            <Button size="sm" variant="secondary" onclick={() => (pending = "move")} disabled={!canLater}
              title={laterBlocked ?? `Déplacer la source vers « ${moveDir} » (sans réencoder)`}>
              <FolderInput class="ico" /> Déplacer source
            </Button>
            <Button size="sm" variant="secondary" onclick={() => (pending = "trash")} disabled={!canLater}
              title={laterBlocked ?? "Mettre la source à la corbeille Windows (sans réencoder). Un fichier plus gros que la corbeille du disque, ou sur un disque réseau / amovible, peut être supprimé définitivement par Windows."}>
              <Trash2 class="ico" /> Corbeille
            </Button>
          {:else}
            <div class="box w-full" role="group" aria-label="Confirmer l'action sur la source">
              <p class="confirm-q">{laterConfirmText(pending, encoder.sourceMoveDir)}</p>
              <Button size="sm" variant="warn" onclick={confirmLater} disabled={busy}>{busy ? "…" : "Confirmer"}</Button>
              <Button size="sm" variant="secondary" onclick={() => (pending = null)} disabled={busy}>Annuler</Button>
            </div>
          {/if}
        </div>
      </DetailsFold>
    {/if}
  </div>
{/if}

<style>
  .vpad { padding: var(--sp-6) var(--sp-6) 0; }
  /* ── Mono (maquettes L2-10 / L2-11) ── */
  .vt { display: flex; flex-direction: column; }
  /* Bandeau de statut : teinte sémantique, icône 20 px, titre 16/600 et décompte. */
  .vban { display: flex; align-items: flex-start; gap: var(--sp-5); margin: var(--sp-6) var(--sp-6) 0; padding: var(--sp-6); border-radius: var(--r-card); background: var(--tint-success); }
  .vban--warning { background: var(--tint-warning); }
  .vban--failed { background: var(--tint-danger); }
  .vban :global(.hero-icon) { width: 20px; height: 20px; flex-shrink: 0; margin-top: var(--sp-1); }
  .vban :global(.hero-icon--ok) { color: var(--color-success); }
  .vban :global(.hero-icon--warning) { color: var(--color-warning); }
  .vban :global(.hero-icon--failed) { color: var(--color-danger); }
  .vban-t { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .vban-t strong { font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .vban-t span { font-size: var(--fs-xs); color: var(--color-subtext); }
  .vfacts { display: flex; flex-direction: column; padding: var(--sp-6) var(--sp-6) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .vfact { display: flex; align-items: baseline; min-height: 20px; font-size: var(--fs-xs); line-height: 1.42; }
  .vfact-l { flex: 0 0 6rem; padding-right: var(--sp-4); color: var(--color-subtext); }
  .vfact-v { flex: 1 1 0; min-width: 0; color: var(--color-text); overflow-wrap: anywhere; }
  .vfact-v--strong { font-weight: 600; }
  .vfact-v--warn { font-weight: 600; color: var(--color-warning); }
  .vfact-v--danger { font-weight: 600; color: var(--color-danger); }
  .vfact-v--muted { color: var(--color-subtext); }
  .vcrit { display: flex; flex-direction: column; padding: var(--sp-3) var(--sp-6) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .vsub { padding: var(--sp-5) 0 var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .vcheck { display: flex; align-items: center; gap: var(--sp-4); min-height: 22px; font-size: var(--fs-xs); }
  .vcheck :global(.vcheck-i) { width: 16px; height: 16px; flex-shrink: 0; color: var(--color-subtext); }
  .vcheck--warning :global(.vcheck-i) { color: var(--color-warning); }
  .vcheck--failed :global(.vcheck-i) { color: var(--color-danger); }
  .vcheck-l { flex: 1 1 auto; min-width: 0; color: var(--color-text); }
  .vcheck-v { flex: 0 1 auto; min-width: 0; text-align: right; color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vcheck--warning .vcheck-v { font-weight: 600; color: var(--color-warning); }
  .vcheck--failed .vcheck-v { font-weight: 600; color: var(--color-danger); }
  .vsec { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-6) var(--sp-6) 0; }
  .vsec-h { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); }
  .vsec-t { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .vsec-a { min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext2); text-align: right; }
  .vrow { display: flex; align-items: center; gap: var(--sp-4); }
  .vrow :global(.vre-sel) { flex: 1 1 0; min-width: 0; }
  .vrow :global(.vre-btn) { flex: 0 0 auto; min-width: 8.25rem; }
  .vacts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); padding: var(--sp-6) var(--sp-5); }
  .vfold { padding: 0 var(--sp-6) var(--sp-6); }
  /* Actions discrètes (maquette) : texte courant, gris ; le survol garde le voile du bouton fantôme. */
  .vacts :global(.btn), .vcrit :global(.btn.vmore) { font-weight: 400; color: var(--color-subtext); }
  .vgap { height: var(--sp-3); }
  /* Notes sous le verdict : texte simple ; seule l'alerte se colore (pas de cadre ni de fond teinté). */
  .vnote { font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); }
  .vnote--warn { color: var(--color-warning); }
  /* Verdict : une ligne de texte — icône de couleur sémantique, libellé, phrase de synthèse, répartition à droite. */
  .hero { display: flex; align-items: center; gap: var(--sp-4); flex-wrap: wrap; }
  .hero :global(.hero-icon) { color: var(--color-subtext); }
  .hero :global(.hero-icon--ok) { color: var(--color-success); }
  .hero :global(.hero-icon--warning) { color: var(--color-warning); }
  .hero :global(.hero-icon--failed) { color: var(--color-danger); }
  .hero-text { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--sp-3); flex: 1; min-width: 6rem; }
  .hero-text strong { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .hero-text span { font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Groupe d'action (ré-encoder, confirmer) : un cran de couche, sans bordure ni teinte d'accent. */
  .box { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); padding: var(--sp-3) var(--sp-4); border-radius: var(--r-ctl); background: var(--inspector-raise); }
  .confirm-q { flex: 1 1 100%; margin: 0; font-size: var(--fs-xs); color: var(--color-text); }
  .fix-head { flex: 1 1 100%; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; font-size: var(--fs-xs); color: var(--color-text); }
  .fix-why { font-size: var(--fs-2xs); color: var(--color-subtext); }
  /* subtext (et non subtext2) : sur le fond de .box (couche 1), subtext2 serait trop près de 4,5:1. */
  .fix-note { flex: 1 1 100%; margin: 0; font-size: var(--fs-2xs); color: var(--color-subtext); }

  .picker { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--sp-4); }
  .picker-f { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 10rem; }
  .picker-f--crf { flex: 0 0 auto; }
  .picker-k { font-size: var(--fs-xs); color: var(--color-subtext); }
  .picker-hint { color: var(--color-subtext2); }
  /* Inspecteur > 520 px : CQ, préréglage et bouton tiennent sur une seule ligne (2 colonnes + action) ; en dessous, ils passent à la ligne. */
  @container inspector (min-width: 521px) {
    .picker { flex-wrap: nowrap; }
  }

  /* Thème de critères : sous-titre discret (sans bandeau), au-dessus de ses lignes. */
  .sub { padding: var(--sp-4) var(--sp-5) var(--sp-1); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .sub:first-child { padding-top: var(--sp-1); }
  :global(.btn.vmore) { align-self: flex-start; margin: var(--sp-4) 0 0 calc(-1 * var(--sp-4)); }

  /* Ligne de fichier (multi) : pastille de statut + nom / synthèse. Un filet fin entre les lignes, comme KvRow. */
  :global(.frow) { height: auto; width: 100%; justify-content: flex-start; gap: var(--sp-4); border-radius: 0; padding: var(--sp-3) var(--sp-5); }
  :global(.frow + .frow) { border-top: 1px solid var(--row-line); }
  .flead { width: 1.1em; flex-shrink: 0; font-size: var(--fs-xs); font-weight: 600; text-align: center; }
  .flead--ok      { color: var(--color-success); }
  .flead--warning { color: var(--color-warning); }
  .flead--failed  { color: var(--color-danger); }
</style>
