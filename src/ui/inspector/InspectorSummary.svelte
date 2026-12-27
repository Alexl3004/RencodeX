<!--
  InspectorSummary — résumé de l'inspecteur : des aperçus, pas des liens (la navigation vers les onglets passe par le
  rail d'InspectorPanel). Trois valeurs se modifient sur place, avec les mêmes actions qu'ailleurs :
  · Type : sélecteur « Auto (détecté) » + types (`encoder.setContentKind` + `setAnimation`, comme Configuration) ;
  · Préréglage : sélecteur, nom du préréglage seulement (`encoder.setFilePreset`) ;
  · Nom de sortie (fichier unique) : champ multiligne, extension fixe à côté ; Entrée ou sortie du champ = valider,
    Échap = annuler (`encoder.renameFile`, comme le renommage du tableau ; verrouillé pendant l'encodage et une fois
    terminé : `isNameLocked`).
  Le reste est en lecture seule.
  En tête (fichier unique analysé, maquette L2-01) : titre de l'œuvre (TMDB s'il est connu) sur deux lignes au plus,
  « 2024 · S01E22 · Série TMDB · VO japonaise », puis grille des faits du fichier. L'affiche est dans la Détection.
  Puis deux sections compactes de la grammaire des onglets (ConfigSection / ConfigRow) : Réglages (type, origine de
  la détection si le bloc d'infos ne la montre pas déjà, préréglage, nom, dossier, vérification) et Pistes conservées
  (une ligne par piste audio / sous-titre : langue, codec de sortie, drapeaux ; exclues en atténué). Le détail des
  réglages d'encodage du préréglage est dans Avancé › Configuration. Multi-sélection : valeurs agrégées (« Mixte »,
  « fre ×3 »). Sources : mêmes fonctions que les onglets (vues de pistes de l'onglet Pistes, origine de la détection).
  Destination (fichier unique) : si le tri en bibliothèque range le fichier, la ligne devient « Bibliothèque » avec le
  dossier calculé par Rust (`preview_library_path`, comme l'onglet Configuration) ; sinon le dossier de sortie. Comme
  dans la revue avant encodage : indicateur « existe » / « nouveau » (`dirs_exist`), Ctrl+clic ouvre le dossier,
  double-clic le crée d'abord s'il n'existe pas encore.
  Ordre et libellés : #lib/inspector/inspectorSummary.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Folder, FolderPlus, Settings2 } from "@lucide/svelte";
  import { Button, Field, FolderLink, Select } from "#components/base";
  import { revealPath } from "#lib/revealPath";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { libraryJobFor } from "#lib/stores/encoding/librarySort";
  import type { LibraryPreview } from "#lib/stores/types";
  import { isNameLocked } from "#lib/stores/files/outputName";
  import { isProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import type { AppFile } from "#lib/stores/types";
  import { fileFacts, infoBlock, langCounts, summarySections, voAdjective } from "#lib/inspector/inspectorSummary";
  import { encodeSummary } from "#lib/stores/encoding/profileRecap";
  import { outputTrackViews } from "#lib/inspector/outputTrackViews";
  import { detectionMarker } from "#lib/fileTable/rowSignals";
  import { frNum, formatSize } from "#lib/utils";
  import { audioCodecLabel } from "#lib/fileTable/rowModel";
  import { copyOnDblClick } from "#lib/actions/copyOnDblClick";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { CUSTOM_LABEL, CUSTOM_PRESET } from "#lib/stores/encoding/filePreset";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { fileTechLine } from "#lib/fileTable/techLine";
  import { splitMiddle } from "#lib/fileTable/middleTrim";
  import { activeLangs, effectiveLangs } from "#lib/fileTable/langs";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { filePresetCell, presetCodecBadge, presetSummary } from "#lib/stores/encoding/filePreset";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { VERIFY_STATUS_LABEL } from "#lib/stores/encoding/verify";
  import { langName } from "#lib/stores/naming";
  import ConfigSection from "./ConfigSection.svelte";
  import PlanChanges from "./PlanChanges.svelte";
  import ResultReport from "./ResultReport.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { Segmented } from "#components/base";
  import { nameTokens } from "#lib/inspector/nameTokens";
  import { TITLE_SOURCE_CHOICES } from "#lib/stores/tmdbNaming";
  import { namingSourceView } from "#lib/inspector/namingTmdbView";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";

  let { files, detectionVisible, showInfo = true, fiche = false }: {
    /** Fichiers ciblés (1 = résumé du fichier, plusieurs = valeurs agrégées). */
    files: AppFile[];
    detectionVisible: boolean;
    /** Bloc d'infos (affiche, titre, faits) : masqué dans la fiche détaillée, qui l'a déjà dans son en-tête. */
    showInfo?: boolean;
    /** Case « Sortie » de la fiche détaillée : ni bloc d'infos, ni « Ce qui va changer », ni pistes conservées (la fiche
     *  les montre ailleurs) ; sous le nom de sortie, ses blocs (origine de chaque bloc) et la source du titre. */
    fiche?: boolean;
  } = $props();

  const single = $derived(files.length === 1 ? files[0] : null);
  // Fiche : blocs du nom et source du titre (mêmes calculs que l'onglet Nom de sortie).
  const sourceOptions = TITLE_SOURCE_CHOICES.map((c) => ({
    id: c.value,
    label: c.value === "file" ? "Fichier" : c.value === "tmdb_exact" ? "TMDB exacte" : "TMDB proche",
  }));
  const tokens = $derived.by(() => {
    if (!fiche || !single?.output_name) return [];
    const src = namingSourceView(single, encoder.titleSource, detectionSettings.active);
    return nameTokens(single.output_name, { seasonEpisode: single.cleaned?.season_episode, titleFromTmdb: src?.state === "used", separator: encoder.tagSeparator });
  });
  // Cycle de vie du fichier unique : Plan (prêt / en file) → Live (bloc « Encodage en cours », posé par InspectorPanel)
  // → Rapport (terminé, en échec). Le Résumé ouvre sur l'étape en cours ; le reste des sections ne change pas.
  const stage = $derived.by((): "plan" | "report" | null => {
    const f = single;
    if (!f) return null;
    if (f.status === "ready" || f.status === "queued") return f.streams.length > 0 ? "plan" : null;
    // Échec : toujours le rapport (cause courte, ou « Erreur d'analyse » quand rien n'a été capturé).
    if (f.status === "done" || f.status === "error") return "report";
    return null;
  });
  /** Valeur commune à tous les fichiers, sinon « Mixte ». */
  const common = (values: string[]) => (new Set(values).size === 1 ? values[0] : "Mixte");
  const analysed = (f: AppFile) => f.status !== "pending" && f.status !== "analysing" && f.status !== "error";

  /** Langues conservées d'un type (même règle que la colonne Langues de la file). */
  function keptLangs(f: AppFile, type: "audio" | "subtitle"): string[] {
    const all = effectiveLangs(f, type, encoder.audioOverrides, encoder.subOverrides);
    const sel = type === "audio" ? (encoder.audioSelFor(f)) : (encoder.subSelFor(f));
    const overrides = type === "audio" ? encoder.audioOverrides[f.path] : encoder.subOverrides[f.path];
    const kept = activeLangs(f, type, sel, overrides, encoder.trackEdits[f.path]);
    return all.filter((l) => kept.has(l));
  }
  /** Vues des pistes de la sortie : même contexte que l'onglet Pistes. */
  const trackViews = outputTrackViews;

  const kindOf = (f: AppFile): string => PROFILE_LABELS[detectProfileKey(f)];
  const CONFIDENCE: Record<string, string> = { exact: "fiche exacte", close: "fiche proche", ambiguous: "fiche ambiguë" };
  /** Origine du type détecté : base TMDB (et fiabilité), correction manuelle, ou estimation d'après le nom et les pistes. */
  function detectionOf(f: AppFile): string {
    const m = detectionMarker(f);
    if (m?.icon === "confirmed") return ["TMDB", CONFIDENCE[f.remote_kind?.confidence ?? ""] ?? ""].filter(Boolean).join(" · ");
    if (m?.icon === "edited") return "Corrigé à la main";
    if (m?.icon === "unverified") return "Non vérifié · TMDB injoignable";
    return "Estimé d'après le nom et les pistes";
  }
  function verifyOf(f: AppFile): string | null {
    if (f.status !== "done") return null;
    const v = f.result?.verify;
    return v ? VERIFY_STATUS_LABEL[v.status] : "Non vérifié";
  }

  // Préréglage : nom seulement (même cellule que la file).
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  const presetOf = (f: AppFile): string => filePresetCell(encoder.filePresetState(f), globalLabel, null).text;
  /** Origine déjà lisible dans le bloc d'infos (ligne « TMDB · … · fiche exacte ») : pas de ligne Origine en double. */
  const originInInfo = (f: AppFile) => (showInfo || fiche) && !!info?.tmdb && detectionMarker(f)?.icon === "confirmed";

  // ── Destination : tri en bibliothèque (aperçu Rust, même appel que l'onglet Configuration) ──
  let libPreview = $state<LibraryPreview | null>(null);
  let libSeq = 0;
  $effect(() => {
    const f = single;
    if (!f || !analysed(f)) { libPreview = null; return; }
    const job = libraryJobFor($state.snapshot(f), $state.snapshot(encoder.librarySort));
    const mine = ++libSeq;
    invoke<LibraryPreview>("preview_library_path", { job, fileName: f.output_name || f.filename })
      .then((r) => { if (mine === libSeq) libPreview = r; })
      .catch(() => { if (mine === libSeq) libPreview = null; });
  });
  /** Dossier de rangement (le dossier, pas le fichier) ; `null` = la sortie reste dans le dossier de sortie. */
  const libraryDir = $derived.by(() => {
    if (libPreview?.status !== "ok") return null;
    if (libPreview.dir) return libPreview.dir;
    const p = libPreview.path ?? "";
    const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return i > 0 ? p.slice(0, i) : null;
  });
  const libraryNote = $derived(
    libPreview?.status === "kept" && encoder.librarySort.enabled ? `Non trié : ${libPreview.reason ?? "réglage incomplet"}` : null,
  );
  // Fichier terminé : le dossier où la sortie a réellement été écrite (ou rangée).
  const doneDir = $derived(single?.status === "done" ? (single.result?.output_path?.replace(/[\\/][^\\/]*$/, "") ?? null) : null);
  /** Dossier où la sortie arrivera (bibliothèque si rangée, sinon dossier de sortie) ; terminé : là où elle est. */
  const dest = $derived(single ? (doneDir ?? libraryDir ?? effectiveOutputDir(single, encoder.outputDir)) : "");
  /** Existence du dossier de destination ; `null` = pas encore connue (aucun indicateur). */
  let destExists = $state<boolean | null>(null);
  $effect(() => {
    const d = dest;
    destExists = null;
    if (!d) return;
    let stale = false;
    void invoke<boolean[]>("dirs_exist", { paths: [d] })
      .then((r) => { if (!stale) destExists = !!r[0]; })
      .catch(() => {});
    return () => { stale = true; };
  });
  /** Double-clic : ouvrir le dossier, en le créant d'abord s'il n'existe pas encore (comme la revue avant encodage). */
  async function openDest() {
    if (!dest) return;
    if (destExists === false) {
      try {
        await invoke("create_dir", { path: dest });
        destExists = true;
      } catch (e) {
        notice.show(`Dossier non créé : ${String(e)}`);
        return;
      }
    }
    void revealPath(dest);
  }

  const sections = $derived(
    summarySections(
      single
        ? {
            kind: kindOf(single),
            detection: detectionVisible && !originInInfo(single) ? detectionOf(single) : null,
            tracks: analysed(single) && single.streams.length > 0 ? trackViews(single) : null,
            outputName: single.output_name ? single.output_name + single.output_ext : null,
            outputEditable: true,
            outputDir: effectiveOutputDir(single, encoder.outputDir) || null,
            libraryDir,
            libraryNote,
            preset: presetOf(single),
            encode: encodeSummary(encoder.fileSettings(single)),
            verify: verifyOf(single),
            finished: single.status === "done" ? { outputPath: single.result?.output_path ?? null } : null,
          }
        : {
            kind: common(files.map(kindOf)),
            detection: detectionVisible ? common(files.map(detectionOf)) : null,
            tracks: null,
            tracksAggregate: files.some(analysed)
              ? {
                  audio: langCounts(files.filter(analysed).map((f) => keptLangs(f, "audio"))),
                  subs: langCounts(files.filter(analysed).map((f) => keptLangs(f, "subtitle"))),
                }
              : null,
            outputName: "Propre à chaque fichier",
            outputDir: common(files.map((f) => effectiveOutputDir(f, encoder.outputDir) || "—")),
            preset: common(files.map(presetOf)),
            verify: files.some((f) => f.status === "done") ? common(files.map((f) => verifyOf(f) ?? "Pas terminé")) : null,
          },
    ),
  );

  const fpsOf = (f: AppFile) => (f.fps > 0 ? `${frNum(f.fps, Number.isInteger(f.fps) ? 0 : 3)} i/s` : "");
  // Bloc d'infos compact (fichier unique analysé). Le nom de sortie est dans la section Sortie.
  const info = $derived(
    single && single.status !== "pending" && single.status !== "analysing"
      ? infoBlock({
          remote: single.remote_kind ?? null,
          cleanedTitle: single.cleaned?.title ?? "",
          cleanedYear: single.cleaned?.year ?? "",
          seasonEpisode: single.cleaned?.season_episode ?? "",
          outputName: single.output_name,
          general: [fileTechLine(single), fpsOf(single), single.size_mb > 0 ? formatSize(single.size_mb) : "", audioCodecLabel(single)],
        })
      : null,
  );
  /** « 2024 · S01E22 · Série TMDB · VO japonaise » (maquette L2-01) ; le détail TMDB complet est en infobulle. */
  const headSub = $derived.by(() => {
    if (!info || !single) return "";
    const r = single.remote_kind;
    const media = r?.media_type === "tv" ? "Série TMDB" : r?.media_type === "movie" ? "Film TMDB" : r ? "TMDB" : "";
    const vo = r?.original_language ? `VO ${voAdjective(r.original_language)}` : "";
    return [info.sub, media, vo].filter(Boolean).join(" · ");
  });
  /** Faits du fichier (grille libellé / valeur) : tout ce que l'app connaît, valeurs inconnues omises. */
  const facts = $derived(info && single ? fileFacts(single) : []);

  // ── Type (sélecteur ; même écriture que l'onglet Configuration : setContentKind + setAnimation) ──
  const AUTO = "auto";
  const hasKindOverride = (f: AppFile) => !!f.content_kind_override || typeof f.animation_override === "boolean";
  const autoKindOf = (f: AppFile) => detectProfileKey({ ...f, content_kind_override: null, animation_override: null });
  const kindEditable = $derived(files.filter((f) => encoder.canSetContentKind(f)));
  const kindValues = $derived(files.map((f) => (hasKindOverride(f) ? detectProfileKey(f) : AUTO)));
  const kindValue = $derived(new Set(kindValues).size === 1 ? kindValues[0] : null);
  const kindLocked = $derived(encoder.encoding || kindEditable.length === 0);
  const autoLabel = $derived(single ? PROFILE_LABELS[autoKindOf(single)] : "détecté");
  function onKind(v: string | null) {
    if (kindLocked || v === null) return;
    const paths = kindEditable.map((f) => f.path);
    if (v === AUTO) {
      encoder.setContentKind(paths, null);
      encoder.setAnimation(paths, null);
      encoder.log("Détection automatique du type rétablie", "success");
    } else if (isProfileKey(v)) {
      const o = overridesFromProfileKey(v);
      encoder.setContentKind(paths, o.content_kind_override);
      encoder.setAnimation(paths, o.animation_override);
      encoder.log(`Type de média « ${PROFILE_LABELS[v]} » appliqué`, "success");
    } else return;
    // Sélection multiple : les lignes touchées s'éclairent un instant dans la file.
    if (paths.length > 1) rowFlash.mark(paths);
  }

  // ── Préréglage (sélecteur, nom seulement ; même écriture que l'onglet Configuration) ──
  const DEFAULT_PRESET = "";
  const allPresets = $derived(encoder.allEncodePresets());
  // Indication à droite de chaque option : ce que fait le préréglage (« H.265 · CQ 28 · P5 », « copie vidéo »).
  const presetOptions = $derived([
    { value: DEFAULT_PRESET, label: `Par défaut (${globalLabel})`, hint: "réglage global" },
    ...allPresets.map((p) => {
      const codec = presetCodecBadge(p);
      return { value: p.id, label: p.label, hint: codec ? `${codec} · ${presetSummary(p)}` : "copie vidéo" };
    }),
  ]);
  const presetEditable = $derived(files.filter((f) => encoder.canSetFilePreset(f)));
  const presetIds = $derived(files.map((f) => { const st = encoder.filePresetState(f); return st.kind === "preset" ? st.preset.id : st.kind === "custom" ? CUSTOM_PRESET : DEFAULT_PRESET; }));
  const presetValue = $derived(new Set(presetIds).size === 1 ? presetIds[0] : null);
  const settingsReason = $derived(fileSettingsUi.blockedReason(files));
  const presetLocked = $derived(encoder.encoding || presetEditable.length === 0);
  function onPreset(v: string | null) {
    if (presetLocked || v === null) return;
    const id = v === DEFAULT_PRESET ? null : v;
    const n = encoder.setFilePreset(presetEditable.map((f) => f.path), id);
    if (presetEditable.length > 1) rowFlash.mark(presetEditable.map((f) => f.path));
    const label = id ? (allPresets.find((p) => p.id === id)?.label ?? id) : `Par défaut (${globalLabel})`;
    encoder.log(`Préréglage « ${label} » appliqué${files.length > 1 ? ` à ${n} fichier${n > 1 ? "s" : ""}` : ""}`, "success");
  }

  // ── Nom de sortie (fichier unique : champ modifiable, même action que le renommage du tableau) ──
  const outLocked = $derived(!single || !single.output_name || isNameLocked(single));
  const outExt = $derived(single?.output_ext ?? "");
  let outDraft = $state("");
  // Au repos : coupé au milieu comme les cartes, le titre cède la place en premier et l'épisode reste lisible.
  const outParts = $derived(splitMiddle(outDraft, single?.cleaned?.season_episode));
  let outEditing = $state(false);
  // Hors édition, le champ suit le nom du store (réglages, détection, renommage depuis le tableau…).
  $effect(() => { const n = single?.output_name ?? ""; if (!outEditing) outDraft = n; });
  function commitOut() {
    outEditing = false;
    if (!single || outLocked) return;
    // Un retour à la ligne collé n'a pas sa place dans un nom de fichier.
    let next = outDraft.replace(/\s*[\r\n]+\s*/g, " ").trim();
    // Extension retapée à la main : on la retire (elle est fixe, affichée à côté).
    if (outExt && next.toLowerCase().endsWith(outExt.toLowerCase())) next = next.slice(0, -outExt.length).trim();
    if (next && next !== single.output_name) encoder.renameFile(single.path, next);
    outDraft = single.output_name;
  }
  let outBox = $state<HTMLElement | null>(null);
  function onOutKey(e: KeyboardEvent) {
    const input = e.currentTarget as HTMLInputElement;
    if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      outDraft = single?.output_name ?? "";
      outEditing = false;
      input.blur();
    }
  }
</script>

{#if info && showInfo && !fiche}
  <div class="info">
    <!-- Identité de l'œuvre (maquette L2-01) : titre sur deux lignes, puis année · épisode · TMDB · VO. -->
    <div class="info-text">
      <span class="info-title" title="{info.title} · double-clic pour copier" use:copyOnDblClick={{ text: () => info?.title ?? "", done: "Titre copié" }}>{info.title}</span>
      {#if headSub}<span class="info-sub" title={info.tmdb ? `TMDB : ${info.tmdb}` : undefined}>{headSub}</span>{/if}
    </div>
    <!-- Faits du fichier : une ligne par fait (deux paires par ligne seulement si l'inspecteur est très large). -->
    {#if facts.length > 0}
      <dl class="facts">
        {#each facts as fact (fact.label)}
          <div class="fact"><dt>{fact.label}</dt><dd title={fact.value}>{fact.value}</dd></div>
        {/each}
      </dl>
    {/if}
  </div>
{/if}

<div class="sum" aria-label="Résumé">
  {#if single && stage === "plan" && !fiche}
    <PlanChanges file={single} />
  {:else if single && stage === "report"}
    <section class="sum-report" aria-label="Résultat"><ResultReport file={single} compact /></section>
  {/if}
  {#each fiche ? sections.filter((x) => !x.tracks) : sections as s (s.id)}
    <ConfigSection title={s.title} aside={s.aside} flush>
      {#if s.tracks && s.tracks.length > 0}
        <div class="trk" role="list" aria-label="Pistes conservées">
          {#each s.tracks as t (t.index)}
            <div class="trk-row" role="listitem">
              <span class="trk-kind">{t.kind === "ST" ? "Sous-titres" : t.kind}</span>
              <span class="trk-lang" title={langName(t.lang.split(" ")[0])}>{t.lang}</span>
              <span class="trk-tech" title={t.techTitle}>{t.tech}</span>
              {#if t.flags}<span class="trk-flags" title={t.flags}>{t.flags}</span>{/if}
            </div>
          {/each}
        </div>
      {/if}
      {#each s.rows as r (r.label)}
        {#if r.edit === "kind"}
          <ConfigRow label={r.label}>
            <Select
              class="sum-select"
              aria-label="Type de média"
              title={kindLocked ? (encoder.encoding ? "Indisponible pendant un encodage" : "Fichier en file, en cours, terminé ou pas encore analysé") : undefined}
              value={kindValue}
              placeholder="Mixte"
              disabled={kindLocked}
              onchange={onKind}
              options={[{ value: AUTO, label: `Auto (${autoLabel})` }, ...profileSelectOptions()]}
            />
          </ConfigRow>
        {:else if r.edit === "preset"}
          <ConfigRow label={r.label}>
            <span class="sum-preset">
            <Select
              class="sum-select"
              aria-label="Préréglage"
              title={presetLocked ? (encoder.encoding ? "Indisponible pendant un encodage" : "Fichier en file, en cours ou terminé") : undefined}
              value={presetValue}
              placeholder={presetValue === CUSTOM_PRESET ? CUSTOM_LABEL : "Mixte"}
              disabled={presetLocked}
              onchange={onPreset}
              options={presetOptions}
            />
            <Button variant="ghost" size="sm" class="sum-tune" aria-label="Paramètres d'encodage" disabled={!!settingsReason}
              title={settingsReason ?? "Modifier les paramètres d'encodage sans créer de préréglage"} onclick={() => fileSettingsUi.open(files)}>
              <Settings2 class="ico-sm" aria-hidden="true" />
            </Button>
            </span>
          </ConfigRow>
        {:else if r.edit === "output" && single?.output_name}
          <ConfigRow label={r.label}>
            <!-- Maquette L2-01 : champ d'une ligne ; au repos, la FIN du nom reste visible (« …S01E22 VOSTFR 1080P »),
                 l'extension fixe est à droite dans le champ. En saisie, le nom entier défile normalement. -->
            <span class="out-field" class:out-field--locked={outLocked} class:out-field--editing={outEditing} bind:this={outBox}>
              {#if !outEditing}<span class="out-view" aria-hidden="true"><span class="out-head">{outParts.head}</span>{#if outParts.tail}<span class="out-tail">{outParts.tail}</span>{/if}</span>{/if}
              <Field
                class="out-input"
                aria-label="Nom du fichier de sortie"
                title={outLocked ? "Nom verrouillé : fichier en cours d'encodage ou terminé" : single.output_name + outExt}
                readonly={outLocked}
                spellcheck={false}
                autocomplete="off"
                bind:value={outDraft}
                onfocus={() => { if (!outLocked) outEditing = true; }}
                onblur={commitOut}
                onkeydown={onOutKey}
              />
              {#if outExt}<span class="out-ext">{outExt}</span>{/if}
            </span>
          </ConfigRow>
          {#if fiche && tokens.length > 0}
            <ConfigRow label="">
              <span class="tokens" aria-label="Blocs du nom de sortie">
                {#each tokens as t, i (i)}<span class="token" title="{t.text} · {t.origin}">{t.label}<span class="token-src">{t.origin}</span></span>{/each}
              </span>
            </ConfigRow>
          {/if}
          {#if fiche}
            <ConfigRow label="Titre retenu">
              <Segmented options={sourceOptions} value={encoder.titleSource} label="Source du titre du nom de sortie" fill onchange={(v) => encoder.setTitleSource(v)} />
            </ConfigRow>
          {/if}
        {:else if r.dir && single && dest}
          <ConfigRow label={r.label}>
            <span class="dest">
              {#if destExists === false}
                <span class="dir dir--new" title="Le dossier n'existe pas encore : il sera créé au lancement"><FolderPlus class="ico-sm" aria-hidden="true" /><span>nouveau</span></span>
              {:else}
                <span class="dir dir--ok" role="img" aria-label={destExists ? "Dossier existant" : "Dossier"} title={destExists ? "Le dossier existe déjà" : undefined}><Folder class="ico-sm" /></span>
              {/if}
              <span class="dest-path" role="presentation" ondblclick={() => void openDest()}>
                <FolderLink class="dest-link" path={dest} title={destExists === false ? `${dest}
Sera créé au lancement — double-clic pour le créer maintenant et l'ouvrir` : `${dest}
Double-clic pour ouvrir le dossier`}>{@const cut = Math.max(dest.lastIndexOf("\\"), dest.lastIndexOf("/"))}<span class="dest-head">{cut > 0 ? dest.slice(0, cut) : dest}</span>{#if cut > 0}<span class="dest-tail">{dest.slice(cut)}</span>{/if}</FolderLink>
              </span>
            </span>
          </ConfigRow>
        {:else if r.oneLine}
          <ConfigRow label={r.label} title={r.value}><span class="sum-one-line">{r.value}</span></ConfigRow>
        {:else if r.sub}
          <ConfigRow label={r.label}><span class="sum-val">{r.value}</span><span class="sum-sub">{r.sub}</span></ConfigRow>
        {:else}
          <ConfigRow label={r.label} value={r.value} muted={r.muted} />
        {/if}
      {/each}
    </ConfigSection>
  {/each}
</div>

<style>
  /* Maquette L2-01 : marges de 16 px, colonne de libellés de 96 px, valeurs en 12 px, aucune ligne entre les rangées
     (les sections seules sont séparées par un filet). */
  .sum, .info { --irow-label: 6rem; }
  /* Rapport de fin en tête du Résumé : même filet que les sections (ConfigSection) qui suivent. */
  .sum-report { padding-bottom: var(--sp-4); border-bottom: 1px solid var(--color-border); }
  /* Bloc d'infos : identité de l'œuvre puis grille de faits ; typographie et filets, pas de carte. */
  .info { display: flex; flex-direction: column; gap: var(--sp-6); padding: var(--sp-6) var(--sp-6) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .info-text { min-width: 0; display: flex; flex-direction: column; gap: 0; }
  /* overflow-wrap: anywhere : un nom de release sans espace se coupe où il faut, et la limite de 2 lignes pose son « … ». */
  .info-title {
    min-width: 0; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-clamp: 2;
    font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.43; color: var(--color-text);
  }
  .info-sub { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .facts { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-2) var(--sp-6); margin: 0; }
  .fact { display: grid; grid-template-columns: var(--irow-label) minmax(0, 1fr); align-items: baseline; min-width: 0; }
  .fact dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Une ligne chacun (le Résumé tient sans défiler) : une valeur trop longue est coupée, le détail est au survol (title). */
  .fact dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-text); font-variant-numeric: tabular-nums; }
  /* Inspecteur très large : deux paires par ligne. */
  @container inspector (min-width: 720px) { .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

  /* Résumé : la dernière section garde son filet seulement si quelque chose suit. */
  .sum :global(.csec:last-child) { border-bottom: 0; }
  /* Sections du Résumé (maquette) : titre à 16 px du filet, rangées serrées de 20 px, 16 px avant le filet suivant. */
  .sum :global(.chead) { min-height: 0; padding: var(--sp-6) var(--sp-6) var(--sp-3); }
  .sum :global(.cbody--flush) { padding-bottom: var(--sp-5); }
  .sum :global(.irow) { gap: 0; padding: var(--sp-1) var(--sp-6); border-bottom: 0; }
  .sum :global(.irow .ival) { font-size: var(--fs-xs); line-height: 1.42; }
  .sum-val { display: block; }
  .sum-sub { display: block; color: var(--color-subtext); }

  /* Valeurs modifiables : le contrôle occupe la colonne de valeur ; la ligne se centre sur lui (pas sur la ligne de base). */
  .sum :global(.irow:has(.sum-select, .out-field)) { align-items: center; padding-block: var(--sp-2); }
  .sum :global(.sum-select) { width: 100%; min-width: 0; }
  .sum-preset { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .sum-preset :global(.sum-select) { flex: 1 1 0; }
  .sum-preset :global(.sum-tune) { flex: none; }
  /* Nom de sortie : champ d'une ligne (Field), extension fixe à droite dans le champ. Au repos, un calque affiche le nom
     coupé au milieu (titre tronqué en premier, épisode et suite lisibles) par-dessus le texte du champ, rendu
     transparent ; le clic va au champ, qui reprend la main. */
  .out-field { position: relative; min-width: 0; display: flex; align-items: center; }
  .out-field :global(.out-input) { flex: 1 1 auto; min-width: 0; padding-right: calc(var(--sp-5) + 4ch); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .out-field:not(.out-field--editing) :global(.out-input) { color: transparent; }
  .out-view {
    position: absolute; left: 0; right: calc(var(--sp-5) + 4ch); top: 0; bottom: 0; z-index: 1; pointer-events: none;
    display: flex; line-height: var(--ctl-h-md); padding-left: var(--sp-4);
    overflow: hidden; white-space: pre;
    font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums;
  }
  /* Le titre (tête) rétrécit bien avant la suite (queue) : celle-ci n'est coupée que si elle ne tient pas seule. */
  .out-head, .out-tail { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .out-head { flex: 0 1000 auto; min-width: 3ch; }
  .out-tail { flex: 0 1 auto; }
  .out-field--locked .out-view, .out-field--locked :global(.out-input) { color: var(--color-subtext); }
  .out-ext { position: absolute; right: var(--sp-4); z-index: 1; pointer-events: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }

  /* Destination (maquette) : icône de dossier puis le chemin ; « nouveau » si le dossier sera créé au lancement. */
  .dest { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; }
  .dir { flex: none; display: inline-flex; align-items: center; gap: var(--sp-1); }
  .dir--ok { color: var(--color-subtext); }
  .dir--new { color: var(--color-accent); font-size: var(--fs-2xs); font-weight: 600; }
  .dest-path { flex: 1 1 auto; min-width: 0; }
  /* Une seule ligne, coupée au milieu : début du chemin en « … », dernier dossier toujours visible (« D:\Anime\…\S01 »).
     Chemin complet au survol ; la copie (sélection) reste entière, les deux morceaux se suivent sans espace. */
  .dest :global(.dest-link) { display: flex; min-width: 0; white-space: nowrap; color: var(--color-text); user-select: text; outline: none; }
  .dest-head { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .dest-tail { flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; }
  .dest :global(.dest-link:focus-visible) { box-shadow: var(--sh-focus-ring); border-radius: var(--r-ctl); }

  /* Valeur longue d'un fichier terminé (nom de sortie) : une ligne, le nom entier en infobulle. */
  .sum-one-line { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  /* Pistes conservées (maquette) : type dans la colonne de libellé, langue en gras, technique, drapeaux à droite ;
     rangées de 24 px sans filet. */
  .trk { display: flex; flex-direction: column; }
  /* Fiche : blocs du nom sous le champ (texte du bloc, puis son origine en atténué). */
  .tokens { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .token { display: inline-flex; align-items: center; gap: var(--sp-2); height: calc(var(--ctl-h-sm) - var(--sp-2)); padding: 0 var(--sp-3); border-radius: var(--r-ctl); background: var(--color-layer-2); font-size: var(--fs-2xs); font-weight: 600; color: var(--color-text); }
  .token-src { font-weight: 400; color: var(--color-subtext2); }
  .trk-row {
    display: flex; align-items: baseline; min-width: 0;
    padding: var(--sp-2) var(--sp-6) 0;
    font-size: var(--fs-xs); line-height: 1.42; font-variant-numeric: tabular-nums;
  }
  .trk-kind { flex: 0 0 var(--irow-label); min-width: 0; color: var(--color-subtext); }
  .trk-lang { flex: 0 0 3rem; min-width: 0; padding-right: var(--sp-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--color-text); }
  .trk-tech { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .trk-flags { flex: 0 1 auto; min-width: 0; padding-left: var(--sp-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; color: var(--color-subtext); }
</style>
