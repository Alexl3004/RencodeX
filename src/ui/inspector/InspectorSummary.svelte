<!--
  InspectorSummary — résumé de l'inspecteur : des aperçus, pas des liens (la navigation vers les onglets passe par le
  rail d'InspectorPanel). Trois valeurs se modifient sur place, avec les mêmes actions qu'ailleurs :
  · Type : sélecteur « Auto (détecté) » + types (`encoder.setContentKind` + `setAnimation`, comme Configuration) ;
  · Préréglage : sélecteur, nom du préréglage seulement (`encoder.setFilePreset`) ;
  · Nom de sortie (fichier unique) : champ multiligne, extension fixe à côté ; Entrée ou sortie du champ = valider,
    Échap = annuler (`encoder.renameFile`, comme le renommage du tableau ; verrouillé pendant l'encodage et une fois
    terminé : `isNameLocked`).
  Le reste est en lecture seule.
  En tête (fichier unique analysé) : bloc d'infos compact — affiche, titre (TMDB s'il est connu), année · épisode,
  ligne TMDB, puis grille des faits du fichier.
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
  import { FolderCheck, FolderPlus } from "@lucide/svelte";
  import { Button, Field, FolderLink, Select } from "#components/base";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { revealPath } from "#lib/revealPath";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { libraryJobFor } from "#lib/stores/encoding/librarySort";
  import type { LibraryPreview } from "#lib/stores/types";
  import { isNameLocked } from "#lib/stores/files/outputName";
  import { isProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import type { AppFile } from "#lib/stores/types";
  import { fileFacts, infoBlock, langCounts, summarySections } from "#lib/inspector/inspectorSummary";
  import { outputTrackViews } from "#lib/inspector/outputTrackViews";
  import { detectionMarker } from "#lib/fileTable/rowSignals";
  import { frNum, formatSize } from "#lib/utils";
  import { audioCodecLabel } from "#lib/fileTable/rowModel";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { copyOnDblClick } from "#lib/actions/copyOnDblClick";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { fileTechLine } from "#lib/fileTable/techLine";
  import { activeLangs, effectiveLangs } from "#lib/fileTable/langs";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { VERIFY_STATUS_LABEL } from "#lib/stores/encoding/verify";
  import { langName } from "#lib/stores/naming";
  import ConfigSection from "./ConfigSection.svelte";
  import PlanChanges from "./PlanChanges.svelte";
  import ResultReport from "./ResultReport.svelte";
  import ConfigRow from "./ConfigRow.svelte";

  let { files, detectionVisible, showInfo = true }: {
    /** Fichiers ciblés (1 = résumé du fichier, plusieurs = valeurs agrégées). */
    files: AppFile[];
    detectionVisible: boolean;
    /** Bloc d'infos (affiche, titre, faits) : masqué dans la fiche détaillée, qui l'a déjà dans son en-tête. */
    showInfo?: boolean;
  } = $props();

  const single = $derived(files.length === 1 ? files[0] : null);
  // Cycle de vie du fichier unique : Plan (prêt / en file) → Live (bloc « Encodage en cours », posé par InspectorPanel)
  // → Rapport (terminé, en échec). Le Résumé ouvre sur l'étape en cours ; le reste des sections ne change pas.
  const stage = $derived.by((): "plan" | "report" | null => {
    const f = single;
    if (!f) return null;
    if (f.status === "ready" || f.status === "queued") return f.streams.length > 0 ? "plan" : null;
    if (f.status === "done" || (f.status === "error" && f.error_msg !== undefined)) return "report";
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
  const originInInfo = (f: AppFile) => showInfo && !!info?.tmdb && detectionMarker(f)?.icon === "confirmed";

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
  const presetEditable = $derived(files.filter((f) => encoder.canSetFilePreset(f)));
  const presetIds = $derived(files.map((f) => { const st = encoder.filePresetState(f); return st.kind === "preset" ? st.preset.id : DEFAULT_PRESET; }));
  const presetValue = $derived(new Set(presetIds).size === 1 ? presetIds[0] : null);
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
  let outEditing = $state(false);
  // Hors édition, le champ suit le nom du store (réglages, détection, renommage depuis le tableau…).
  $effect(() => { const n = single?.output_name ?? ""; if (!outEditing) outDraft = n; });
  function commitOut() {
    outEditing = false;
    if (!single || outLocked) return;
    // Le champ est multiligne pour l'affichage : un retour à la ligne collé n'a pas sa place dans un nom de fichier.
    let next = outDraft.replace(/\s*[\r\n]+\s*/g, " ").trim();
    // Extension retapée à la main : on la retire (elle est fixe, affichée à côté).
    if (outExt && next.toLowerCase().endsWith(outExt.toLowerCase())) next = next.slice(0, -outExt.length).trim();
    if (next && next !== single.output_name) encoder.renameFile(single.path, next);
    outDraft = single.output_name;
  }
  // Hors saisie, le nom tient sur 2 lignes (CSS) ; s'il est plus long, un fondu en bas le signale (`out-field--clipped`).
  // Au clic, le champ se déplie en entier.
  let outBox = $state<HTMLElement | null>(null);
  let outClipped = $state(false);
  $effect(() => {
    const ta = outBox?.querySelector("textarea");
    if (!ta) return;
    const check = () => { outClipped = ta.scrollHeight > ta.clientHeight + 1; };
    const ro = new ResizeObserver(check);
    ro.observe(ta);
    void outDraft;
    check();
    return () => ro.disconnect();
  });
  function onOutKey(e: KeyboardEvent) {
    const input = e.currentTarget as HTMLTextAreaElement;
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

{#if info && showInfo}
  <div class="info">
    <!-- En-tête : affiche TMDB (monogramme en repli) et identité de l'œuvre. -->
    <div class="info-top">
      {#if single}<WorkPoster title={info.title} files={[single]} size="lg" />{/if}
      <div class="info-text">
        <span class="info-title" title="{info.title} · double-clic pour copier" use:copyOnDblClick={{ text: () => info?.title ?? "", done: "Titre copié" }}>{info.title}</span>
        {#if info.sub}<span class="info-sub">{info.sub}</span>{/if}
        {#if info.tmdb}
          {#if detectionVisible}
            <!-- Accès à la Détection, même quand le rail la masque (aucun doute sur la fiche). -->
            <Button variant="ghost" size="sm" class="info-line info-line--link" title="{info.tmdb}
Voir la détection (type, fiche TMDB, correction)"
              onclick={() => inspector.setActiveTab("detection")}><span class="info-tag">TMDB</span>{info.tmdb}</Button>
          {:else}
            <p class="info-line" title={info.tmdb}><span class="info-tag">TMDB</span>{info.tmdb}</p>
          {/if}
        {/if}
      </div>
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
  {#if single && stage === "plan"}
    <PlanChanges file={single} />
  {:else if single && stage === "report"}
    <section class="sum-report" aria-label="Résultat"><ResultReport file={single} compact /></section>
  {/if}
  {#each sections as s (s.id)}
    <ConfigSection title={s.title} aside={s.aside} flush>
      {#if s.tracks && s.tracks.length > 0}
        <div class="trk" role="list" aria-label="Pistes conservées">
          {#each s.tracks as t (t.index)}
            <div class="trk-row" role="listitem">
              <span class="trk-kind">{t.kind}</span>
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
              size="sm"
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
            <Select
              size="sm"
              class="sum-select"
              aria-label="Préréglage"
              title={presetLocked ? (encoder.encoding ? "Indisponible pendant un encodage" : "Fichier en file, en cours ou terminé") : undefined}
              value={presetValue}
              placeholder="Mixte"
              disabled={presetLocked}
              onchange={onPreset}
              options={[{ value: DEFAULT_PRESET, label: `Par défaut (${globalLabel})` }, ...allPresets.map((p) => ({ value: p.id, label: p.label }))]}
            />
          </ConfigRow>
        {:else if r.edit === "output" && single?.output_name}
          <ConfigRow label={r.label}>
            <span class="out-field" class:out-field--locked={outLocked} class:out-field--clipped={outClipped && !outEditing} bind:this={outBox}>
              <Field
                size="sm"
                multiline
                rows={1}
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
        {:else if r.dir && single && dest}
          <ConfigRow label={r.label}>
            <span class="dest">
              {#if destExists === true}
                <span class="dir dir--ok" role="img" aria-label="Dossier existant" title="Le dossier existe déjà"><FolderCheck class="ico-sm" /></span>
              {:else if destExists === false}
                <span class="dir dir--new" title="Le dossier n'existe pas encore : il sera créé au lancement"><FolderPlus class="ico-sm" aria-hidden="true" /><span>nouveau</span></span>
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
        {:else}
          <ConfigRow label={r.label} value={r.value} muted={r.muted} />
        {/if}
      {/each}
    </ConfigSection>
  {/each}
</div>

<style>
  /* Rapport de fin en tête du Résumé : même filet que les sections (ConfigSection) qui suivent. */
  .sum-report { padding-bottom: var(--sp-4); border-bottom: 1px solid var(--color-border); }
  /* Bloc d'infos : en-tête (affiche + identité) puis grille de faits ; typographie et filets, pas de carte. */
  .info { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .info-top { display: flex; align-items: flex-start; gap: var(--sp-5); min-width: 0; }
  .info-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); padding-top: var(--sp-1); }
  /* overflow-wrap: anywhere : un nom de release sans espace (« The.Lord.of.the.Rings…-FraMeSToR ») se coupe où il faut,
     et la limite de 2 lignes pose son « … » au lieu de masquer le milieu du nom. */
  .info-title {
    min-width: 0; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-clamp: 2;
    font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; line-height: 1.3; color: var(--color-text);
  }
  .facts { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-1) var(--sp-6); margin: 0; }
  .fact { display: grid; grid-template-columns: 5rem minmax(0, 1fr); align-items: baseline; gap: var(--sp-4); min-width: 0; }
  .fact dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Une ligne chacun (le Résumé tient sans défiler) : une valeur trop longue est coupée, le détail est au survol (title). */
  .fact dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); line-height: 1.35; color: var(--color-text); font-variant-numeric: tabular-nums; }
  /* Inspecteur très large : deux paires par ligne. */
  @container inspector (min-width: 720px) { .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .info-sub { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .info-line { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  /* Source de l'info : libellé en texte (comme les badges de app.css), sans cadre. */
  /* Ligne TMDB cliquable : même aspect que le texte, soulignement au survol (lien discret vers la Détection). */
  :global(.btn.info-line--link) {
    display: block; max-width: 100%; height: auto; min-height: 0; padding: 0; border: 0; background: transparent;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); font-variant-numeric: tabular-nums;
    text-align: left; justify-content: flex-start;
  }
  :global(.btn.info-line--link:hover) { color: var(--color-text); text-decoration: underline; background: transparent; }
  .info-tag { margin-right: var(--sp-3); font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.04em; color: var(--color-subtext2); }

  /* Résumé : la dernière section garde son filet seulement si quelque chose suit. */
  .sum :global(.csec:last-child) { border-bottom: 0; }
  /* Résumé compact (moins de hauteur que les onglets) : titres de section et lignes resserrés sur la grille de 4. */
  .sum :global(.chead) { padding-top: var(--sp-4); padding-bottom: var(--sp-1); }
  .sum :global(.cbody--flush) { padding-bottom: var(--sp-2); }
  .sum :global(.irow) { padding-block: var(--sp-2); }
  /* Colonne des libellés étroite (80 px au lieu de 112, écart de 8 px) : plus de largeur pour le nom de sortie et la
     bibliothèque, donc moins de lignes ; alignée sur les faits du fichier au-dessus (.fact, même colonne). */
  .sum { --irow-label: 5rem; }
  .sum :global(.irow) { gap: var(--sp-4); }

  /* Valeurs modifiables : le contrôle occupe la colonne de valeur ; la ligne se centre sur lui (pas sur la ligne de base). */
  .sum :global(.irow:has(.sum-select, .out-field)) { align-items: center; padding-block: var(--sp-1); }
  /* Nom sur plusieurs lignes : libellé en haut, aligné sur la première ligne du champ. */
  .sum :global(.irow:has(.out-field)) { align-items: flex-start; }
  .sum :global(.irow:has(.out-field) .ilabel) { padding-top: var(--sp-2); }
  .sum :global(.sum-select) { width: 100%; min-width: 0; }
  /* Nom de sortie : le conteneur porte le voile, les coins et la bordure d'accent en saisie ; le texte (Field) est
     transparent dedans et grandit avec le nom (plusieurs lignes). L'extension, fixe, est une étiquette en bas à droite. */
  .out-field {
    min-width: 0; display: flex; align-items: flex-end; gap: var(--sp-3);
    padding: var(--sp-1) var(--sp-2) var(--sp-1) 0;
    background-color: var(--hover-veil); border: 1px solid transparent; border-radius: var(--radius-md);
    transition: background-color calc(0.12s * var(--motion-scale, 1)) var(--ease), border-color calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .out-field:not(.out-field--locked):hover { background-color: var(--pressed-veil); }
  .out-field:focus-within { background-color: var(--inspector-bg); border-color: var(--color-accent); }
  .out-field :global(.out-input) {
    flex: 1 1 auto; min-width: 0; min-height: var(--ctl-h-sm); resize: none; field-sizing: content;
    overflow-wrap: anywhere; font-variant-numeric: tabular-nums;
    background-color: transparent; border-color: transparent;
  }
  .out-field :global(.out-input:hover), .out-field :global(.out-input:focus) { background-color: transparent; border-color: transparent; box-shadow: none; }
  .out-field--locked :global(.out-input) { color: var(--color-subtext); }
  /* Repos : 2 lignes au plus (le Résumé garde sa hauteur) ; en saisie, le champ se déplie en entier. */
  .out-field:not(:focus-within) :global(.out-input) { max-height: calc(2lh + 2 * var(--sp-3) + 2px); overflow: hidden; }
  /* Nom coupé : fondu sur la fin de la 2e ligne, le nom complet est au survol (title) et au clic. */
  .out-field--clipped :global(.out-input) {
    /* Masque (seule l'opacité compte, d'où un jeton opaque) : 1re ligne entière, 2e ligne en fondu vers la fin, et rien
       dessous (sinon le haut de la 3e ligne déborde dans la marge du bas). 1px = bordure, --sp-3 = marge du champ. */
    mask:
      linear-gradient(var(--color-text) 0 0) 0 0 / 100% calc(1px + var(--sp-3) + 1lh) no-repeat,
      linear-gradient(to left, transparent var(--sp-4), var(--color-text) 4em) 0 calc(1px + var(--sp-3) + 1lh) / 100% 1lh no-repeat;
  }
  .out-ext {
    flex: none; margin-bottom: var(--sp-1); padding: 0 var(--sp-2); border-radius: var(--radius-sm);
    background: var(--pressed-veil); font-size: var(--fs-xs); line-height: 1.6; color: var(--color-subtext); font-variant-numeric: tabular-nums;
  }

  /* Destination : indicateur d'existence (comme la revue avant encodage) puis le chemin, sélectionnable. */
  .dest { display: flex; align-items: baseline; gap: var(--sp-3); min-width: 0; }
  .dir { flex: none; display: inline-flex; align-items: center; gap: var(--sp-1); align-self: center; }
  .dir--ok { color: var(--color-subtext2); }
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
  /* Pistes conservées : colonnes alignées comme ConfigRow (type dans la colonne de libellé), drapeaux à droite. */
  .trk { display: flex; flex-direction: column; }
  .trk-row {
    display: flex; align-items: baseline; gap: var(--sp-4); min-width: 0;
    padding: var(--sp-2) var(--sp-5);
    border-bottom: 1px solid var(--row-line);
    font-size: var(--fs-sm); font-variant-numeric: tabular-nums;
  }
  /* Un changement de type (Audio → ST) se lit par un filet plein. */
  .trk-row:has(+ .trk-row .trk-kind:not(:empty)) { border-bottom-color: var(--color-border); }
  .trk:last-child .trk-row:last-child { border-bottom-color: transparent; }
  .trk-kind { flex: 0 0 var(--irow-label, 7rem); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .trk-lang { flex: 0 0 4.5rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .trk-tech { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .trk-flags { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
