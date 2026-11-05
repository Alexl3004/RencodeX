<!--
  ApercuTab — onglet « Nom de sortie » de l’inspecteur (id historique « apercu »), placé juste après Infos : ce qui va ressortir
  de l'encodage, sans toucher au rendu vidéo, et les réglages qui décident du nom (titre TMDB, ID TMDB).
  Bloc « Titre & ID TMDB » (mono, multi, fantôme) : source du titre (fichier / TMDB exacte / TMDB proche) et option
  « ID TMDB dans le nom » ({tmdb-129}). Ces réglages sont GLOBAUX (les mêmes que Nommage) ; la logique de décision est
  dans #lib/stores/tmdbNaming et #lib/inspector/namingTmdbView.
  Mono (1 cible) : nom de sortie (source → sortie, dossier, collision éventuelle), taille estimée avec variation
    en % (ou taille réelle si le fichier est terminé), durée estimée, alertes (disque, HDR → H.264, copie
    recommandée, avertissements de pistes, erreur / ignoré). Une alerte de pistes ouvre l'onglet Pistes.
  Multi (≥ 2) : résumé du lot (fichiers, taille source, sortie estimée, durée, renommés), alertes du lot,
    puis le tableau des renommages « source → sortie » avec les collisions mises en évidence.
    Clic sur une ligne → `inspector.focusSingle`. « Copier » = une ligne « source → sortie » par fichier.
  Estimations et contrôles : mêmes commandes que la barre du bas (estimate_batch, check_disk_space,
  check_output_collisions), anti-rebond, jamais bloquant. Logique de mise en forme : #lib/inspector/apercuModel.
  Reste à faire plus tard : aperçu visuel (vignette, avant / après) — voir ThumbnailModal.
