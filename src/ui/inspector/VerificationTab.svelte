<!--
  VerificationTab — onglet « Vérification » de l'inspecteur (ancienne modale VerifyReportModal).
  Mono (1 cible avec rapport) : synthèse (statut, décompte), taille / qualité / source, critères regroupés par thème
    (attendu face à constaté), « Ré-encoder ce fichier » (uniquement si qualité ou taille en défaut : CRF rapide ou
    CRF / préréglage au choix, sans toucher aux réglages globaux), déplacer / corbeille la source après coup.
    Copier le rapport · ouvrir le dossier de sortie.
  Mono sans rapport : état vide (EmptyState) — fichier non terminé, ou vérification désactivée.
  Multi (≥ 2) : même gabarit que le mono — bandeau de statut du lot (pire statut + décompte), verdict (fichiers · vérifiés ·
    sans rapport), bloc « Fichiers » (anomalies d'abord ; les fichiers OK sont masqués tant qu'il y a des anomalies, bouton pour
    les afficher), « Copier les rapports ». Clic sur une ligne → `inspector.focusSingle` (l'onglet reste actif).
    La navigation entre fichiers = la sélection de la table (plus de filtre ni de flèches ← →).
    Multi sans aucun rapport : état vide (EmptyState).
  Aucune cible : fantôme (prop `ghost`) — même structure que le mono (bandeau, verdict, critères, actions), valeurs « — »,
    contrôles désactivés ; l'invite « Sélectionnez un fichier » reste dans l'en-tête de l'inspecteur.
  Échap : referme d'abord le sous-état ouvert (confirmation, sélecteur de CRF) ; sinon le comportement normal de l'inspecteur.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Check, Copy, FolderInput, FolderOpen, RotateCcw, SlidersHorizontal, Trash2 } from "@lucide/svelte";
  import { Badge, Button, EmptyState, Field } from "#components/base";
  import KvGroup from "./KvGroup.svelte";
  import VerdictStrip, { type VerdictItem } from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import KvRow from "./KvRow.svelte";
  import VerifyBadge from "#components/verify/VerifyBadge.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    VERIFY_CHECK_LABEL, VERIFY_GROUP_LABEL, VERIFY_STATUS_ICON, VERIFY_STATUS_LABEL, filesWithReport, formatVerifyReport,
    formatVerifyReports, sortBySeverity, summarizeVerify, verifyHeadline, worstStatus,
  } from "#lib/stores/encoding/verify";
  import { formatQualityScoreExact } from "#lib/stores/encoding/qualityMetric";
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
  // Un fichier OK n'a rien d'autre à montrer que sa liste : on la déplie d'office.
  let showOkFor = $state<string | null>(null);
  let okOpen = $derived(!hasAnomalies || (!!file && showOkFor === file.path));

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

  let verdictItems = $derived.by<VerdictItem[]>(() => {
    if (!result) return [];
    const delta = sizeDelta(result);
    return [
      { label: "Taille", value: delta || formatSize(result.encoded_mb), title: `${formatSize(result.original_mb)} → ${formatSize(result.encoded_mb)}`, tone: result.size_guard ? "warn" : "default" },
      result.quality_metric && result.quality_score !== undefined
        ? { label: "Qualité", value: formatQualityScoreExact(result.quality_metric, result.quality_score), title: `${result.quality_metric.toUpperCase()}, sortie vs source` }
        : { label: "Qualité", value: "Non calculée", title: "Réglage « Score de qualité »", tone: "muted" },
      { label: "Source", value: result.source_action ? SOURCE_OUTCOME_LABEL[result.source_action.outcome] : "Conservée", title: result.source_action?.target ?? result.source_action?.message },
    ];
  });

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
  // CRF en vigueur : celui du ré-encodage précédent, sinon préréglage / réglages globaux.
  let currentCrf = $derived(file ? (file.crf_override ?? encoder.settingsFor(file.preset_id).crf) : 0);
  let quickCrf = $derived(advice ? suggestCrf(currentCrf, advice.direction) : currentCrf);
  let quickPossible = $derived(!!advice && canMoveCrf(currentCrf, advice.direction));
  // Préréglages proposables : ceux qui réencodent la vidéo (un « copie vidéo » ne change rien au CRF).
  let presetChoices = $derived(encoder.allEncodePresets().filter((p) => p.videoMode !== "copy"));
  let pickedCrf = $derived(clampCrf(Number(String(pickCrf).replace(",", ".")))); // null = saisie invalide
  /** Libellé complet du préréglage choisi (infobulle : la liste native coupe les noms longs). */
  let pickPresetTitle = $derived.by(() => {
    const p = presetChoices.find((c) => c.id === pickPresetId);
    return p ? `${p.label} — ${presetSummary(p)}` : "Actuel du fichier";
  });
  let presetChanged = $derived(pickPresetId !== "" && pickPresetId !== (file?.preset_id ?? ""));
  // Rien à relancer si on ne change ni le CRF ni le préréglage.
  let pickChanges = $derived((pickedCrf !== null && pickedCrf !== currentCrf) || presetChanged);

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

