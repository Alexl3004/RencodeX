<!--
  ApercuTab — onglet « Nom de sortie » de l’inspecteur (id historique « apercu »), placé juste après Infos : ce qui va ressortir
  de l'encodage, sans toucher au rendu vidéo, et les réglages qui décident du nom (titre TMDB, ID TMDB).
  Bloc « Titre & ID TMDB » (mono, multi, fantôme) : source du titre (fichier / TMDB exacte / TMDB proche) et option
  « ID TMDB dans le nom » ({tmdb-129}). Ces réglages sont GLOBAUX (les mêmes que Nommage) ; la logique de décision est
  dans #lib/stores/tmdbNaming et #lib/inspector/namingTmdbView.
  Mono (1 cible, maquettes L2-08 / L2-09) : bandeau « Ce nom existe déjà » en cas de collision ; « Nom de sortie » (lien
    « Paramètres de nommage »), source en rappel, nom complet dans un cadre, blocs du nom avec leur origine (nameTokens) ;
    puis Titre retenu, Source du titre, ID TMDB dans le nom, « Si la sortie existe » (collision), Dossier, Taille estimée ;
    alertes (disque, HDR → H.264, copie recommandée, pistes, erreur / ignoré) ; « Copier « source → sortie » » et
    « Renommer… ». Gardés en plus : l'essai d'encodage, le pire cas et la durée (infobulle de la taille).
  Multi (≥ 2) : résumé du lot (fichiers, taille source, sortie estimée, durée, renommés), alertes du lot,
    puis le tableau des renommages « source → sortie » avec les collisions mises en évidence.
    Clic sur une ligne → `inspector.focusSingle`. « Copier » = une ligne « source → sortie » par fichier.
  Estimations et contrôles : mêmes commandes que la barre du bas (estimate_batch, check_disk_space,
  check_output_collisions), anti-rebond, jamais bloquant. Logique de mise en forme : #lib/inspector/apercuModel.
  L'aperçu visuel avant / après d'un fichier terminé est dans le lecteur de l'inspecteur (comparaison source ↔ sortie et
  loupe) : voir #components/player/MediaPlayer.