-->
<script lang="ts">
  import { ArrowRight, Check, CircleAlert, Copy, Info, TriangleAlert } from "@lucide/svelte";
  import { Badge, Button, Segmented, Switch } from "#components/base";
  import VerdictStrip from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import ColsGrid from "./ColsGrid.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { TITLE_SOURCE_CHOICES } from "#lib/stores/tmdbNaming";
  import { countTmdbTitles, namingSourceView } from "#lib/inspector/namingTmdbView";
  import { langName } from "#lib/stores/naming";
  import { computeCopyAlert, NO_COPY_HINT } from "#lib/stores/files/copyHint";
  import { getStatusLabel, getStatusTone } from "#lib/fileTable/statusView";
  import {
    estimateBatch, fetchDiskReport, formatApproxDuration,
    type BatchEstimate, type DiskCheckReport, type EstimateJobInput,
  } from "#lib/stores/encoding/diskSpace";
  import { fetchCollisions } from "#lib/stores/encoding/preflightCheck";
  import { buildPreflight, type OutputCollisionReport } from "#lib/stores/encoding/preflight";
  import { buildTrackContext, derivePistesViews, type TrackEnv } from "#lib/inspector/pistesContext";
  import { copyWarningMessage } from "#lib/inspector/infosModel";
  import type { AppFile, EncodeJob } from "#lib/stores/types";
  import { formatSize } from "#lib/utils";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import {
    countOutcomes, describeActualSize, describeSize, localDuplicates, nameIssues,
    outputFileName, renameRows, renameRowsToText, sortAlerts, summarizeBatch,
    type ApercuAlert,
  } from "#lib/inspector/apercuModel";

  // `ghost` : aucune cible → même structure que le mono (verdict, source → sortie, taille, actions, réglages repliés), valeurs « — », rien d'actif.
  let { ghost = false }: { ghost?: boolean } = $props();

  // ── Cibles ──────────────────────────────────────────────────────────────
  const files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  const readyFiles = $derived(files.filter((f) => f.status === "ready"));
  const single = $derived(files.length === 1 ? files[0] : null);
  const multi = $derived(files.length > 1);

  // ── Estimation + contrôles (anti-rebond, ignorés si erreur ou si un encodage tourne) ──
  let estimate = $state<BatchEstimate | null>(null);
  let disk = $state<DiskCheckReport | null>(null);
  let collisions = $state<OutputCollisionReport[] | null>(null);
  let jobs = $state.raw<EncodeJob[]>([]);
  let seq = 0;

  $effect(() => {
    const busy = encoder.encoding;
    const paths = readyFiles.map((f) => f.path);
    const mine = ++seq;
    let built: EncodeJob[] = [];
    let inputs: EstimateJobInput[] = [];
    if (!busy && paths.length > 0) {
      try { built = encoder.previewJobs(paths); } catch { built = []; } // un aperçu ne doit jamais casser l'écran
      // Réglages effectifs de chaque fichier (préréglage propre ou global) : lus ici = abonnement.
      inputs = readyFiles.map((f) => {
        const s = encoder.settingsFor(f.preset_id);
        return {
          size_mb: f.size_mb, video_mode: s.videoMode, crf: s.crf, preset: s.preset ?? "p5",
          video_codec: s.videoCodec, duration_secs: f.duration_secs,
        };
      });
    }
    jobs = built;
    if (built.length === 0) {
      estimate = null; disk = null; collisions = null;
      return;
    }
    const timer = setTimeout(async () => {
      const [e, d, c] = await Promise.all([estimateBatch(inputs), fetchDiskReport(built), fetchCollisions(built)]);
      if (mine !== seq) return;
      estimate = e; disk = d; collisions = c;
    }, 300);
    return () => clearTimeout(timer);
  });

  // ── Noms de sortie / collisions ─────────────────────────────────────────
  const duplicates = $derived(localDuplicates(encoder.files));
  const outputPaths = $derived(new Map(jobs.map((j) => [j.input_path, j.output_path] as const)));
  const issues = $derived(
    nameIssues(files.map((f) => f.path), { duplicates, collisions, outputPaths, policy: encoder.onOutputExists }),
  );
  const rows = $derived(renameRows(files, issues));
  const outcomes = $derived(countOutcomes(issues));

  // ── Titre & ID TMDB ─────────────────────────────────────────────────────
  const sourceOptions = TITLE_SOURCE_CHOICES.map((c) => ({
    id: c.value,
    label: c.value === "file" ? "Fichier" : c.value === "tmdb_exact" ? "TMDB exacte" : "TMDB proche",
  }));
  const sourceHint = $derived(TITLE_SOURCE_CHOICES.find((c) => c.value === encoder.titleSource)?.hint ?? "");
  const tmdbActive = $derived(detectionSettings.active);
  const singleSource = $derived(single ? namingSourceView(single, encoder.titleSource, tmdbActive) : null);
  const tmdbTitleCount = $derived(multi ? countTmdbTitles(files, encoder.titleSource, tmdbActive) : 0);

  // ── Taille ──────────────────────────────────────────────────────────────
  const INDICATIVE_HINT = "Ordre de grandeur d'après le codec et le CRF : aucun fichier encodé avec ces réglages. Il sera remplacé par une estimation mesurée dès qu'il y aura assez d'historique.";
  const size = $derived.by(() => {
    if (!single) return null;
    if (single.status === "done" && single.result && single.result.status === "ok") {
      return describeActualSize(single.result.original_mb, single.result.encoded_mb);
    }
    return single.status === "ready" ? describeSize(single.size_mb, estimate) : null;
  });
  const batch = $derived(summarizeBatch(files));
  const batchSize = $derived(multi && batch.readyCount > 0 ? describeSize(batch.readyMb, estimate) : null);

  // ── Alertes ─────────────────────────────────────────────────────────────
  function envOf(f: AppFile): TrackEnv {
    return {
      edits: encoder.trackEdits[f.path],
      audioLangOv: encoder.audioOverrides[f.path],
      subLangOv: encoder.subOverrides[f.path],
      audioSel: encoder.fileSelAudio.get(f.path) ?? encoder.selAudio,
      subSel: encoder.fileSelSubs.get(f.path) ?? encoder.selSubs,
      settings: encoder.settingsFor(f.preset_id),
      subtitleCodecRules: encoder.subtitleCodecRules,
      langLabel: langName,
    };
  }

  /** Alertes propres à UN fichier : pistes, copie recommandée, erreur, ignoré. */
  function fileAlerts(f: AppFile): ApercuAlert[] {
    const out: ApercuAlert[] = [];
    if (f.status === "error") out.push({ id: "error", tone: "error", text: "Le dernier encodage a échoué" });
    if (f.status === "skipped" && f.skip_reason) out.push({ id: "skipped", tone: "info", text: f.skip_reason });
    if (f.status !== "ready") return out;

    const settings = encoder.settingsFor(f.preset_id);
    const alert = appearance.codecAlert.infoBanner ? computeCopyAlert(f, appearance.codecAlert, settings.videoCodec) : NO_COPY_HINT;
    if (alert.codec && alert.suggest && settings.videoMode !== "copy") {
      out.push({
        id: "copy", tone: "warn", text: copyWarningMessage(alert.codec as string, settings.videoCodec),
        trackIndex: f.streams.find((s) => s.codec_type === "video")?.index ?? null,
      });
    }
    try {
      const { model } = derivePistesViews(buildTrackContext(f, envOf(f)));
      for (const w of [...model.warnings.audio, ...model.warnings.subtitle]) {
        out.push({ id: `trk-${w.code}-${w.indexes.join(".")}`, tone: "warn", text: w.message, trackIndex: w.indexes[0] ?? null });
      }
    } catch {
      // modèle de pistes indisponible (fichier incomplet) : pas d'alerte de pistes
    }
    return out;
  }

  /** Alertes du lot sans rapport avec un fichier précis : disque, sources illisibles, HDR → H.264. */
  const batchAlerts = $derived.by<ApercuAlert[]>(() => {
    if (jobs.length === 0) return [];
    const report = buildPreflight({ disk, collisions: null, jobs, policy: encoder.onOutputExists });
    return report.items.map((i) => ({
      id: i.id, tone: i.severity, text: i.lines.length > 0 && jobs.length === 1 ? `${i.title} — ${i.lines[0]}` : i.title,
    }));
  });

  const perFile = $derived(new Map(files.map((f) => [f.path, fileAlerts(f)] as const)));
  const monoAlerts = $derived(single ? sortAlerts([...batchAlerts, ...(perFile.get(single.path) ?? [])]) : []);

  const multiAlerts = $derived.by<ApercuAlert[]>(() => {
    const out: ApercuAlert[] = [...batchAlerts];
    const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);
    if (outcomes.blocked > 0) out.push({ id: "n-blocked", tone: "error", text: `${outcomes.blocked} ${plural(outcomes.blocked, "fichier ne sera pas encodé", "fichiers ne seront pas encodés")} (collision de nom)` });
    if (outcomes.overwritten > 0) out.push({ id: "n-over", tone: "warn", text: `${outcomes.overwritten} ${plural(outcomes.overwritten, "fichier existant sera écrasé", "fichiers existants seront écrasés")}` });
    if (outcomes.renamed > 0) out.push({ id: "n-ren", tone: "info", text: `${outcomes.renamed} ${plural(outcomes.renamed, "sortie sera numérotée", "sorties seront numérotées")}` });
    let withTrackWarn = 0;
    for (const list of perFile.values()) if (list.some((a) => a.tone === "warn")) withTrackWarn++;
    if (withTrackWarn > 0) out.push({ id: "n-warn", tone: "warn", text: `${withTrackWarn} ${plural(withTrackWarn, "fichier avec un avertissement", "fichiers avec des avertissements")}`, trackIndex: null });
    const errs = files.filter((f) => f.status === "error").length;
    if (errs > 0) out.push({ id: "n-err", tone: "error", text: `${errs} ${plural(errs, "fichier en erreur", "fichiers en erreur")}` });
    return sortAlerts(out);
  });

  // ── Copie du tableau ────────────────────────────────────────────────────
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  async function copyRows() {
    try {
      await navigator.clipboard.writeText(renameRowsToText(rows));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement (comme ailleurs dans l'app)
    }
  }

  type BadgeTone = "default" | "on" | "off" | "muted" | "success" | "warn" | "danger";
  const statusOf = (f: AppFile): { label: string; tone: BadgeTone } => {
    const t = getStatusTone(f.status, encoder.paused, false);
    return { label: getStatusLabel(f.status, encoder.paused, false), tone: (t === "accent" ? "on" : t) as BadgeTone };
  };
</script>

{#snippet row(label: string, value: string, title?: string)}
  <div class="arow" {title}>
    <span class="alabel">{label}</span>
    <span class="min-w-0 break-all text-body select-text" class:text-text={!ghost} class:text-subtext2={ghost}>{value}</span>
  </div>
{/snippet}

{#snippet alertLine(a: ApercuAlert)}
  {#if a.trackIndex !== undefined}
    <Button
      variant="warn" size="sm" class="h-auto self-start py-1 text-left whitespace-normal"
      title="Afficher dans l'onglet Pistes"
      onclick={() => inspector.showTracks(a.trackIndex ?? null)}
    >
      <TriangleAlert class="w-3 h-3 shrink-0" /> {a.text}
    </Button>
  {:else}
    <div class="aalert aalert--{a.tone}">
      {#if a.tone === "info"}<Info class="w-3 h-3 shrink-0" />{:else}<CircleAlert class="w-3 h-3 shrink-0" />{/if}
      <span class="min-w-0">{a.text}</span>
    </div>
  {/if}
{/snippet}

{#snippet sizeRows(s: NonNullable<typeof size>, sourceLabel: string)}
  {@render row(sourceLabel, s.sourceLabel)}
  <div class="arow">
    <span class="alabel">Sortie</span>
    {#if s.outputLabel}
      <span class="flex min-w-0 flex-wrap items-center gap-2 text-text text-body">
        <span>{s.outputLabel}</span>
        {#if s.deltaLabel}<Badge tone={s.smaller ? "success" : "warn"}>{s.deltaLabel}</Badge>{/if}
        {#if s.worstLabel}<span class="text-meta text-subtext">({s.worstLabel})</span>{/if}
        {#if s.indicative}<span class="text-meta text-subtext" title={INDICATIVE_HINT}>· indicatif</span>{/if}
      </span>
    {:else}
      <span class="text-subtext text-body" title="Taille non estimable pour ce fichier">Estimation indisponible</span>
    {/if}
  </div>
  {#if s.timeLabel}{@render row("Durée", s.timeLabel, "Durée d'encodage estimée")}{/if}
{/snippet}

{#snippet tmdbSection(head: boolean = true)}
  {#if head}<div class="asec">Titre &amp; ID TMDB</div>{/if}
  <div class="arow" title={sourceHint}>
    <span class="alabel">Titre</span>
    <Segmented
      options={sourceOptions} value={encoder.titleSource} label="Source du titre du nom de sortie"
      disabled={ghost} onchange={(v) => encoder.setTitleSource(v)}
    />
  </div>
  <div class="arow">
    <span class="alabel">ID TMDB</span>
    <span class="flex min-w-0 items-center gap-2 text-body text-text">
      <Switch
        checked={encoder.tmdbIdInName} label="Ajouter l'ID TMDB au nom de sortie"
        disabled={ghost} onchange={(v) => encoder.setTmdbIdInName(v)}
      />
      <span class="font-mono text-meta text-subtext">{"{tmdb-129}"}</span>
    </span>
  </div>
  {#if singleSource}
    <div class="arow">
      <span class="alabel">Titre retenu</span>
      <span class="flex min-w-0 flex-col gap-1">
        <span class="break-all text-body select-text text-text">
          {#if singleSource.state === "used"}{singleSource.title}{:else}Nom du fichier{/if}
          {#if singleSource.idLabel}<span class="font-mono text-subtext" title="Identifiant TMDB"> · {singleSource.idLabel}</span>{/if}
        </span>
        {#if singleSource.note}<span class="text-meta text-subtext">{singleSource.note}</span>{/if}
      </span>
    </div>
  {:else if multi && encoder.titleSource !== "file"}
    <div class="arow">
      <span class="alabel">Titre retenu</span>
      <span class="text-body text-text">
        {tmdbActive ? `${tmdbTitleCount} sur ${files.length} depuis TMDB` : "Détection distante désactivée"}
      </span>
    </div>
  {/if}
  {#if !ghost && encoder.titleSource !== "file" && !tmdbActive}
    <div class="arow">
      <span class="alabel"></span>
      <Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>
        Activer la détection (clé TMDB)
      </Button>
    </div>
  {/if}
{/snippet}

{#if single}
  {@const issue = issues.get(single.path)}
  {@const titleVerdict = singleSource?.state === "used" ? (sourceOptions.find((o) => o.id === encoder.titleSource)?.label ?? "TMDB") : "Fichier"}
  <div class="flex flex-col">
    <!-- 1. Verdict -->
    <VerdictStrip items={[
      { label: "Titre", value: titleVerdict, title: sourceHint },
      { label: "ID dans le nom", value: encoder.tmdbIdInName ? "Activé" : "Désactivé", tone: encoder.tmdbIdInName ? "default" : "muted" },
      {
        label: "Collision",
        value: !issue ? "Aucune" : issue.outcome === "blocked" ? "Bloquée" : issue.outcome === "overwritten" ? "Écrasement" : "Numérotée",
        tone: !issue ? "muted" : issue.outcome === "blocked" ? "danger" : issue.outcome === "overwritten" ? "warn" : "default",
      },
    ]} />

    <!-- 2. Contenu : source → sortie, dossier, puis taille -->
    {@render row("Source", single.filename)}
    <div class="arow">
      <span class="alabel">Sortie</span>
      {#if single.output_name}
        <span class="flex min-w-0 flex-col gap-1">
          <span class="break-all text-text text-body font-medium select-text">{outputFileName(single)}</span>
          <span class="flex flex-wrap items-center gap-2 text-meta text-subtext">
            {#if rows[0]?.renamed}<Badge tone="muted">Renommé</Badge>{:else}<Badge tone="muted">Nom inchangé</Badge>{/if}
            {#if statusOf(single).label}<Badge pill tone={statusOf(single).tone}>{statusOf(single).label}</Badge>{/if}
          </span>
        </span>
      {:else}
        <span class="text-subtext text-body">Calcul en cours…</span>
      {/if}
    </div>
    {#if effectiveOutputDir(single, encoder.outputDir)}{@render row("Dossier", effectiveOutputDir(single, encoder.outputDir))}{/if}
    {#if size}
      <div class="asec">{single.status === "done" ? "Taille obtenue" : "Taille estimée"}</div>
      <ColsGrid from="md">{@render sizeRows(size, single.status === "done" ? "Avant" : "Source")}</ColsGrid>
    {:else if single.status !== "ready"}
      <div class="asec">Taille</div>
      {@render row("Source", formatSize(single.size_mb))}
    {/if}

    <!-- 3. États : collision + alertes, seulement s'il y en a -->
    {#if issue || monoAlerts.length > 0}
      <div class="alerts">
        {#if issue}{@render alertLine({ id: "issue", tone: issue.outcome === "blocked" ? "error" : issue.outcome === "overwritten" ? "warn" : "info", text: issue.label })}{/if}
        {#each monoAlerts as a (a.id)}{@render alertLine(a)}{/each}
      </div>
    {/if}

    <!-- 4. Actions -->
    <div class="nact">
      <Button size="sm" variant="secondary" onclick={copyRows} title="Copier « source → sortie »">
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier source → sortie{/if}
      </Button>
      <Button size="sm" variant="ghost" onclick={() => void windows.open({ id: "renaming-template" })}>
        Paramètres de nommage
      </Button>
    </div>

    <!-- 5. Réglages du titre, repliés -->
    <DetailsFold title="Titre &amp; ID TMDB (réglages)">
      {@render tmdbSection(false)}
    </DetailsFold>
  </div>
{:else if multi}
  <div class="flex flex-col">
    <!-- Résumé du lot -->
    <div class="asec">Lot</div>
    <ColsGrid from="md">
    {@render row(
      "Fichiers",
      `${batch.count}${batch.otherCount > 0 ? ` (${batch.readyCount} prêt${batch.readyCount > 1 ? "s" : ""}, ${batch.otherCount} déjà traité${batch.otherCount > 1 ? "s" : ""} ou en cours)` : ""}`,
    )}
    {@render row("Taille source", formatSize(batch.totalMb))}
    {#if batch.totalDurationSecs > 0}{@render row("Durée vidéo", formatApproxDuration(batch.totalDurationSecs))}{/if}
    {#if batchSize}
      <div class="arow">
        <span class="alabel">Sortie</span>
        {#if batchSize.outputLabel}
          <span class="flex min-w-0 flex-wrap items-center gap-2 text-text text-body">
            <span>{batchSize.outputLabel}</span>
            {#if batchSize.deltaLabel}<Badge tone={batchSize.smaller ? "success" : "warn"}>{batchSize.deltaLabel}</Badge>{/if}
            {#if batchSize.worstLabel}<span class="text-meta text-subtext">({batchSize.worstLabel})</span>{/if}
            {#if batchSize.indicative}<span class="text-meta text-subtext" title={INDICATIVE_HINT}>· indicatif</span>{/if}
          </span>
        {:else}
          <span class="text-subtext text-body" title="Taille non estimable pour ce lot">Estimation indisponible</span>
        {/if}
      </div>
      {#if batchSize.timeLabel}{@render row("Durée d'encodage", batchSize.timeLabel, "Durée d'encodage estimée du lot")}{/if}
    {/if}
    {@render row("Renommés", `${batch.renamedCount} sur ${batch.count}`)}
    </ColsGrid>

    {@render tmdbSection()}

    <!-- Alertes du lot -->
    {#if multiAlerts.length > 0}
      <div class="asec">Alertes</div>
      <div class="alerts">
        {#each multiAlerts as a (a.id)}{@render alertLine(a)}{/each}
      </div>
    {/if}

    <!-- Tableau des renommages -->
    <div class="asec asec--bar">
      <span>Renommages</span>
      <Button size="sm" variant="secondary" onclick={copyRows} title="Copier « source → sortie », un fichier par ligne">
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
      </Button>
    </div>
    <div class="flex flex-col gap-1 p-2">
      {#each rows as r (r.path)}
        <Button
          variant="ghost" size="sm"
          class="h-auto w-full flex-col items-stretch gap-0 py-1 text-left"
          title="Inspecter ce fichier seul"
          onclick={() => inspector.focusSingle(r.path)}
        >
          <span class="truncate text-meta text-subtext {r.renamed ? 'line-through' : ''}" title={r.source}>{r.source}</span>
          <span class="flex min-w-0 items-center gap-1 text-body">
            {#if r.pending}
              <span class="text-subtext">Calcul en cours…</span>
            {:else}
              <ArrowRight class="w-3 h-3 shrink-0 text-subtext2 {r.renamed ? '' : 'opacity-40'}" />
              <span class="min-w-0 truncate {r.renamed ? 'text-text' : 'text-subtext'}" title={r.output}>{r.renamed ? r.output : "Nom inchangé"}</span>
            {/if}
            <span class="flex-1"></span>
            {#if r.issue}
              <Badge tone={r.issue.outcome === "blocked" ? "danger" : r.issue.outcome === "overwritten" ? "warn" : "muted"} title={r.issue.label}>
                <TriangleAlert class="w-3 h-3" />
              </Badge>
            {/if}
          </span>
        </Button>
      {/each}
    </div>
  </div>
{:else if ghost}
  <!-- Même structure que le mono : verdict · source → sortie · taille · actions · réglages repliés. Rien d'actif. -->
  <div class="flex flex-col">
    <VerdictStrip items={[
      { label: "Titre", value: "—", tone: "muted" },
      { label: "ID dans le nom", value: "—", tone: "muted" },
      { label: "Collision", value: "—", tone: "muted" },
    ]} />
    {@render row("Source", "—")}
    {@render row("Sortie", "—")}
    {@render row("Dossier", "—")}
    <div class="asec">Taille estimée</div>
    {@render row("Source", "—")}
    {@render row("Sortie", "—")}
    {@render row("Durée", "—")}
    <div class="nact">
      <Button size="sm" variant="secondary" disabled><Copy class="w-3 h-3" /> Copier source → sortie</Button>
      <Button size="sm" variant="ghost" disabled>Paramètres de nommage</Button>
    </div>
    <DetailsFold title="Titre &amp; ID TMDB (réglages)">
      {@render tmdbSection(false)}
    </DetailsFold>
  </div>
{/if}

<style>
  /* Largeur : sous 520 px d'inspecteur une colonne ; au-delà, les paires libellé / valeur courtes (lot, tailles) passent sur
     2 colonnes (ColsGrid). Les libellés peuvent revenir à la ligne, jamais déborder. */
  /* Mêmes gabarits qu'Infos : lignes à filet fin, étiquette à gauche ; titres de section discrets. */
  .arow {
    display: flex; align-items: baseline; gap: var(--sp-5); min-width: 0;
    padding: var(--sp-3) var(--sp-5);
    border-bottom: 1px solid var(--row-line);
  }
  .alabel { flex: 0 0 6rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  .asec {
    padding: var(--sp-4) var(--sp-5) var(--sp-2);
    font-size: var(--fs-xs); font-weight: 600; letter-spacing: 0.02em; color: var(--color-subtext2);
    border-bottom: 1px solid var(--color-border);
  }
  .asec--bar { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); border-top: 1px solid var(--color-border); margin-top: var(--sp-3); }
  .nact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); }
  .alerts { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); }
  .aalert { display: inline-flex; align-items: flex-start; gap: 6px; font-size: var(--fs-xs); line-height: 1.5; }
  .aalert :global(svg) { margin-top: 3px; }
  .aalert--error { color: var(--color-danger); }
  .aalert--warn { color: var(--color-warning); }
  .aalert--info { color: var(--color-subtext); }
</style>