{#if ghost}
  <!-- Même structure que le mono : bandeau · verdict · critères · actions. Rien d'actif. -->
  <div class="flex flex-col">
    <div class="vpad">
      <div class="hero hero--ok">
        <span class="hero-icon" aria-hidden="true">—</span>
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
    <div class="vpad flex flex-col gap-2">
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
      <Button size="sm" variant="secondary" disabled><Copy class="w-3 h-3" /> Copier le rapport</Button>
      <Button size="sm" variant="secondary" disabled><FolderOpen class="w-3 h-3" /> Ouvrir le dossier</Button>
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
          <span class="hero-icon" aria-hidden="true">{VERIFY_STATUS_ICON[batchStatus]}</span>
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
      <div class="vpad flex flex-col gap-2">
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
          <Button size="sm" variant="ghost" class="self-center" onclick={() => (showOkFiles = !showOkFiles)}>
            {okFilesOpen ? "Masquer les fichiers OK" : `Afficher les ${counts.ok} fichier${counts.ok > 1 ? "s" : ""} OK`}
          </Button>
        {/if}
      </div>
      <!-- 4. Actions -->
      <div class="vpad flex flex-wrap items-center gap-1" role="group" aria-label="Actions sur les rapports">
        <Button size="sm" variant="secondary" onclick={copyAll} title="Copier les rapports de tous les fichiers vérifiés (texte brut)">
          {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier les rapports{/if}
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
  <div class="flex flex-col" bind:this={rootEl} aria-label="Rapport de vérification — {file.filename}">
    <!-- 1. Statut -->
    <div class="vpad">
    <div class="hero hero--{status}">
      <span class="hero-icon" aria-hidden="true">{VERIFY_STATUS_ICON[status]}</span>
      <span class="hero-text"><strong>{VERIFY_STATUS_LABEL[status]}</strong><span>{headline}</span></span>
      <span class="flex items-center gap-1" role="group" aria-label="Répartition des critères">
        <Badge pill tone="success" title="Critères OK">✓ {criteria.tally.ok}</Badge>
        <Badge pill tone={criteria.tally.warning > 0 ? "warn" : "muted"} title="Avertissements">! {criteria.tally.warning}</Badge>
        <Badge pill tone={criteria.tally.failed > 0 ? "danger" : "muted"} title="Échecs">✕ {criteria.tally.failed}</Badge>
      </span>
    </div>

    </div>
    <!-- 2. Verdict -->
    <div class="vgap"></div>
    <VerdictStrip items={verdictItems} />
    {#if result.size_guard || result.source_action?.message}
      <div class="vpad flex flex-col gap-1">
        {#if result.size_guard}<div class="vnote vnote--warn">Sortie plus lourde que la source</div>{/if}
        {#if result.source_action?.message}<div class="vnote">{result.source_action.message}</div>{/if}
      </div>
    {/if}
    <!-- 3. Critères et ré-encodage éventuel -->
    <div class="vpad flex flex-col gap-2">
    <!-- Critères : un seul bloc, thèmes en sous-titres, anomalies d'abord ; critères OK sur une ligne chacun -->
    <KvGroup title="Critères" aside={`✓ ${criteria.tally.ok} · ! ${criteria.tally.warning} · ✕ ${criteria.tally.failed}`}>
      {#each criteria.groups as g (g.id)}
        {#if g.anomalies.length > 0 || okOpen}
          <div class="sub">{g.label}</div>
          {#each g.anomalies as a (a.id)}
            <KvRow
              label={a.label}
              lead={a.icon}
              tone={STATUS_TONE[a.status]}
              description={a.expected || a.actual ? `${a.message} — attendu : ${a.expected || "—"} · constaté : ${a.actual || "—"}` : a.message}
            />
          {/each}
          {#if okOpen}
            {#each g.oks as o (o.id)}
              <KvRow label={o.label} lead={o.icon} tone="success" value={o.message} hint={o.message} />
            {/each}
          {/if}
        {/if}
      {/each}
    </KvGroup>

    {#if hasAnomalies}
      <Button size="sm" variant="ghost" class="self-center" onclick={() => (showOkFor = okOpen ? null : file.path)}>
        {okOpen ? "Masquer les critères OK" : `Afficher les ${criteria.tally.ok} critères OK`}
      </Button>
    {/if}
    </div>
    {#if advice}
    <div class="vpad">
    <!-- Ré-encodage ciblé : uniquement si un critère de qualité / taille est en défaut -->
    {#if advice}
      <div class="box box--fix" role="group" aria-label="Ré-encoder ce fichier">
        <div class="fix-head">
          <strong>Ré-encoder ce fichier</strong>
          <span class="fix-why">{advice.reasons.map((r) => REENCODE_REASON_LABEL[r]).join(" · ")}</span>
        </div>
        {#if reencodePending}
          <p class="confirm-q">{pendingText(reencodePending)}</p>
          <Button size="sm" variant="warn" onclick={confirmReencode} disabled={!!reencodeBlocked}>Confirmer</Button>
          <Button size="sm" variant="secondary" onclick={() => (reencodePending = null)}>Annuler</Button>
        {:else}
          <Button size="sm" variant="primary" onclick={askQuick}
            disabled={!!reencodeBlocked || !quickPossible}
            title={reencodeBlocked
              ?? (quickPossible
                ? (advice.direction < 0
                    ? "Un CRF plus bas donne plus de débit, donc une meilleure qualité."
                    : "Un CRF plus haut donne moins de débit, donc un fichier plus léger.")
                : `CRF déjà à la limite (${advice.direction < 0 ? CRF_MIN : CRF_MAX}) : choisissez un autre préréglage.`)}>
            <RotateCcw class="w-3 h-3" />
            {advice.direction < 0 ? "CRF plus bas" : "CRF plus haut"}{quickPossible ? ` (${crfShift(currentCrf, quickCrf)})` : ""}
          </Button>
          <Button size="sm" variant="secondary" onclick={() => (pickerOpen ? (pickerOpen = false) : openPicker())}
            aria-expanded={pickerOpen} disabled={!!reencodeBlocked} title={reencodeBlocked ?? "Choisir un CRF ou un autre préréglage"}>
            <SlidersHorizontal class="w-3 h-3" /> Autre…
          </Button>
          {#if advice.reasons.length > 1}
            <p class="fix-note">Qualité et taille tirent le CRF en sens inverse : la suggestion rapide suit la qualité.</p>
          {/if}
        {/if}
        {#if reencodeBlocked}<p class="fix-note">{reencodeBlocked}</p>{/if}

        {#if pickerOpen && !reencodePending}
          <div class="picker">
            <label class="picker-f picker-f--crf">
              <span class="picker-k">CRF <span class="picker-hint">(actuel {currentCrf})</span></span>
              <Field size="sm" mono class="w-18" type="number" min={CRF_MIN} max={CRF_MAX} step="1" inputmode="numeric" bind:value={pickCrf} />
            </label>
            <label class="picker-f">
              <span class="picker-k">Préréglage</span>
              <!-- style-allow : ComboBox pas encore créé (même choix que PresetsList) --><select class="picker-in" title={pickPresetTitle} bind:value={pickPresetId}>
                <option value="">Actuel du fichier</option>
                {#each presetChoices as p (p.id)}
                  <option value={p.id}>{p.label} — {presetSummary(p)}</option>
                {/each}
              </select>
            </label>
            <Button size="sm" variant="primary" onclick={askPicked} disabled={!pickChanges}
              title={pickChanges ? "Ré-encoder avec ces réglages" : "Aucun changement : modifiez le CRF ou le préréglage"}>
              Ré-encoder…
            </Button>
          </div>
        {/if}
      </div>
    {/if}

    </div>
    {/if}
    <!-- 4. Actions : copier / ouvrir ; la source (déplacer, corbeille) est repliée -->
    <div class="vpad flex flex-wrap items-center gap-1" role="group" aria-label="Actions sur le rapport">
      <Button size="sm" variant="secondary" onclick={copyReport} title="Copier le rapport en texte brut">
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier le rapport{/if}
      </Button>
      <Button size="sm" variant="secondary" onclick={reveal} disabled={!destination}
        title="Afficher le fichier encodé dans l'explorateur">
        <FolderOpen class="w-3 h-3" /> Ouvrir le dossier
      </Button>
    </div>
    {#if !sourceGone}
      <div class="vgap"></div>
      <DetailsFold title="Source : déplacer ou mettre à la corbeille">
        <div class="vpad flex flex-wrap items-center gap-1">
          {#if !pending}
            <Button size="sm" variant="secondary" onclick={() => (pending = "move")} disabled={!canLater}
              title={laterBlocked ?? `Déplacer la source vers « ${moveDir} » (sans réencoder)`}>
              <FolderInput class="w-3 h-3" /> Déplacer source
            </Button>
            <Button size="sm" variant="secondary" onclick={() => (pending = "trash")} disabled={!canLater}
              title={laterBlocked ?? "Mettre la source à la corbeille Windows (sans réencoder). Un fichier plus gros que la corbeille du disque, ou sur un disque réseau / amovible, peut être supprimé définitivement par Windows."}>
              <Trash2 class="w-3 h-3" /> Corbeille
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
  .vpad { padding: var(--sp-3) var(--sp-5) 0; }
  .vgap { height: var(--sp-3); }
  .vnote { padding: var(--sp-2) var(--sp-3); border: 1px solid var(--color-border); border-radius: var(--radius-sm); font-size: var(--fs-xs); color: var(--color-subtext); }
  .vnote--warn { color: var(--color-warning); border-color: color-mix(in srgb, var(--color-warning) 35%, var(--color-border)); background: color-mix(in srgb, var(--color-warning) 8%, transparent); }
  .hero { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: var(--radius-sm); border: 1px solid transparent; flex-wrap: wrap; }
  .hero--ok      { background: color-mix(in srgb, var(--color-success) 9%, transparent); border-color: color-mix(in srgb, var(--color-success) 26%, transparent); }
  .hero--warning { background: color-mix(in srgb, var(--color-warning) 10%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .hero--failed  { background: color-mix(in srgb, var(--color-danger) 9%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 26%, transparent); }
  .hero-icon { width: 20px; height: 20px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 700; flex-shrink: 0; }
  .hero--ok .hero-icon      { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 18%, transparent); }
  .hero--warning .hero-icon { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 18%, transparent); }
  .hero--failed .hero-icon  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 18%, transparent); }
  .hero-text { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 6px; flex: 1; min-width: 6rem; }
  .hero-text strong { font-size: var(--fs-xs); color: var(--color-text); }
  .hero-text span { font-size: var(--fs-2xs); color: var(--color-subtext); }

  .box { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 5px 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
  .box--fix { border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border)); background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface)); }
  .confirm-q { flex: 1 1 100%; margin: 0; font-size: var(--fs-xs); color: var(--color-text); }
  .fix-head { flex: 1 1 100%; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; font-size: var(--fs-xs); color: var(--color-text); }
  .fix-why { font-size: var(--fs-2xs); color: var(--color-subtext); }
  /* subtext (et non subtext2) : le fond de .box--fix est plus clair que --color-surface → subtext2 y tombe sous 4,5:1. */
  .fix-note { flex: 1 1 100%; margin: 0; font-size: var(--fs-2xs); color: var(--color-subtext); }

  .picker { flex: 1 1 100%; display: flex; flex-wrap: wrap; align-items: flex-end; gap: 6px; padding-top: 5px; border-top: 1px dashed var(--color-border); }
  .picker-f { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 10rem; }
  .picker-f--crf { flex: 0 0 auto; }
  .picker-k { font-size: var(--fs-2xs); color: var(--color-subtext); text-transform: uppercase; letter-spacing: 0.05em; }
  .picker-hint { text-transform: none; letter-spacing: 0; }
  .picker-in { padding: 2px 6px; border: 1px solid var(--color-border); border-radius: var(--radius-xs); background: var(--color-layer-2); color: var(--color-text); font-family: var(--font-mono), monospace; font-size: var(--fs-xs); width: 100%; min-width: 0; max-width: 100%; text-overflow: ellipsis; }
  /* Inspecteur > 520 px : CRF, préréglage et bouton tiennent sur une seule ligne (2 colonnes + action) ; en dessous, ils passent à la ligne. */
  @container inspector (min-width: 521px) {
    .picker { flex-wrap: nowrap; }
  }

  .sub { padding: 2px var(--sp-4); font-size: var(--fs-2xs); font-weight: 600; color: var(--color-text); background: color-mix(in srgb, var(--color-border) 30%, transparent); border-top: 1px solid var(--row-line); }
  .sub:first-child { border-top: none; }

  /* Ligne de fichier (multi) : pastille de statut + nom / synthèse. Un filet fin entre les lignes, comme KvRow. */
  :global(.frow) { height: auto; width: 100%; justify-content: flex-start; gap: var(--sp-3); border-radius: 0; padding: 3px var(--sp-4); }
  :global(.frow + .frow) { border-top: 1px solid var(--row-line); }
  .flead { width: 1.1em; flex-shrink: 0; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 700; text-align: center; }
  .flead--ok      { color: var(--color-success); }
  .flead--warning { color: var(--color-warning); }
  .flead--failed  { color: var(--color-danger); }
</style>