-->
<script lang="ts">
  import { ArrowRight, Check, CircleAlert, Copy, Info, Pencil, SlidersHorizontal, TriangleAlert } from "@lucide/svelte";
  import { Badge, Button, Segmented, Select, Switch } from "#components/base";
  import ConfigRow from "./ConfigRow.svelte";
  import { nameTokens } from "#lib/inspector/nameTokens";
  import type { OutputExistsPolicy } from "#lib/stores/types";
  import ConfigSection from "./ConfigSection.svelte";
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
  const INDICATIVE_HINT = "Ordre de grandeur d'après le codec et le CQ : aucun fichier encodé avec ces réglages. Il sera remplacé par une estimation mesurée dès qu'il y aura assez d'historique.";
  const size = $derived.by(() => {
    if (!single) return null;
    if (single.status === "done" && single.result && single.result.status === "ok") {
      return describeActualSize(single.result.original_mb, single.result.encoded_mb);
    }
    return single.status === "ready" ? describeSize(single.size_mb, estimate) : null;
  });
  // Blocs du nom (maquette L2-08) : découpage indicatif du nom de sortie, avec l'origine de chaque bloc.
  const tokens = $derived(
    single?.output_name
      ? nameTokens(single.output_name, { seasonEpisode: single.cleaned?.season_episode, titleFromTmdb: singleSource?.state === "used", separator: encoder.tagSeparator })
      : [],
  );
  const EXISTS_OPTIONS: { value: OutputExistsPolicy; label: string }[] = [
    { value: "number", label: "Ajouter un suffixe (1)" },
    { value: "skip", label: "Ignorer le fichier" },
    { value: "overwrite", label: "Écraser" },
  ];
  const renameFile = () => window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "file-rename" }));
  const batch = $derived(summarizeBatch(files));
  const batchSize = $derived(multi && batch.readyCount > 0 ? describeSize(batch.readyMb, estimate) : null);

  // ── Alertes ─────────────────────────────────────────────────────────────
  function envOf(f: AppFile): TrackEnv {
    return {
      edits: encoder.trackEdits[f.path],
      audioLangOv: encoder.audioOverrides[f.path],
      subLangOv: encoder.subOverrides[f.path],
      audioSel: encoder.audioSelFor(f),
      subSel: encoder.subSelFor(f),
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
      <TriangleAlert class="ico shrink-0" /> {a.text}
    </Button>
  {:else}
    <div class="aalert aalert--{a.tone}">
      {#if a.tone === "info"}<Info class="ico-sm shrink-0" />{:else}<CircleAlert class="ico-sm shrink-0" />{/if}
      <span class="min-w-0">{a.text}</span>
    </div>
  {/if}
{/snippet}

{#snippet tmdbSection()}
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
          {#if singleSource.idLabel}<span class="font-mono text-subtext" title="Identifiant TMDB">{` · ${singleSource.idLabel}`}</span>{/if}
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

{#snippet nameActions(disabled: boolean)}
  <Button size="sm" variant="ghost" {disabled} onclick={copyRows} title="Copier « source → sortie »">
    {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Copier{/if}
  </Button>
  <Button size="sm" variant="ghost" {disabled} onclick={() => void windows.open({ id: "renaming-template" })} title="Paramètres de nommage">
    <SlidersHorizontal class="ico" /> Nommage
  </Button>
{/snippet}

{#if single}
  {@const issue = issues.get(single.path)}
  {@const dir = effectiveOutputDir(single, encoder.outputDir)}
  <div class="flex flex-col">
    {#if issue}
      <!-- Maquette L2-09 : la sortie existe déjà (ou porte le même nom qu'un autre fichier de la file). -->
      <div class="abanner abanner--{issue.outcome === 'blocked' ? 'err' : 'warn'}" role="status">
        <TriangleAlert class="ico abanner-ico" aria-hidden="true" />
        <div class="abanner-text">
          <span class="abanner-title">Ce nom existe déjà</span>
          <span class="abanner-sub">{issue.label}{dir ? ` · ${dir}` : ""}</span>
        </div>
      </div>
    {/if}

    <!-- 1. Nom de sortie : source en rappel, nom complet, blocs du nom et leur origine. -->
    <ConfigSection title="Nom de sortie" flush>
      {#snippet actions()}
        <Button variant="ghost" size="sm" class="alink" onclick={() => void windows.open({ id: "renaming-template" })}>Paramètres de nommage</Button>
      {/snippet}
      <span class="asrc" title={single.filename}>Source : <span class="select-text">{single.filename}</span></span>
      {#if single.output_name}
        <span class="aout select-text">{outputFileName(single)}</span>
      {:else}
        <span class="aout aout--pending">Calcul en cours…</span>
      {/if}
      {#if tokens.length > 0}
        <ul class="atokens" aria-label="Blocs du nom de sortie">
          {#each tokens as t, i (i)}
            <li class="atok" title={`${t.text} · ${t.origin}`}>
              <span class="atok-chip" class:atok-chip--warn={t.origin === "suffixe"}>{t.label}</span>
              <span class="atok-origin">{t.origin}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </ConfigSection>

    <!-- 2. Réglages du titre, collision, dossier, taille. -->
    <ConfigSection flush>
      {#if singleSource}
        <ConfigRow label="Titre retenu" title={singleSource.note ?? undefined}>
          <span class="arow-val" title={singleSource.state === "used" ? singleSource.title : "Nom du fichier"}>
            {singleSource.state === "used" ? singleSource.title : "Nom du fichier"}{#if singleSource.idLabel}<span class="text-subtext">{` · ${singleSource.idLabel}`}</span>{/if}
          </span>
        </ConfigRow>
      {/if}
      <ConfigRow label="Source du titre" title={sourceHint}>
        <Segmented options={sourceOptions} value={encoder.titleSource} label="Source du titre du nom de sortie" fill onchange={(v) => encoder.setTitleSource(v)} />
      </ConfigRow>
      <ConfigRow label="ID TMDB dans le nom" title="Ajoute {'{tmdb-129}'} au nom de sortie">
        <span class="aswitch"><Switch checked={encoder.tmdbIdInName} label="Ajouter l'ID TMDB au nom de sortie" onchange={(v) => encoder.setTmdbIdInName(v)} /></span>
      </ConfigRow>
      {#if encoder.titleSource !== "file" && !tmdbActive}
        <div class="aact">
          <Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>Activer la détection (clé TMDB)</Button>
        </div>
      {/if}
      {#if issue}
        <ConfigRow label="Si la sortie existe">
          <Select class="aselect" aria-label="Si la sortie existe déjà" value={encoder.onOutputExists} options={EXISTS_OPTIONS}
            onchange={(v) => encoder.setOnOutputExists(v)} />
        </ConfigRow>
      {/if}
      {#if dir}<ConfigRow label="Dossier" value={dir} />{/if}
      {#if size}
        <ConfigRow label={single.status === "done" ? "Taille obtenue" : "Taille estimée"}
          title={[size.worstLabel ? `Pire cas : ${size.worstLabel}` : "", size.timeLabel ? `Durée d'encodage ${size.timeLabel}` : "", size.indicative ? INDICATIVE_HINT : ""].filter(Boolean).join("\n") || undefined}>
          {#if size.outputLabel}
            {size.outputLabel}{#if size.deltaLabel} · {size.deltaLabel}{/if}{#if size.indicative}<span class="aind">· indicatif</span>{/if}
          {:else}<span class="text-subtext">Non estimable pour ce fichier</span>{/if}
        </ConfigRow>
      {:else if single.status !== "ready"}
        <ConfigRow label="Taille" value={formatSize(single.size_mb)} />
      {/if}
    </ConfigSection>

    <!-- 3. Alertes, seulement s'il y en a -->
    {#if monoAlerts.length > 0}
      <div class="alerts">
        {#each monoAlerts as a (a.id)}{@render alertLine(a)}{/each}
      </div>
    {/if}

    <!-- 4. Actions (maquette) -->
    <div class="aacts">
      <Button variant="secondary" onclick={copyRows} title="Copier « source → sortie »">
        {#if copied}<span class="swap-in"><Check class="ico" />Copié</span>{:else}<Copy class="ico" />Copier « source → sortie »{/if}
      </Button>
      <Button variant="ghost" class="aghost" onclick={renameFile} title="Renommer la sortie (fenêtre)"><Pencil class="ico" />Renommer…</Button>
    </div>

    <!-- Gardé (absent de la maquette) : essai d'encodage d'un extrait. -->
  </div>
{:else if multi}
  <div class="flex flex-col">
    <!-- Résumé du lot -->
    <ConfigSection title="Lot" flush>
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
    </ConfigSection>

    <ConfigSection title="Titre &amp; ID TMDB" flush>{@render tmdbSection()}</ConfigSection>

    <!-- Alertes du lot -->
    {#if multiAlerts.length > 0}
      <ConfigSection title="Alertes" aside={String(multiAlerts.length)} flush>
        <div class="alerts">
          {#each multiAlerts as a (a.id)}{@render alertLine(a)}{/each}
        </div>
      </ConfigSection>
    {/if}

    <!-- Tableau des renommages -->
    {#snippet lotActions()}
      <Button size="sm" variant="ghost" onclick={copyRows} title="Copier « source → sortie », un fichier par ligne">
        {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Copier{/if}
      </Button>
    {/snippet}
    <ConfigSection title="Renommages" aside={`${batch.renamedCount} sur ${batch.count}`} actions={lotActions} flush>
    <div class="flex flex-col gap-1 px-2">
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
              <ArrowRight class="ico shrink-0 text-subtext2 {r.renamed ? '' : 'opacity-40'}" />
              <span class="min-w-0 truncate {r.renamed ? 'text-text' : 'text-subtext'}" title={r.output}>{r.renamed ? r.output : "Nom inchangé"}</span>
            {/if}
            <span class="flex-1"></span>
            {#if r.issue}
              <Badge tone={r.issue.outcome === "blocked" ? "danger" : r.issue.outcome === "overwritten" ? "warn" : "muted"} title={r.issue.label}>
                <TriangleAlert class="ico" />
              </Badge>
            {/if}
          </span>
        </Button>
      {/each}
    </div>
    </ConfigSection>
  </div>
{:else if ghost}
  <!-- Même structure que le mono : verdict · source → sortie · taille · actions · réglages repliés. Rien d'actif. -->
  <div class="flex flex-col">
    {#snippet ghostActions()}{@render nameActions(true)}{/snippet}
    <ConfigSection title="Nom de sortie" aside="—" actions={ghostActions} flush>
      {@render row("Source", "—")}
      {@render row("Sortie", "—")}
      {@render row("Dossier", "—")}
    </ConfigSection>
    <ConfigSection title="Taille estimée" flush>
      {@render row("Source", "—")}
      {@render row("Sortie", "—")}
      {@render row("Durée", "—")}
    </ConfigSection>
    <DetailsFold title="Titre &amp; ID TMDB (réglages)">
      {@render tmdbSection()}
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
  .arow:last-child { border-bottom-color: transparent; }
  .alabel { flex: 0 0 var(--irow-label, 7rem); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Sortie (maquette L2-08) : source en rappel, nom dans un cadre (couche des groupes, liseré bas), blocs du nom en
     pastilles avec leur origine dessous. */
  :global(.btn.alink) { height: auto; min-height: 0; padding: 0; font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  :global(.btn.alink:hover) { background: transparent; color: var(--color-text); text-decoration: underline; }
  .atokens { display: flex; flex-wrap: wrap; gap: var(--sp-4) var(--sp-3); margin: 0; padding: var(--sp-5) var(--sp-6) var(--sp-2); list-style: none; }
  .atok { display: flex; flex-direction: column; align-items: center; gap: var(--sp-1); }
  .atok-chip { padding: var(--sp-1) var(--sp-4); border-radius: var(--r-ctl); background: var(--color-layer-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .atok-chip--warn { color: var(--color-warning); }
  .atok-origin { font-size: var(--fs-xs); color: var(--color-subtext); }
  .arow-val { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .aswitch { display: flex; justify-content: flex-end; }
  /* Libellé long (« ID TMDB dans le nom ») : sur une ligne, l'interrupteur reste à droite. */
  :global(.irow:has(.aswitch) .ilabel) { flex-basis: auto; white-space: nowrap; }
  .aind { margin-left: var(--sp-5); color: var(--color-subtext); }
  .aact { padding: var(--sp-2) var(--sp-6); }
  :global(.aselect) { width: 100%; min-width: 0; }
  :global(.irow:has(.aselect, .seg)) { align-items: center; padding-block: var(--sp-2); }
  .aacts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); padding: var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .aacts :global(.btn.aghost) { color: var(--color-subtext); }
  .abanner { display: flex; gap: var(--sp-5); margin: var(--sp-6) var(--sp-6) 0; padding: var(--sp-5); border-radius: var(--r-ctl); background: var(--tint-warning); }
  .abanner--err { background: var(--tint-danger); }
  .abanner :global(.abanner-ico) { flex: none; margin-top: var(--sp-1); color: var(--color-warning); }
  .abanner--err :global(.abanner-ico) { color: var(--color-danger); }
  .abanner-text { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .abanner-title { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .abanner-sub { font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  /* Sortie (fichier seul) : blocs séparés par un filet, titre discret à gauche, actions à droite. */
  .ablock { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); min-width: 0; }
  .ahead { display: flex; align-items: center; gap: var(--sp-2); min-height: var(--ctl-h-sm); }
  .atitle { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .aout {
    margin: var(--sp-5) var(--sp-6) 0; padding: var(--sp-4) var(--sp-4); border-radius: var(--r-ctl);
    background: var(--color-layer-2);
    font-size: var(--fs-body-lg); line-height: 1.43; color: var(--color-text); overflow-wrap: anywhere;
  }
  .aout--pending { color: var(--color-subtext); }
  .acrumb { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); min-width: 0; }
  .acrumb-part { color: var(--color-text); overflow-wrap: anywhere; }
  .asrc { display: block; padding: 0 var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  /* Barres : piste neutre, source en gris, sortie en accent de surface ; le pire cas prolonge la sortie, atténué. */
  .acmp { display: grid; grid-template-columns: 4rem minmax(0, 1fr) auto; align-items: center; column-gap: var(--sp-4); row-gap: var(--sp-3); }
  .acmp-k { font-size: var(--fs-xs); color: var(--color-subtext); }
  .acmp-v { font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; text-align: right; }
  .abar { position: relative; height: 8px; border-radius: 2px; background: var(--color-track); overflow: hidden; }
  .abar-fill { position: absolute; inset: 0 auto 0 0; border-radius: 2px; }
  .abar-fill--src { background: var(--color-subtext2); }
  .abar-fill--out { background: var(--color-accent-fill); }
  .abar-fill--worst { background: var(--color-accent-fill); opacity: 0.35; }
  .alerts { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .aalert { display: inline-flex; align-items: flex-start; gap: 6px; font-size: var(--fs-xs); line-height: 1.5; }
  .aalert :global(svg) { margin-top: 3px; }
  .aalert--error { color: var(--color-danger); }
  .aalert--warn { color: var(--color-warning); }
  .aalert--info { color: var(--color-subtext); }
</style>
