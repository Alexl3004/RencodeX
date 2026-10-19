<script lang="ts">
  // Panneau de pistes d'un fichier, affiché SOUS sa ligne du tableau (ligne dépliée).
  // Façon MKVToolNix : toutes les pistes du fichier en colonnes alignées (Codec, Langue, Titre,
  // Défaut, Forcé, Délai, ID), une case « inclure » par piste, et le réglage de chacune (ordre,
  // titre, drapeaux, décalage) au même endroit. Ctrl/Maj+clic sélectionne plusieurs pistes : le
  // volet de droite propose alors des actions groupées, et le clic droit ouvre un menu rapide.
  //
  // Application DIRECTE : chaque clic écrit tout de suite dans le store (aucun brouillon, aucun
  // bouton « Appliquer »). Tant qu'une valeur n'est pas touchée, la règle automatique s'applique ;
  // revenir à la valeur automatique retire la correction (cf. `trackEdits.ts`).
  import { encoder } from "$lib/stores/encoder.svelte";
  import { slide } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { motionMs, motionReduced } from "$lib/motion";
  import { filesStore } from "$lib/stores/files/files.store.svelte";
  import { LANG_NAMES, LANG_ORDER, langName } from "$lib/stores/naming";
  import type { AppFile, AudioCodec, FileTrackEdits, StreamInfo } from "$lib/stores/types";
  import {
    ATTR_FLAGS,
    EMPTY_TRACK_EDITS,
    activeAttrLabels,
    attrFlagsFor,
    autoIncludedIndexes,
    clearAudioSettings,
    clearDefaultMany,
    clearVideoSettings,
    clearIncluded,
    effectiveAudio,
    formatDelayMs,
    hasAudioSettings,
    hasVideoSettings,
    indexesWithLang,
    setAttrFlag,
    setAttrFlagMany,
    setDelayMany,
    setForcedMany,
    shownAttrFlag,
    sourceAttrFlag,
    type AttrFlag,
    setIncludedMany,
    setTrackDelay,
    setVideoLanguage,
    setVideoTitle,
    videoLanguage,
    trackDelayMs,
    type DetailLine,
    includedIndexes,
    keepIncludedOnLangChange,
    moveItem,
    normalizeTrackEdits,
    orderedIndexes,
    patchEdit,
    setDefaultFlag,
    setIncluded,
    shownFlag,
    sourceFlags,
    trackEditCount,
    type TrackKind,
  } from "$lib/stores/encoding/trackEdits";
  import {
    EMPTY_SELECTION,
    clickSelection,
    pruneSelection,
    type TrackSelection,
  } from "$lib/stores/encoding/trackSelection";
  import { autoTrackTitle, CHANNELS } from "$lib/stores/encoding/trackTitles";
  import { profileRecap, profileRecapLine } from "$lib/stores/encoding/profileRecap";
  import { filePresetCell } from "$lib/stores/encoding/filePreset";
  import { audioOutputFormat, videoOutputLines } from "$lib/stores/encoding/trackViews";
  import { trackWarnings, subDefaultIsAutomatic, type TrackWarning, type WarnTrack } from "$lib/stores/encoding/trackWarnings";
  import TrackSourceView from "./TrackSourceView.svelte";
  import ChapterTitleEdit from "./ChapterTitleEdit.svelte";
  import ChapterTimeEdit from "./ChapterTimeEdit.svelte";
  import ShortcutKbd from "$components/ShortcutKbd.svelte";
  import { withShortcut } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { chapterActions, CHAPTER_REQUEST_TTL_MS } from "$lib/fileTable/chapterActions.svelte";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { presetIconByKey } from "$lib/stores/encoding/presetIcons";
  import { resolveAudioRules, resolveSubtitleRules } from "$lib/stores/encoding/jobBuilder";
  import {
    Film, Headphones, MessageSquare, RotateCcw, Trash2,
    ChevronDown, Check, SlidersHorizontal, TriangleAlert, Bookmark, Plus, Download, Upload, Ellipsis,
  } from "@lucide/svelte";
  import {
    effectiveChapters, hasChapterEdits, chapterLabel, renameChapter, removeChapter,
    generateChapters, isValidInterval, generatedCount, DEFAULT_GENERATE_MINUTES, MIN_GENERATE_MINUTES,
    addChapter, shiftChapterStart, mergeWithNext, parseTimecode, formatTimecodeMs,
    exportChaptersText, parseChaptersText,
  } from "$lib/stores/encoding/chapterEdits";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import { onDestroy, tick, untrack } from "svelte";
  import { RowDragController } from "$lib/fileTable/rowDrag.svelte";

  let { file, readonly = false }: { file: AppFile; readonly?: boolean } = $props();

  // Deux vues : « Avant » = le fichier importé tel quel (lecture seule) ;
  // « Après » = la sortie une fois le préréglage appliqué (réglable).
  type PanelTab = "before" | "after";
  let tab = $state<PanelTab>("after");
  const TABS: { id: PanelTab; label: string; hint: string }[] = [
    { id: "before", label: "Avant", hint: "Le fichier source tel qu'il a été importé" },
    { id: "after", label: "Après", hint: "La sortie une fois le préréglage appliqué" },
  ];
  function onTabKey(e: KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    tab = tab === "before" ? "after" : "before";
    (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }

  // Chapitres : repliés par défaut, ceux édités à la main s'il y en a.
  let chaptersOpen = $state(false);
  let chapterRows = $derived(effectiveChapters(file));
  let chaptersEdited = $derived(hasChapterEdits(file));
  // Édition en place : écrit directement sur le fichier (le store ramène à « non édité » si le
  // résultat redonne les chapitres de la source).
  let chaptersEditable = $derived(!readonly && file.status === "ready");
  let chapEvery = $state(DEFAULT_GENERATE_MINUTES);
  const chapIntervalOk = $derived(isValidInterval(file.duration_secs, chapEvery));
  // Mode effectif (préréglage du fichier, sinon réglage global) ; le commutateur pilote le réglage
  // global, le même que le sélecteur « Chapitres » des paramètres de métadonnées.
  let chaptersKeep = $derived(encoder.settingsFor(file.preset_id).chaptersMode !== "remove");
  let chaptersLockedByPreset = $derived(encoder.settingsFor(file.preset_id).chaptersMode !== encoder.chaptersMode);
  function setChaptersKeep(keep: boolean) {
    encoder.setChaptersMode(keep ? "keep" : "remove");
  }
  const renameChap = (i: number, title: string) =>
    encoder.setFileChapters(file.path, renameChapter(chapterRows, i, title));
  const removeChap = (i: number) =>
    encoder.setFileChapters(file.path, removeChapter(chapterRows, i, file.duration_secs));
  const generateChap = () => {
    if (chapIntervalOk) encoder.setFileChapters(file.path, generateChapters(file.duration_secs, chapEvery));
  };
  const restoreChaps = () => encoder.setFileChapters(file.path, null);
  const mergeChap = (i: number) =>
    encoder.setFileChapters(file.path, mergeWithNext(chapterRows, i, file.duration_secs));

  // Décaler le début d'un chapitre (double-clic sur son timecode).
  const shiftChap = (i: number, secs: number) => {
    const next = shiftChapterStart(chapterRows, i, secs, file.duration_secs);
    if (next) encoder.setFileChapters(file.path, next);
    else encoder.log(
      `Chapitre ${i + 1} : début ${formatTimecodeMs(secs)} refusé (il doit rester entre les chapitres voisins et dans la durée du fichier)`,
      "warn",
    );
  };
  const badTimecode = (text: string) =>
    encoder.log(`Timecode illisible : « ${text} » (format attendu : 1:02:03 ou 1:02:03.250)`, "warn");

  // Import / export : derrière le bouton « ⋯ », dans le même style de menu que le clic droit sur une piste.
  let chapMenu = $state<{ x: number; y: number } | null>(null);
  function toggleChapMenu(e: MouseEvent) {
    if (chapMenu) { chapMenu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const MENU_W = 230, MENU_H = 110;
    chapMenu = {
      x: Math.max(4, Math.min(r.left, window.innerWidth - MENU_W - 4)),
      y: Math.max(4, Math.min(r.bottom + 2, window.innerHeight - MENU_H - 4)),
    };
  }
  const chapMenuDo = (fn: () => void) => { chapMenu = null; fn(); };
  // Menu en portail : fermé sur clic ailleurs (le bouton « ⋯ » gère lui-même son bascule), Échap, défilement…
  $effect(() => {
    if (!chapMenu) return;
    const onDown = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.(".tp-ctx") && !t?.closest?.("[data-chap-more]")) chapMenu = null;
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") chapMenu = null; };
    const close = () => { chapMenu = null; };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  });

  // Frise : un segment par chapitre, proportionnel à la durée du fichier. Survoler une ligne ou un segment
  // met l'autre en évidence.
  let chapHover = $state<number | null>(null);
  const chapStrip = $derived.by(() => {
    const total = file.duration_secs;
    if (!(total > 0)) return [];
    return chapterRows.map((c, i) => {
      const start = Math.min(Math.max(c.start_secs, 0), total);
      const end = Math.min(Math.max(c.end_secs, start), total);
      return { i, left: (start / total) * 100, width: Math.max(((end - start) / total) * 100, 0.3), start, title: c.title };
    });
  });

  // Ajouter un chapitre à un timecode précis.
  let addTimeInput = $state<HTMLInputElement | null>(null);
  let addOpen = $state(false);
  let addTime = $state("");
  let addTitle = $state("");
  let addError = $state("");
  function submitAdd() {
    const secs = parseTimecode(addTime);
    if (secs === null) { addError = "Timecode invalide (ex. 1:02:03 ou 12:30.500)."; return; }
    const next = addChapter(chapterRows, secs, addTitle, file.duration_secs);
    if (!next) {
      addError = "Impossible ici : début hors du fichier, déjà occupé par un chapitre, ou plafond atteint.";
      return;
    }
    encoder.setFileChapters(file.path, next);
    addTime = ""; addTitle = ""; addError = "";
  }
  // Demandes des raccourcis clavier (liste de fichiers) : consommées par le panneau du fichier visé.
  $effect(() => {
    const req = chapterActions.pending;
    if (!req || req.path !== file.path) return;
    untrack(() => {
      chapterActions.clear();
      if (Date.now() - req.at > CHAPTER_REQUEST_TTL_MS) return;
      if (req.action === "export") {
        if (chapterRows.length > 0) void exportChaps();
      } else if (!chaptersEditable) {
        // Pas de modification possible (lecture seule, fichier pas prêt) : rien à faire.
      } else if (req.action === "import") {
        void importChaps();
      } else {
        chaptersOpen = true;
        addOpen = true;
        addError = "";
        void tick().then(() => addTimeInput?.focus());
      }
    });
  });
  function onAddKey(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); submitAdd(); }
    else if (e.key === "Escape") { e.preventDefault(); addOpen = false; addError = ""; }
  }

  // Import / export des chapitres en fichier texte (format OGM de MKVToolNix ; l'import lit aussi « 0:00 Titre »).
  const stripExt = (name: string) => name.replace(/\.[^./\\]+$/, "");
  async function exportChaps() {
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      const path = await save({
        defaultPath: `${stripExt(file.filename)}.chapters.txt`,
        filters: [{ name: "Chapitres (texte)", extensions: ["txt"] }],
      });
      if (!path) return;
      await writeTextFile(path, exportChaptersText(chapterRows, file.duration_secs));
      encoder.log(`${chapterRows.length} chapitre(s) exporté(s) → ${path}`, "info");
    } catch (e) {
      encoder.log(`Export des chapitres impossible : ${e}`, "error");
    }
  }
  async function importChaps() {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      const path = await open({
        multiple: false,
        filters: [{ name: "Chapitres (texte)", extensions: ["txt", "chapters", "ogm"] }],
      });
      if (!path || Array.isArray(path)) return;
      const { chapters, skipped } = parseChaptersText(await readTextFile(path), file.duration_secs);
      if (chapters.length === 0) {
        encoder.log("Import des chapitres : aucun chapitre valide dans ce fichier", "warn");
        return;
      }
      encoder.setFileChapters(file.path, chapters);
      chaptersOpen = true;
      encoder.log(
        `${chapters.length} chapitre(s) importé(s)${skipped ? ` (${skipped} ligne(s) ignorée(s))` : ""} — les chapitres précédents sont remplacés`,
        skipped ? "warn" : "info",
      );
    } catch (e) {
      encoder.log(`Import des chapitres impossible : ${e}`, "error");
    }
  }

  // ── État lu depuis le store ────────────────────────────────────────────────
  let edits = $derived<FileTrackEdits>(encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS);

  let audioSel = $derived(encoder.fileSelAudio.get(file.path) ?? encoder.selAudio);
  let subSel = $derived(encoder.fileSelSubs.get(file.path) ?? encoder.selSubs);

  // Règle de langue seule (sert à savoir si une case cochée « s'écarte » de l'automatique)…
  let audioAuto = $derived(
    autoIncludedIndexes(file.streams, "audio", audioSel, encoder.audioOverrides[file.path]),
  );
  let subAuto = $derived(
    autoIncludedIndexes(file.streams, "subtitle", subSel, encoder.subOverrides[file.path]),
  );
  // … et ce qui part réellement dans la sortie (cases cochées à la main comprises).
  let audioIncluded = $derived(
    includedIndexes(file.streams, "audio", audioSel, encoder.audioOverrides[file.path], edits),
  );
  let subIncluded = $derived(
    includedIndexes(file.streams, "subtitle", subSel, encoder.subOverrides[file.path], edits),
  );

  // Réglages EFFECTIFS du fichier : préréglage propre au fichier, sinon réglages globaux.
  let settings = $derived(encoder.settingsFor(file.preset_id));
  let recapLine = $derived(profileRecapLine(settings));
  let recapTitle = $derived(profileRecap(settings).map((i) => `${i.label} : ${i.value}`).join("\n"));

  // ── Préréglage du fichier (même fonctionnement que le sélecteur de la toolbar) ──
  let allPresets = $derived(encoder.allEncodePresets());
  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");
  let globalPresetIcon = $derived(allPresets.find((p) => p.id === encoder.activePresetId)?.icon ?? null);
  let presetCell = $derived(filePresetCell(encoder.filePresetState(file), globalPresetLabel, globalPresetIcon));
  let presetName = $derived(presetCell.text);
  let presetIcon = $derived(presetIconByKey(presetCell.icon));
  /** Préréglage propre au fichier (null = réglages globaux, ou préréglage disparu). */
  let ownPresetId = $derived(presetCell.own ? (file.preset_id ?? null) : null);
  /** Choisi par les règles automatiques (et non à la main). */
  let presetAuto = $derived(presetCell.own && !!file.preset_auto);
  /** Même condition que le menu contextuel : impossible une fois le fichier en file / encodé. */
  let canPickPreset = $derived(!encoder.encoding && encoder.canSetFilePreset(file));

  function quickPresetSummary(p: { videoMode: string; crf: number; preset: string }): string {
    return p.videoMode === "copy" ? "copie sans réencodage" : `CRF ${p.crf} · ${p.preset.toUpperCase()}`;
  }

  /** `id` = préréglage propre au fichier, null = retour aux réglages globaux. */
  function choosePreset(id: string | null) {
    if (!canPickPreset) return;
    const changed = encoder.setFilePreset([file.path], id);
    const label = id ? (allPresets.find((p) => p.id === id)?.label ?? id) : null;
    if (changed === 0) {
      encoder.log(label ? `Préréglage « ${label} » déjà appliqué` : "Réglages globaux déjà appliqués", "info");
      return;
    }
    encoder.log(
      label
        ? `Préréglage « ${label} » appliqué à ${file.filename}`
        : `Réglages globaux rétablis sur ${file.filename}`,
      "success",
    );
  }
  let audioRules = $derived(resolveAudioRules(file.streams, settings.audioCodecRules));
  let subRules = $derived(resolveSubtitleRules(file.streams, encoder.subtitleCodecRules));

  let video = $derived(file.streams.find((s) => s.codec_type === "video"));
  // Titre et langue de la piste vidéo (corrigeables ; la vidéo reste toujours incluse).
  let videoEdit = $derived(video ? edits.edits[String(video.index)] : undefined);
  let videoLang = $derived(video ? videoLanguage(video, videoEdit) : "und");
  let videoTitle = $derived(videoEdit?.title ?? (video ? autoTitleOf(video) : ""));
  /** « und » d'abord, puis les langues habituelles ; la langue de la source est ajoutée si inconnue. */
  let videoLangOptions = $derived.by<[string, string][]>(() => {
    const list: [string, string][] = [["und", langName("und")], ...ASSIGNABLE_LANGS];
    const known = new Set(list.map(([code]) => code));
    for (const code of [video?.language, videoEdit?.language]) {
      if (code && !known.has(code)) { list.push([code, langName(code)]); known.add(code); }
    }
    return list;
  });
  let audioRows = $derived(rowsOf("audio", edits.audio_order));
  let subRows = $derived(rowsOf("subtitle", edits.sub_order));

  function rowsOf(kind: TrackKind, order: number[]): StreamInfo[] {
    return orderedIndexes(file.streams, kind, order)
      .map((i) => file.streams.find((s) => s.index === i))
      .filter((s): s is StreamInfo => !!s);
  }

  /** Aucune langue ne correspond et rien n'a été décidé à la main : le backend inclut tout l'audio. */
  let audioFallback = $derived(
    audioRows.length > 0 &&
      audioAuto.size === 0 &&
      !audioRows.some((s) => edits.edits[String(s.index)]?.included !== undefined),
  );

  let editCount = $derived(trackEditCount(edits));
  let extRows = $derived(file.external_subs ?? []);

  const groups = $derived([
    { kind: "audio" as TrackKind, label: "Audio", rows: audioRows, incl: audioIncluded, auto: audioAuto },
    { kind: "subtitle" as TrackKind, label: "Sous-titres", rows: subRows, incl: subIncluded, auto: subAuto },
  ]);

  // ── Avertissements (informatifs, ne bloquent rien) ────────────────────────
  // Calculés sur ce qui PART dans la sortie : drapeaux et titres effectifs, langues corrigées comprises.
  let warnings = $derived.by<Record<TrackKind, TrackWarning[]>>(() => {
    const build = (g: (typeof groups)[number]): TrackWarning[] => {
      const tracks: WarnTrack[] = g.rows
        .filter((s) => g.incl.has(s.index))
        .map((s) => ({
          index: s.index,
          lang: langOf(s),
          title: titleOf(s),
          isDefault: flagOf(s, "default"),
          isForced: flagOf(s, "forced"),
          // « Par défaut » posé à la main : le backend en fait alors la seule piste par défaut.
          defaultManual: edits.edits[String(s.index)]?.default === true,
          isHearingImpaired: attrOf(s, "hearing_impaired"),
          isVisualImpaired: attrOf(s, "visual_impaired"),
          isCommentary: attrOf(s, "commentary"),
        }));
      return trackWarnings(g.kind, tracks, langName, {
        // Audio : règle « piste par défaut » active. Sous-titres : langue par défaut présente en
        // sortie (ou « aucun »). Dans les deux cas c'est le backend qui désigne / retire le flag.
        defaultIsAutomatic: defaultIsAuto(g, tracks),
      });
    };
    return { audio: build(groups[0]), subtitle: build(groups[1]) };
  });
  /** Le backend désigne-t-il lui-même la piste par défaut de ce groupe (règle audio / langue de sous-titres) ? */
  function defaultIsAuto(g: (typeof groups)[number], tracks: readonly { lang: string }[]): boolean {
    return g.kind === "audio"
      ? settings.defaultAudioRules?.enabled === true
      : subDefaultIsAutomatic(settings.defaultSubLang, [...tracks.map((t) => t.lang), ...extRows.map((e) => e.language)]);
  }
  // Vue « Après » : les cases « Défaut » reflètent les drapeaux de la SOURCE. Quand une règle automatique va trancher
  // (et qu'aucune piste n'est désignée à la main) alors que la source en marque plusieurs, on le dit au lieu de
  // laisser croire que deux pistes sortiront « par défaut ».
  let autoDefaultHint = $derived.by<Record<TrackKind, boolean>>(() => {
    const f = (g: (typeof groups)[number]): boolean => {
      const inc = g.rows.filter((s) => g.incl.has(s.index));
      const manual = inc.some((s) => edits.edits[String(s.index)]?.default === true);
      const flagged = inc.filter((s) => flagOf(s, "default")).length;
      return !manual && flagged >= 2 && defaultIsAuto(g, inc.map((s) => ({ lang: langOf(s) })));
    };
    return { audio: f(groups[0]), subtitle: f(groups[1]) };
  });
  /** La vidéo est toujours incluse : sa langue « Indéfini » est signalée aussi. */
  let videoWarning = $derived<TrackWarning | null>(
    video && videoLang.trim().toLowerCase() in { und: 1, "": 1 }
      ? { code: "undefined_language", indexes: [video.index], message: "La piste vidéo a la langue « Indéfini » : attribuez-lui une langue." }
      : null,
  );
  let warnedIndexes = $derived(
    new Set(Object.values(warnings).flatMap((l) => l.flatMap((w) => w.indexes))),
  );

  // ── Écriture directe dans le store ────────────────────────────────────────
  function commit(next: FileTrackEdits) {
    // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé.
    encoder.setFileTrackEdits(file.path, normalizeTrackEdits(next, file.streams));
  }

  function langOf(s: StreamInfo): string {
    const ov = s.codec_type === "audio" ? encoder.audioOverrides : encoder.subOverrides;
    return ov[file.path]?.[s.index] ?? s.language;
  }

  /** La langue a été corrigée à la main (≠ langue lue dans la source). */
  function langOverridden(s: StreamInfo): boolean {
    return langOf(s) !== s.language;
  }

  // Langues proposées (sans « und »), dans l'ordre habituel de l'application.
  const ASSIGNABLE_LANGS = Object.entries(LANG_NAMES)
    .filter(([code]) => code !== "und")
    .sort(([a], [b]) => {
      const ai = LANG_ORDER.indexOf(a);
      const bi = LANG_ORDER.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });

  // Édition par double-clic sur le nom de la langue : un sélecteur s'ouvre sous la ligne.
  let langEditIndex = $state<number | null>(null);
  function startLangEdit(s: StreamInfo) {
    if (readonly) return;
    langEditIndex = s.index;
  }
  function closeLangEdit(s: StreamInfo) {
    if (langEditIndex === s.index) langEditIndex = null;
  }

  /**
   * Corrige la langue d'une piste (audio ou sous-titre) — mêmes `audioOverrides` / `subOverrides`
   * que le menu contextuel : nom de sortie ET métadonnées suivent.
   * Ce qui part dans la sortie ne bouge pas tout seul : la case de la piste est figée sur son état
   * actuel. Seule exception : une piste « und » à laquelle on attribue une langue est incluse
   * (c'est le but de la manœuvre).
   */
  function setTrackLang(s: StreamInfo, lang: string, wasIncluded: boolean) {
    if (readonly || lang === langOf(s)) return;
    const kind: TrackKind = s.codec_type === "audio" ? "audio" : "subtitle";
    const sel = kind === "audio" ? audioSel : subSel;
    const ov = kind === "audio" ? encoder.audioOverrides[file.path] : encoder.subOverrides[file.path];
    const keep = s.language === "und" && lang !== "und" ? true : wasIncluded;
    const next = keepIncludedOnLangChange(edits, file.streams, kind, s.index, keep, sel, ov, lang);
    if (kind === "audio") encoder.setAudioOverride(file.path, s.index, lang);
    else encoder.setSubOverride(file.path, s.index, lang);
    if (JSON.stringify(next) !== JSON.stringify(edits)) commit(next);
  }

  /**
   * Codec de la piste DANS LA SORTIE (onglet « Après ») : celui de la source si la piste est copiée,
   * sinon le codec cible de la règle du profil / de la correction de la piste (AC3 → AAC…).
   * `changed` = la piste est ré-encodée / convertie (le codec affiché diffère alors de la source).
   */
  function outputTech(s: StreamInfo): { text: string; changed: boolean; title: string } {
    const source = s.codec_name.toUpperCase();
    let codec = source;
    if (s.codec_type === "audio") {
      const rule = audioRules[String(s.index)];
      if (rule) {
        const eff = effectiveAudio(edits.edits[String(s.index)], rule);
        if (eff.action === "reencode") codec = CODEC_LABEL[eff.targetCodec];
      }
    } else if (s.codec_type === "subtitle") {
      const rule = subRules[String(s.index)];
      if (rule && rule.action !== "copy") codec = rule.targetCodec.toUpperCase();
    }
    const parts = [codec];
    if (s.codec_type === "audio" && s.channels) parts.push(CHANNELS[s.channels] ?? `${s.channels} ch`);
    const changed = codec !== source;
    return {
      text: parts.join(" · "),
      changed,
      title: changed ? `Ré-encodé : ${source} (source) → ${codec}` : `Copié tel quel (${source})`,
    };
  }

  // ── Inclusion ─────────────────────────────────────────────────────────────
  function toggleInclude(s: StreamInfo, incl: Set<number>, auto: Set<number>) {
    commit(setIncluded(edits, s.index, !incl.has(s.index), auto));
  }
  function setAll(kind: TrackKind, rows: StreamInfo[], on: boolean, auto: Set<number>) {
    let next = edits;
    for (const s of rows) next = setIncluded(next, s.index, on, auto);
    commit(next);
  }
  function resetKind(kind: TrackKind) {
    commit(clearIncluded(edits, file.streams, kind));
  }
  function kindHasManualInclude(rows: StreamInfo[]): boolean {
    return rows.some((s) => edits.edits[String(s.index)]?.included !== undefined);
  }

  // ── Ordre (sur toutes les pistes du type, cochées ou non) ─────────────────
  function move(kind: TrackKind, rows: StreamInfo[], from: number, to: number) {
    if (to < 0 || to >= rows.length) return;
    const next = moveItem(rows.map((r) => r.index), from, to);
    commit(kind === "audio" ? { ...edits, audio_order: next } : { ...edits, sub_order: next });
  }

  // ── Glisser-déposer ───────────────────────────────────────────────────────
  // Même mécanisme (pointer events) que le réordonnancement des fichiers ; le dépôt reste limité
  // au même type de piste (audio avec audio, sous-titres avec sous-titres).
  const tkey = (s: StreamInfo) => `${file.path}|${s.index}`;
  const drag = new RowDragController({
    isBlocked: () => readonly || editingIndex !== null || langEditIndex !== null,
    itemSelector: "[data-track-key]",
    itemKey: "trackKey",
    onDrop: (from, to) => {
      for (const g of groups) {
        const a = g.rows.findIndex((r) => tkey(r) === from);
        const b = g.rows.findIndex((r) => tkey(r) === to);
        if (a >= 0 && b >= 0) { move(g.kind, g.rows, a, b); return; }
      }
    },
  });
  onDestroy(() => drag.dispose());

  /** Repère de dépôt : trait au-dessus (on remonte la piste) ou en dessous (on la descend). */
  function dropClass(s: StreamInfo, rows: StreamInfo[], i: number): string {
    const dragged = drag.draggedPath;
    if (!drag.active || dragged === null || drag.dragOverPath !== tkey(s) || dragged === tkey(s)) return "";
    const from = rows.findIndex((r) => tkey(r) === dragged);
    if (from < 0) return "";
    return from < i ? "row--drop-after" : "row--drop-before";
  }

  /** Alt + ↑ / ↓ : équivalent clavier du glisser-déposer. */
  function onTrackKey(e: KeyboardEvent, s: StreamInfo, kind: TrackKind, rows: StreamInfo[], i: number) {
    if (!readonly && e.altKey && e.target === e.currentTarget && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      move(kind, rows, i, i + (e.key === "ArrowUp" ? -1 : 1));
      return;
    }
    onRowKey(e, s);
  }

  // ── Titre ─────────────────────────────────────────────────────────────────
  // Titre AUTOMATIQUE : celui que la sortie aura sans correction (mode des titres du profil,
  // codec mis à jour si la piste est ré-encodée : « JP FLAC 2.0 » → « JP AAC 2.0 »).
  function autoTitleOf(s: StreamInfo): string {
    return autoTrackTitle(s, {
      lang: langOf(s),
      mode: settings.trackTitleMode,
      videoMode: settings.videoMode,
      audioRule: audioRules[String(s.index)],
      subtitleRule: subRules[String(s.index)],
    });
  }
  function titleOf(s: StreamInfo): string {
    return edits.edits[String(s.index)]?.title ?? autoTitleOf(s);
  }
  function setTitle(s: StreamInfo, value: string) {
    // Identique au titre automatique → plus de correction (la règle automatique reprend la main).
    commit(patchEdit(edits, s.index, { title: value === autoTitleOf(s) ? undefined : value }));
  }
  // Édition par double-clic : le titre est affiché en texte, un champ n'apparaît que le temps
  // de la modification (Entrée / clic ailleurs = valider, Échap = annuler).
  let editingIndex = $state<number | null>(null);
  let cancelEdit = false;
  function startEdit(s: StreamInfo, canEdit: boolean) {
    if (!canEdit) return;
    cancelEdit = false;
    editingIndex = s.index;
  }
  function finishEdit(s: StreamInfo, value: string) {
    if (editingIndex !== s.index) return;
    editingIndex = null;
    if (!cancelEdit) setTitle(s, value);
    cancelEdit = false;
  }
  function focusSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
  function resetTitle(s: StreamInfo) {
    commit(patchEdit(edits, s.index, { title: undefined }));
  }
  function titleHint(s: StreamInfo): string {
    if (edits.edits[String(s.index)]?.title !== undefined) return "Titre imposé à la main";
    const auto = autoTitleOf(s);
    return auto !== (s.title ?? "") ? `Mis à jour selon le profil (source : « ${s.title ?? ""} »)` : "Titre de la source";
  }

  // ── Drapeaux ──────────────────────────────────────────────────────────────
  function flagOf(s: StreamInfo, field: "default" | "forced"): boolean {
    return shownFlag(edits.edits[String(s.index)], field, sourceFlags(file.stream_extras, s.index));
  }
  function toggleDefault(s: StreamInfo, incl: Set<number>, rows: StreamInfo[]) {
    // La piste « défaut » est la seule de son type : seules les pistes de la sortie sont concernées.
    const siblings = rows.filter((r) => incl.has(r.index)).map((r) => r.index);
    commit(setDefaultFlag(edits, s.index, !flagOf(s, "default"), siblings));
  }
  function toggleForced(s: StreamInfo) {
    const next = !flagOf(s, "forced");
    const src = sourceFlags(file.stream_extras, s.index).forced ?? false;
    commit(patchEdit(edits, s.index, { forced: next === src ? undefined : next }));
  }

  /** Drapeau d'attribut (SDH, audiodescription, commentaire, langue originale) tel que sorti. */
  function attrOf(s: StreamInfo, attr: AttrFlag): boolean {
    return shownAttrFlag(edits.edits[String(s.index)], attr, file.stream_extras, s.index);
  }
  function toggleAttr(s: StreamInfo, attr: AttrFlag) {
    if (readonly) return;
    commit(setAttrFlag(edits, s.index, attr, !attrOf(s, attr), file.stream_extras));
  }

  function isEdited(s: StreamInfo): boolean {
    return edits.edits[String(s.index)] !== undefined;
  }

  // ── Piste vidéo : titre et langue ─────────────────────────────────────────
  function onVideoTitle(value: string) {
    if (readonly || !video) return;
    commit(setVideoTitle(edits, video, value.trim(), autoTitleOf(video)));
  }
  function onVideoLang(code: string) {
    if (readonly || !video) return;
    commit(setVideoLanguage(edits, video, code));
  }
  function resetVideo() {
    if (readonly || !video) return;
    commit(clearVideoSettings(edits, video.index));
  }

  function resetAll() {
    encoder.clearFileTrackEdits(file.path);
  }

  // ── Sous-titres externes ──────────────────────────────────────────────────
  /** Le store arrondit et borne la valeur (millisecondes). */
  function setExtOffset(path: string, ms: number) {
    filesStore.updateExternalSubOffset(file.path, path, Number.isFinite(ms) ? ms : 0);
  }
  function removeExt(path: string) {
    filesStore.removeExternalSub(file.path, path);
  }
  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

  // ── Piste sélectionnée (volet de droite) + sélection multiple ──────────────
  // Un clic sur une ligne affiche, à droite, les détails techniques de la piste et — pour
  // l'audio / les sous-titres — ses réglages propres (traitement, codec, décalage…).
  // Ctrl/Cmd+clic ajoute ou retire une piste, Maj+clic prend la plage depuis la dernière piste
  // cliquée : dès que 2 pistes (ou plus) sont sélectionnées, le volet de droite devient la barre
  // d'actions groupées (langue, drapeaux, inclure / exclure, décalage).
  let selectedIndex = $state<number | null>(null);
  let selection = $state<TrackSelection>(EMPTY_SELECTION);
  // Par défaut (aucun clic, ou piste disparue), le volet montre la vidéo.
  let selected = $derived(
    (selectedIndex === null ? undefined : file.streams.find((s) => s.index === selectedIndex)) ?? video ?? null,
  );

  /** Pistes sélectionnables (audio puis sous-titres), dans l'ordre d'AFFICHAGE. */
  let displayRows = $derived<StreamInfo[]>([...audioRows, ...subRows]);
  let displayOrder = $derived(displayRows.map((s) => s.index));
  /** Pistes de la sélection multiple, dans l'ordre d'affichage (les pistes disparues sont ignorées). */
  let bulkTargets = $derived<StreamInfo[]>(
    pruneSelection(selection, displayOrder)
      .map((i) => file.streams.find((s) => s.index === i))
      .filter((s): s is StreamInfo => !!s),
  );
  let bulk = $derived(bulkTargets.length >= 2);
  const isPicked = (s: StreamInfo) => bulkTargets.some((b) => b.index === s.index);
  /** Ligne mise en évidence : toute la sélection multiple, sinon la piste active. */
  const rowSelected = (s: StreamInfo) => (bulk ? isPicked(s) : selected?.index === s.index);

  function selectOnly(s: StreamInfo) {
    selectedIndex = s.index;
    selection = displayOrder.includes(s.index) ? { picked: [s.index], anchor: s.index } : EMPTY_SELECTION;
  }

  /** Un clic sur un contrôle de la ligne (case, bouton, champ) ne change pas la sélection. */
  function onRowClick(e: MouseEvent, s: StreamInfo) {
    if (drag.consumeSuppressedClick()) return;
    if ((e.target as HTMLElement).closest("button, input, label, textarea, select")) return;
    pickRow(s, e.ctrlKey || e.metaKey, e.shiftKey);
  }
  function pickRow(s: StreamInfo, ctrl: boolean, shift: boolean) {
    if (!displayOrder.includes(s.index)) return selectOnly(s); // vidéo : jamais en sélection multiple
    selection = clickSelection(selection, displayOrder, s.index, { ctrl, shift }, selected?.index ?? null);
    selectedIndex = s.index;
  }
  /** ↑ / ↓ : focus (et sélection) de la piste voisine ; Maj + flèche étend la sélection. */
  function moveRowFocus(el: HTMLElement, dir: 1 | -1, extend: boolean) {
    const rows = [...(el.closest("ul")?.querySelectorAll<HTMLElement>(":scope > li.row") ?? [])];
    const next = rows[rows.indexOf(el) + dir];
    if (!next) return;
    const target = file.streams.find((x) => String(x.index) === next.dataset.streamIndex);
    if (target) {
      if (extend && displayOrder.includes(target.index)) pickRow(target, false, true);
      else selectOnly(target);
    }
    next.focus();
    next.scrollIntoView({ block: "nearest" });
  }
  /** Espace : inclut / exclut la piste (ou toute la sélection multiple si la piste en fait partie). */
  function toggleIncludeByKey(s: StreamInfo) {
    if (readonly || s.codec_type === "video") return;
    const g = groups.find((x) => x.kind === kindOf(s));
    if (!g) return;
    if (bulk && isPicked(s)) bulkInclude(!g.incl.has(s.index));
    else toggleInclude(s, g.incl, g.auto);
  }
  function onRowKey(e: KeyboardEvent, s: StreamInfo) {
    if (e.target !== e.currentTarget) return;
    // Les touches gérées ici ne doivent pas atteindre les raccourcis globaux (↑/↓ et Espace
    // naviguent / cochent dans la liste de fichiers, F2 renomme le fichier).
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
    if (plain && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      e.stopPropagation();
      moveRowFocus(e.currentTarget as HTMLElement, e.key === "ArrowDown" ? 1 : -1, e.shiftKey);
    } else if (plain && !e.shiftKey && e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      toggleIncludeByKey(s);
    } else if (!e.shiftKey && e.key === "F2") {
      e.preventDefault();
      e.stopPropagation();
      if (s.codec_type !== "video") startEdit(s, !readonly);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pickRow(s, e.ctrlKey || e.metaKey, e.shiftKey);
    } else if (e.key === "Escape" && bulk) {
      e.preventDefault();
      selectOnly(s);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && displayOrder.includes(s.index)) {
      // Ctrl+A : toutes les pistes du même type que la piste ciblée.
      e.preventDefault();
      selectKind(s.codec_type === "audio" ? "audio" : "subtitle", s.index);
    }
  }
  function selectKind(kind: TrackKind, focus?: number) {
    const rows = kind === "audio" ? audioRows : subRows;
    selection = { picked: rows.map((r) => r.index), anchor: focus ?? rows[0]?.index ?? null };
    if (focus !== undefined) selectedIndex = focus;
  }
  /** « Tout sélectionner en FR » : les pistes du même type et de la même langue effective. */
  function selectSameLang(s: StreamInfo) {
    const kind: TrackKind = s.codec_type === "audio" ? "audio" : "subtitle";
    const ov = kind === "audio" ? encoder.audioOverrides[file.path] : encoder.subOverrides[file.path];
    const idx = indexesWithLang(file.streams, kind, langOf(s), ov);
    const ordered = displayOrder.filter((i) => idx.includes(i));
    selection = { picked: ordered, anchor: s.index };
    selectedIndex = s.index;
  }

  let selEdit = $derived(selected ? edits.edits[String(selected.index)] : undefined);
  let selRule = $derived(selected?.codec_type === "audio" ? audioRules[String(selected.index)] : undefined);
  let selAudio = $derived(selRule ? effectiveAudio(selEdit, selRule) : null);
  let selSubRule = $derived(selected?.codec_type === "subtitle" ? subRules[String(selected.index)] : undefined);
  let selIncluded = $derived(
    !selected
      ? false
      : selected.codec_type === "audio"
        ? audioIncluded.has(selected.index)
        : selected.codec_type === "subtitle"
          ? subIncluded.has(selected.index)
          : true,
  );
  // Résultat en sortie de la piste sélectionnée (onglet « Après ») : ce que le préréglage et les
  // corrections donneront. Les informations de la source sont dans l'onglet « Avant ».
  let selOutput = $derived.by<DetailLine[]>(() => {
    const sel = selected;
    if (!sel) return [];
    if (sel.codec_type === "video") {
      const vlines = videoOutputLines(settings, file.crf_override);
      if (videoEdit?.language !== undefined) vlines.push({ label: "Langue", value: langName(videoLang) });
      if (videoEdit?.title !== undefined) vlines.push({ label: "Titre", value: videoTitle || "Sans titre" });
      return vlines;
    }
    const lines: DetailLine[] = [{ label: "Sortie", value: selIncluded ? "incluse" : "exclue" }];
    if (!selIncluded) return lines;
    if (sel.codec_type === "audio" && selAudio) {
      lines.push({
        label: "Format",
        value: audioOutputFormat(sel, selAudio, settings.audioBitrate, (c) => CODEC_LABEL[c as AudioCodec] ?? c.toUpperCase()),
      });
    }
    lines.push({ label: "Langue", value: langName(langOf(sel)) });
    lines.push({ label: "Titre", value: titleOf(sel) || "Sans titre" });
    lines.push({ label: "Défaut", value: flagOf(sel, "default") ? "oui" : "non" });
    lines.push({ label: "Forcé", value: flagOf(sel, "forced") ? "oui" : "non" });
    const attrs = activeAttrLabels(edits.edits[String(sel.index)], file.stream_extras, sel.index, sel.codec_type);
    if (attrs.length) lines.push({ label: "Attributs", value: attrs.join(" · ") });
    const delay = delayOf(sel);
    if (delay) lines.push({ label: "Décalage", value: formatDelayMs(delay) });
    return lines;
  });

  // ── Réglages audio par piste ──────────────────────────────────────────────
  const CODEC_LABEL: Record<AudioCodec, string> = { aac: "AAC", ac3: "AC-3", opus: "Opus" };

  /** Copier / ré-encoder. Revenir à l'action de la règle du profil retire la correction. */
  function setAudioAction(s: StreamInfo, action: "copy" | "reencode") {
    const rule = audioRules[String(s.index)];
    if (!rule) return;
    commit(
      patchEdit(edits, s.index, {
        audio_action: action === rule.action ? undefined : action,
        // Copier n'a pas de codec cible : un choix de codec antérieur n'a plus de sens.
        ...(action === "copy" ? { audio_codec: undefined } : {}),
      }),
    );
  }
  function setAudioCodec(s: StreamInfo, codec: AudioCodec) {
    const rule = audioRules[String(s.index)];
    if (!rule) return;
    commit(patchEdit(edits, s.index, { audio_codec: codec === rule.targetCodec ? undefined : codec }));
  }
  function setNormalize(s: StreamInfo, on: boolean) {
    commit(patchEdit(edits, s.index, { normalize: on ? true : undefined }));
  }
  /** Décalage de synchronisation (ms) d'une piste audio ou d'un sous-titre interne. */
  function setDelay(s: StreamInfo, ms: number) {
    commit(setTrackDelay(edits, s.index, s.codec_type, ms));
  }
  function delayOf(s: StreamInfo): number {
    return trackDelayMs(edits.edits[String(s.index)], s.codec_type);
  }
  /** Normalisation du volume demandée sur cette piste (petite pastille dans la colonne Codec). */
  function isNormalized(s: StreamInfo): boolean {
    return s.codec_type === "audio" && edits.edits[String(s.index)]?.normalize === true;
  }

  // ── Actions groupées (sélection multiple) ─────────────────────────────────
  // Chaque action reprend la règle de son équivalent « une piste » et n'écrit qu'UNE fois dans
  // le store (un seul `commit`, donc un seul recalcul / une seule entrée d'historique).
  const kindOf = (s: StreamInfo): TrackKind => (s.codec_type === "audio" ? "audio" : "subtitle");
  const targetsOf = (kind: TrackKind, from: StreamInfo[] = bulkTargets) => from.filter((s) => kindOf(s) === kind);
  const idxOf = (list: StreamInfo[]) => list.map((s) => s.index);

  function bulkInclude(on: boolean, from: StreamInfo[] = bulkTargets) {
    if (readonly) return;
    let next = edits;
    for (const g of groups) next = setIncludedMany(next, idxOf(targetsOf(g.kind, from)), on, g.auto);
    commit(next);
  }
  /** Seules les pistes de la sortie portent des drapeaux (même règle que les boutons de ligne). */
  const flaggable = (from: StreamInfo[]) =>
    from.filter((s) => (kindOf(s) === "audio" ? audioIncluded : subIncluded).has(s.index));
  function bulkForced(on: boolean, from: StreamInfo[] = bulkTargets) {
    if (readonly) return;
    commit(setForcedMany(edits, idxOf(flaggable(from)), on, file.stream_extras));
  }
  /** Pistes de la sortie auxquelles ce drapeau d'attribut s'applique (selon leur type). */
  const attrTargets = (attr: AttrFlag, from: StreamInfo[]) => {
    const def = ATTR_FLAGS.find((a) => a.field === attr);
    return flaggable(from).filter((s) => (def?.kinds as readonly string[] | undefined)?.includes(s.codec_type));
  };
  function bulkAttr(attr: AttrFlag, on: boolean, from: StreamInfo[] = bulkTargets) {
    if (readonly) return;
    commit(setAttrFlagMany(edits, idxOf(attrTargets(attr, from)), attr, on, file.stream_extras));
  }
  function bulkDefaultOff(from: StreamInfo[] = bulkTargets) {
    if (readonly) return;
    commit(clearDefaultMany(edits, idxOf(flaggable(from))));
  }
  /** Une seule piste « par défaut » par type : possible si chaque type n'a qu'une piste visée. */
  function canBulkDefault(from: StreamInfo[] = bulkTargets): boolean {
    const f = flaggable(from);
    return f.length > 0 && f.length === from.length && groups.every((g) => targetsOf(g.kind, f).length <= 1);
  }
  function bulkDefaultOn(from: StreamInfo[] = bulkTargets) {
    if (readonly || !canBulkDefault(from)) return;
    let next = edits;
    for (const g of groups) {
      const pick = targetsOf(g.kind, from)[0];
      if (!pick) continue;
      const siblings = g.rows.filter((r) => g.incl.has(r.index)).map((r) => r.index);
      next = setDefaultFlag(next, pick.index, true, siblings);
    }
    commit(next);
  }
  function bulkLang(lang: string, from: StreamInfo[] = bulkTargets) {
    if (readonly) return;
    let next = edits;
    for (const s of from) {
      if (lang === langOf(s)) continue;
      const kind = kindOf(s);
      const ov = kind === "audio" ? encoder.audioOverrides[file.path] : encoder.subOverrides[file.path];
      const wasIncluded = (kind === "audio" ? audioIncluded : subIncluded).has(s.index);
      // Même règle qu'une piste seule : ce qui part dans la sortie ne bouge pas tout seul ;
      // une piste « und » qui reçoit une langue est incluse.
      const keep = s.language === "und" && lang !== "und" ? true : wasIncluded;
      next = keepIncludedOnLangChange(next, file.streams, kind, s.index, keep, kind === "audio" ? audioSel : subSel, ov, lang);
      if (kind === "audio") encoder.setAudioOverride(file.path, s.index, lang);
      else encoder.setSubOverride(file.path, s.index, lang);
    }
    if (JSON.stringify(next) !== JSON.stringify(edits)) commit(next);
  }
  function bulkDelay(ms: number, from: StreamInfo[] = bulkTargets) {
    if (readonly) return;
    commit(setDelayMany(edits, from, ms));
  }

  /** Décalage commun de la sélection (null = valeurs différentes) — pour pré-remplir le champ. */
  let bulkDelayShared = $derived.by<number | null>(() => {
    const vals = bulkTargets.map((s) => delayOf(s));
    return vals.length > 0 && vals.every((v) => v === vals[0]) ? vals[0] : null;
  });
  /** Langue commune de la sélection (null = langues différentes). */
  let bulkLangShared = $derived.by<string | null>(() => {
    const langs = bulkTargets.map((s) => langOf(s));
    return langs.length > 0 && langs.every((l) => l === langs[0]) ? langs[0] : null;
  });
  let bulkSummary = $derived.by(() => {
    const a = targetsOf("audio").length;
    const s = targetsOf("subtitle").length;
    return [a ? `${a} audio` : "", s ? `${s} sous-titre${s > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
  });

  // ── Menu contextuel (clic droit sur une piste) ────────────────────────────
  // Agit sur la sélection : clic droit sur une piste hors sélection → elle devient la sélection.
  let ctx = $state<{ x: number; y: number; index: number } | null>(null);
  // (openCtx fait toujours de la piste visée une partie de la sélection.)
  let ctxTargets = $derived<StreamInfo[]>(
    !ctx ? [] : bulk ? bulkTargets : file.streams.filter((s) => s.index === ctx!.index),
  );
  let ctxTrack = $derived(ctx ? (file.streams.find((s) => s.index === ctx!.index) ?? null) : null);

  function openCtx(e: MouseEvent, s: StreamInfo) {
    if (readonly) return;
    e.preventDefault();
    if (!isPicked(s) || !bulk) selectOnly(s);
    // Menu ouvert au clavier (touche « menu » / Maj+F10) : pas de coordonnées → sous la ligne.
    const keyboard = e.clientX === 0 && e.clientY === 0;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const MENU_W = 230, MENU_H = 270;
    const x = keyboard ? r.left + 24 : e.clientX;
    const y = keyboard ? r.bottom : e.clientY;
    ctx = {
      x: Math.max(4, Math.min(x, window.innerWidth - MENU_W - 4)),
      y: Math.max(4, Math.min(y, window.innerHeight - MENU_H - 4)),
      index: s.index,
    };
  }
  /** Exécute une action du menu puis le ferme. */
  function ctxDo(fn: () => void) { fn(); ctx = null; }
  // Le menu est dans un portail : on le ferme sur clic ailleurs, Échap, défilement ou redimensionnement.
  $effect(() => {
    if (!ctx) return;
    const onDown = (e: Event) => { if (!(e.target as HTMLElement | null)?.closest?.(".tp-ctx")) ctx = null; };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") ctx = null; };
    const close = () => { ctx = null; };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  });
  function focusFirst(node: HTMLElement) {
    node.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }
  function onCtxKey(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }
</script>

<!-- En-tête des colonnes (au-dessus de chaque groupe de pistes) : même grille que les lignes. -->
{#snippet colsHead()}
  <li class="cols-head" aria-hidden="true">
    <span></span>
    <span></span>
    <span>Codec</span>
    <span>Langue</span>
    <span>Titre</span>
    <span class="ch-c">Défaut</span>
    <span class="ch-c">Forcé</span>
    <span class="ch-r">Délai</span>
    <span class="ch-r">ID</span>
    <span></span>
  </li>
{/snippet}

<!-- Attributs d'une piste : SDH, audiodescription, commentaire, langue originale. -->
{#snippet attrFlagsField(sel: StreamInfo)}
  <div class="attr-list" role="group" aria-label="Attributs de la piste #{sel.index}">
    {#each attrFlagsFor(sel.codec_type) as a (a.field)}
      {@const on = attrOf(sel, a.field)}
      {@const src = sourceAttrFlag(file.stream_extras, sel.index, a.field) ?? false}
      <button
        type="button"
        class="attr-btn"
        class:attr-btn--on={on}
        aria-pressed={on}
        disabled={readonly || !selIncluded}
        title={on === src ? a.hint : `${a.hint} (source : ${src ? "oui" : "non"})`}
        onclick={() => toggleAttr(sel, a.field)}
      >{#if on}<Check class="w-3 h-3" />{/if}{a.label}</button>
    {/each}
  </div>
{/snippet}

<!-- Champ « Décalage » (ms) d'une piste audio ou d'un sous-titre interne. -->
{#snippet delayField(sel: StreamInfo)}
  <div class="field">
    <label class="field-label" for="trk-delay">Décalage</label>
    <span
      class="ext-offset"
      title="Décalage de synchronisation en millisecondes : positif = plus tard, négatif = plus tôt. La piste reste copiée (aucun ré-encodage)."
    >
      <input
        id="trk-delay"
        type="number"
        class="offset-input offset-input--ms"
        step="50"
        min="-600000"
        max="600000"
        placeholder="0"
        disabled={readonly}
        value={delayOf(sel)}
        onchange={(e) => {
          const input = e.currentTarget as HTMLInputElement;
          setDelay(sel, input.valueAsNumber);
          // Valeur réellement retenue (bornée / arrondie).
          input.value = String(delayOf(sel));
        }}
      />
      <span>ms</span>
    </span>
  </div>
{/snippet}

<div class="panel" class:panel--ro={readonly} aria-label="Pistes — {file.filename}">
  <div class="panel-head">
    <span class="panel-title">Pistes du fichier</span>
    <div class="tabs" role="tablist" aria-label="Vue du fichier">
      {#each TABS as t (t.id)}
        <button
          type="button"
          role="tab"
          class="tab"
          class:tab--on={tab === t.id}
          aria-selected={tab === t.id}
          tabindex={tab === t.id ? 0 : -1}
          title={t.hint}
          onclick={() => (tab = t.id)}
          onkeydown={onTabKey}
        >{t.label}</button>
      {/each}
    </div>
    {#if tab === "after" && editCount > 0}
      <span class="badge badge--on" title="Corrections par rapport aux règles automatiques">
        {editCount} correction{editCount > 1 ? "s" : ""}
      </span>
    {/if}
    <span class="spacer"></span>
    {#if tab === "after" && !readonly && !bulk && displayRows.length > 1}
      <span class="ro-note" title="Ctrl/Cmd + clic : ajouter ou retirer une piste · Maj + clic : plage · Ctrl + A : tout le type · clic droit : menu">
        Ctrl / Maj + clic : sélection multiple
      </span>
    {/if}
    {#if tab === "before"}
      <span class="ro-note">Fichier source — lecture seule</span>
    {:else if readonly}
      <span class="ro-note">Lecture seule (fichier non prêt)</span>
    {:else if editCount > 0}
      <button type="button" class="link-btn" onclick={resetAll} title="Tout remettre aux règles automatiques">
        <RotateCcw class="w-3 h-3" /> Tout réinitialiser
      </button>
    {/if}
  </div>

  {#if tab === "before"}
    <TrackSourceView {file} />
  {:else}
  <div class="split">
  <div class="list-col">
  <ul class="list" aria-label="Pistes">
    <!-- Vidéo : toujours conservée ; titre et langue réglables dans le volet de droite -->
    {#if video}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
      <li
        class="row row--video"
        class:row--edited={hasVideoSettings(videoEdit)}
        class:row--selected={rowSelected(video)}
        tabindex="0"
        data-stream-index={video.index}
        aria-label="Détails de la piste vidéo"
        onclick={(e) => onRowClick(e, video)}
        onkeydown={(e) => onRowKey(e, video)}
      >
        <input type="checkbox" class="chk" checked disabled aria-label="Vidéo (toujours incluse)" />
        <span class="kind-ico" title="Vidéo"><Film class="w-3.5 h-3.5" /></span>
        <div class="cell cell--codec">
          <span class="tech" title={video.codec_name.toUpperCase()}>
            {video.codec_name.toUpperCase()}{video.width && video.height ? ` · ${video.width}×${video.height}` : ""}
          </span>
        </div>
        <div class="cell cell--lang">
          <span
            class="lang"
            class:lang--over={videoEdit?.language !== undefined}
            title={videoEdit?.language !== undefined ? `Langue de la vidéo : ${langName(videoLang)}` : ""}
          >Vidéo</span>
        </div>
        <div class="recap">
          {#if canPickPreset}
            <!-- Même sélecteur que la toolbar, appliqué à CE fichier uniquement -->
            <Popover positioning={{ placement: "bottom-start" }}>
              <Popover.Trigger
                class="badge badge--on tp-preset-pick"
                title="{presetCell.title} — cliquer pour changer de préréglage"
                aria-label="Préréglage du fichier : {presetName}"
              >
                {#if presetIcon}
                  {@const PIcon = presetIcon.component}
                  <PIcon class="tp-preset-ico" />
                {:else}
                  <SlidersHorizontal class="tp-preset-ico" />
                {/if}
                <span class="tp-preset-label">{presetName}</span>
                {#if presetAuto}<span class="tp-auto-tag">Auto</span>{/if}
                <ChevronDown class="tp-preset-chev" />
              </Popover.Trigger>
              <Portal>
                <Popover.Positioner>
                  <Popover.Content class="history-popover tp-popover">
                    <p class="history-header">Préréglage du fichier</p>
                    <Popover.CloseTrigger
                      onclick={() => choosePreset(null)}
                      class="history-item tp-item {ownPresetId === null ? 'history-item--active' : ''}"
                      title="Retirer le préréglage propre au fichier"
                    >
                      <SlidersHorizontal class="tp-item-icon" />
                      <span class="tp-item-label">Réglages globaux</span>
                      <span class="tp-item-hint">{globalPresetLabel}</span>
                      {#if ownPresetId === null}<Check class="history-check" />{/if}
                    </Popover.CloseTrigger>
                    {#each allPresets as p (p.id)}
                      {@const ItemIcon = presetIconByKey(p.icon)?.component ?? SlidersHorizontal}
                      <Popover.CloseTrigger
                        onclick={() => choosePreset(p.id)}
                        class="history-item tp-item {ownPresetId === p.id ? 'history-item--active' : ''}"
                        title={p.description ?? p.label}
                      >
                        <ItemIcon class="tp-item-icon" />
                        <span class="tp-item-label">{p.label}</span>
                        <span class="tp-item-hint">{quickPresetSummary(p)}</span>
                        {#if ownPresetId === p.id}<Check class="history-check" />{/if}
                      </Popover.CloseTrigger>
                    {/each}
                  </Popover.Content>
                </Popover.Positioner>
              </Portal>
            </Popover>
          {:else}
            <span class="badge badge--on recap-name" title={presetCell.title}>{presetName}</span>
          {/if}
          <span class="recap-line" title={recapTitle}>{recapLine}</span>
        </div>
        <span class="cell cell--id">{video.index}</span>
        <span></span>
      </li>
      {#if videoWarning}
        <li class="note note--warn" role="status" data-warn={videoWarning.code}>
          <TriangleAlert class="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{videoWarning.message}</span>
        </li>
      {/if}
    {/if}

    {#each groups as group (group.kind)}
      {#if group.rows.length > 0}
        <li class="group-head">
          <span class="group-label">
            {#if group.kind === "audio"}
              <Headphones class="w-3 h-3 opacity-70" />
            {:else}
              <MessageSquare class="w-3 h-3 opacity-70" />
            {/if}
            {group.label}
            <span class="badge badge--pill">{group.incl.size}/{group.rows.length}</span>
            {#if autoDefaultHint[group.kind]}
              <span
                class="badge"
                title="Une règle automatique désignera la piste par défaut à l'encodage. Les cases « Défaut » ci-dessous reflètent les drapeaux de la source."
              >Défaut auto</span>
            {/if}
          </span>
          {#if !readonly}
            <span class="group-tools">
              <button type="button" class="link-btn" onclick={() => setAll(group.kind, group.rows, true, group.auto)} title="Inclure toutes les pistes de ce type dans la sortie">Tout</button>
              <button type="button" class="link-btn" onclick={() => setAll(group.kind, group.rows, false, group.auto)} title="Exclure toutes les pistes de ce type de la sortie">Aucun</button>
              <button
                type="button"
                class="link-btn"
                disabled={!kindHasManualInclude(group.rows)}
                onclick={() => resetKind(group.kind)}
                title="Rendre les cases à la règle de langue"
              >Auto</button>
            </span>
          {/if}
        </li>
        {@render colsHead()}

        {#each group.rows as s, i (s.index)}
          {@const on = group.incl.has(s.index)}
          {@const out = outputTech(s)}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
          <li
            class="row {isEdited(s) ? 'row--edited' : ''} {on ? '' : 'row--off'} {dropClass(s, group.rows, i)}"
            class:row--selected={rowSelected(s)}
            class:row--warn={on && warnedIndexes.has(s.index)}
            class:row--dragging={drag.active && drag.draggedPath === tkey(s)}
            class:row--draggable={!readonly}
            data-track-key={tkey(s)}
            data-stream-index={s.index}
            tabindex="0"
            aria-label="Détails de la piste #{s.index}{readonly ? '' : ' — ↑ ↓ pour naviguer, Espace pour inclure ou exclure, F2 pour renommer, Alt + flèches pour réordonner, Ctrl ou Maj + clic pour sélectionner plusieurs pistes'}"
            aria-current={rowSelected(s) ? "true" : undefined}
            onclick={(e) => onRowClick(e, s)}
            oncontextmenu={(e) => openCtx(e, s)}
            onkeydown={(e) => onTrackKey(e, s, group.kind, group.rows, i)}
            onpointerdown={(e) => { if (!readonly) drag.arm(e, tkey(s)); }}
          >
            <input
              type="checkbox"
              class="chk"
              checked={on}
              disabled={readonly}
              onchange={() => toggleInclude(s, group.incl, group.auto)}
              aria-label="Inclure la piste {group.label.toLowerCase()} #{s.index}"
              title={on ? "Incluse dans la sortie" : "Exclue de la sortie"}
            />

            <span class="kind-ico" title={group.label}>
              {#if group.kind === "audio"}<Headphones class="w-3.5 h-3.5" />{:else}<MessageSquare class="w-3.5 h-3.5" />{/if}
            </span>

            <div class="cell cell--codec">
              <span class="tech" class:tech--new={out.changed} title={out.title}>{out.text}</span>
              {#if isNormalized(s)}
                <span class="badge chip" title="Volume normalisé (EBU R128) — la piste est ré-encodée">Norm.</span>
              {/if}
            </div>

            <div class="cell cell--lang">
              {#if langEditIndex === s.index}
                <Popover
                  open={true}
                  positioning={{ placement: "bottom-start" }}
                  onOpenChange={(d) => { if (!d.open) closeLangEdit(s); }}
                >
                  <Popover.Anchor class="tp-anchor">
                    <span class="lang lang--editing">{langName(langOf(s))}</span>
                  </Popover.Anchor>
                  <Portal>
                    <Popover.Positioner>
                      <Popover.Content class="history-popover tp-popover tp-lang-popover">
                        <p class="history-header tp-head-wide">Langue de la piste #{s.index}</p>
                        {#if langOverridden(s)}
                          <Popover.CloseTrigger
                            onclick={() => setTrackLang(s, s.language, on)}
                            class="history-item tp-item tp-item--wide"
                            title="Annuler la correction et reprendre la langue lue dans le fichier"
                          >
                            <RotateCcw class="tp-item-icon" />
                            <span class="tp-item-label">Source</span>
                            <span class="tp-item-hint">{langName(s.language)}</span>
                          </Popover.CloseTrigger>
                        {/if}
                        {#each ASSIGNABLE_LANGS as [code, name] (code)}
                          {@const current = code === langOf(s)}
                          <Popover.CloseTrigger
                            onclick={() => setTrackLang(s, code, on)}
                            class="history-item tp-item {current ? 'history-item--active' : ''}"
                          >
                            <span class="tp-lang-code">{code.toUpperCase()}</span>
                            <span class="tp-item-label">{name}</span>
                            {#if current}<Check class="history-check" />{/if}
                          </Popover.CloseTrigger>
                        {/each}
                      </Popover.Content>
                    </Popover.Positioner>
                  </Portal>
                </Popover>
              {:else}
                <span
                  class="lang"
                  class:lang--editable={!readonly}
                  class:lang--over={langOverridden(s)}
                  role="button"
                  tabindex={readonly ? -1 : 0}
                  title={langOverridden(s)
                    ? `Langue corrigée (source : ${langName(s.language)})${readonly ? "" : " — double-clic pour modifier"}`
                    : readonly ? "" : "Double-clic pour changer la langue"}
                  ondblclick={() => startLangEdit(s)}
                  onkeydown={(e) => { if (e.key === "Enter" || e.key === "F2") startLangEdit(s); }}
                >{langName(langOf(s))}</span>
              {/if}
            </div>

            <div class="title-col">
              {#if editingIndex === s.index}
                <input
                  type="text"
                  class="title-input"
                  value={titleOf(s)}
                  placeholder="Sans titre"
                  aria-label="Titre de la piste #{s.index}"
                  use:focusSelect
                  onkeydown={(e) => {
                    const input = e.currentTarget as HTMLInputElement;
                    if (e.key === "Enter") input.blur();
                    else if (e.key === "Escape") { cancelEdit = true; input.blur(); }
                  }}
                  onblur={(e) => finishEdit(s, (e.currentTarget as HTMLInputElement).value)}
                />
              {:else}
                <span
                  class="title-text"
                  class:title-text--auto={edits.edits[String(s.index)]?.title === undefined && autoTitleOf(s) !== (s.title ?? "")}
                  class:title-text--empty={titleOf(s) === ""}
                  class:title-text--off={readonly}
                  role="button"
                  tabindex={readonly ? -1 : 0}
                  title="{titleHint(s)}{readonly ? '' : ' — double-clic pour modifier'}"
                  ondblclick={() => startEdit(s, !readonly)}
                  onkeydown={(e) => { if (e.key === "Enter" || e.key === "F2") { e.stopPropagation(); startEdit(s, !readonly); } }}
                >{titleOf(s) || "Sans titre"}</span>
              {/if}
              {#if edits.edits[String(s.index)]?.title !== undefined && !readonly}
                <button type="button" class="mini-btn" onclick={() => resetTitle(s)} title="Rétablir le titre de la source" aria-label="Rétablir le titre de la source">
                  <RotateCcw class="w-3 h-3" />
                </button>
              {/if}
            </div>

            <div class="cell cell--flag">
              <button
                type="button"
                class="flag-btn {flagOf(s, 'default') && on ? 'flag-btn--on' : ''}"
                aria-pressed={flagOf(s, "default")}
                aria-label="Défaut — piste {group.label.toLowerCase()} #{s.index}"
                disabled={readonly || !on}
                onclick={() => toggleDefault(s, group.incl, group.rows)}
                title="Piste lue par défaut par les lecteurs"
              >{#if flagOf(s, "default") && on}<Check class="w-3 h-3" />{/if}</button>
            </div>
            <div class="cell cell--flag">
              <button
                type="button"
                class="flag-btn {flagOf(s, 'forced') && on ? 'flag-btn--on' : ''}"
                aria-pressed={flagOf(s, "forced")}
                aria-label="Forcé — piste {group.label.toLowerCase()} #{s.index}"
                disabled={readonly || !on}
                onclick={() => toggleForced(s)}
                title="Piste forcée (affichée même sans sous-titres activés)"
              >{#if flagOf(s, "forced") && on}<Check class="w-3 h-3" />{/if}</button>
            </div>

            <span
              class="cell cell--delay"
              class:cell--delay-on={delayOf(s) !== 0}
              title={delayOf(s) ? `Décalage de synchronisation : ${formatDelayMs(delayOf(s))}` : ""}
            >{formatDelayMs(delayOf(s))}</span>
            <span class="cell cell--id">{s.index}</span>
            <span></span>

          </li>
        {/each}

        {#if group.kind === "audio" && audioFallback}
          <li class="note">Aucune langue ne correspond : toutes les pistes audio seront incluses. Cochez-en pour choisir.</li>
        {/if}
        {#each warnings[group.kind] as w (w.code + w.indexes.join(","))}
          <li class="note note--warn" role="status" data-warn={w.code}>
            <TriangleAlert class="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{w.message}</span>
          </li>
        {/each}
      {/if}
    {/each}

    <!-- Sous-titres externes (hors filtre de langue) -->
    {#if extRows.length > 0}
      <li class="group-head">
        <span class="group-label">
          <MessageSquare class="w-3 h-3 opacity-70" />
          Sous-titres externes
          <span class="badge badge--pill">{extRows.length}</span>
        </span>
      </li>
      {@render colsHead()}
    {/if}
    {#each extRows as ext (ext.path)}
      <li class="row row--ext">
        <input type="checkbox" class="chk" checked disabled aria-label="Sous-titre externe (toujours inclus)" />
        <span class="kind-ico" title="Sous-titre externe"><MessageSquare class="w-3.5 h-3.5" /></span>
        <div class="cell cell--codec">
          <span class="tech">{ext.codec === "ass" ? "ASS" : "SRT"} · externe</span>
        </div>
        <div class="cell cell--lang"><span class="lang">{langName(ext.language)}</span></div>
        <div class="title-col">
          <span class="ext-name" title={ext.path}>{baseName(ext.path)}</span>
        </div>
        <span class="cell cell--flag cell--na" title="Drapeaux non modifiables pour un sous-titre externe">–</span>
        <span class="cell cell--flag cell--na" title="Drapeaux non modifiables pour un sous-titre externe">–</span>
        <label class="cell cell--delay-input" title="Décalage de synchronisation en millisecondes (positif = plus tard, négatif = plus tôt)">
          <input
            type="number"
            class="offset-input offset-input--cell"
            step="50"
            min="-600000"
            max="600000"
            placeholder="0"
            disabled={readonly}
            aria-label="Décalage de {baseName(ext.path)} en millisecondes"
            value={ext.offset_ms ?? 0}
            onchange={(e) => {
              const input = e.target as HTMLInputElement;
              setExtOffset(ext.path, input.valueAsNumber);
              // Valeur réellement retenue (bornée / arrondie par le store).
              const stored = file.external_subs?.find((x) => x.path === ext.path)?.offset_ms ?? 0;
              input.value = String(stored);
            }}
          />
        </label>
        <span class="cell cell--id">ext</span>
        <div class="order-col">
          <button type="button" class="mini-btn" disabled={readonly} onclick={() => removeExt(ext.path)} aria-label="Retirer ce sous-titre externe" title="Retirer ce sous-titre externe">
            <Trash2 class="w-3 h-3" />
          </button>
        </div>
      </li>
    {/each}

    <!-- Chapitres (repliés par défaut ; double-clic sur un titre pour le renommer) -->
    {#if chapterRows.length > 0 || !readonly}
      <li class="chap-block" class:chap-block--off={!chaptersKeep} class:chap-block--open={chaptersOpen}>
        <div class="chap-head">
          <button
            type="button"
            class="chap-toggle"
            aria-expanded={chaptersOpen}
            onclick={() => (chaptersOpen = !chaptersOpen)}
          >
            <ChevronDown class="w-3 h-3 chap-chevron {chaptersOpen ? '' : 'chap-chevron--closed'}" />
            <Bookmark class="w-3 h-3 opacity-70" />
            <span class="chap-name">Chapitres</span>
            <span class="badge badge--pill">{chapterRows.length}</span>
            {#if chaptersEdited}<span class="badge badge--on">édités</span>{/if}
          </button>
          <span class="chap-spacer"></span>
          {#if chaptersEditable && chaptersEdited}
            <button type="button" class="chap-edit-btn" onclick={restoreChaps} title="Revenir aux chapitres du fichier source">
              <RotateCcw class="w-3 h-3" /> Rétablir
            </button>
          {/if}
          {#if !readonly}
            <label
              class="chap-switch"
              class:chap-switch--on={chaptersKeep}
              class:chap-switch--locked={chaptersLockedByPreset}
              title={chaptersLockedByPreset
                ? "Réglage imposé par le préréglage de ce fichier"
                : "Conserver les chapitres dans la sortie (même réglage que dans Métadonnées)"}
            >
              <input
                type="checkbox"
                role="switch"
                class="chap-switch-input"
                checked={chaptersKeep}
                disabled={chaptersLockedByPreset}
                onchange={(e) => setChaptersKeep(e.currentTarget.checked)}
              />
              <span class="chap-switch-track" aria-hidden="true"><span class="chap-switch-thumb"></span></span>
              <span class="chap-switch-label">{chaptersKeep ? "Conservés" : "Supprimés"}</span>
            </label>
          {/if}
        </div>
        {#if chaptersOpen}
          <div class="chap-body" transition:slide={{ duration: motionMs(motionReduced() ? 0 : 200), easing: cubicOut }}>
          {#if !chaptersKeep}
            <p class="note note--warn">Les chapitres seront supprimés de la sortie : l'édition est ignorée.</p>
          {/if}
          {#if chaptersEditable || chapterRows.length > 0}
            <div class="chap-tools">
              {#if chaptersEditable}
                <button type="button" class="chap-edit-btn" class:chap-edit-btn--on={addOpen} onclick={() => { addOpen = !addOpen; addError = ""; }} title={withShortcut("Ajouter un chapitre à un timecode précis", "file-chapter-add")}>
                  <Plus class="w-3 h-3" /> Ajouter
                </button>
              {/if}
              <button
                type="button"
                class="chap-edit-btn chap-edit-btn--icon"
                class:chap-edit-btn--on={!!chapMenu}
                data-chap-more
                aria-haspopup="menu"
                aria-expanded={!!chapMenu}
                aria-label="Importer / exporter les chapitres"
                title={withShortcut("Importer / exporter", "file-chapter-import", "file-chapter-export")}
                onclick={toggleChapMenu}
              >
                <Ellipsis class="w-3 h-3" />
              </button>
            </div>
            {#if chaptersEditable && addOpen}
              <div class="chap-add">
                <input
                  type="text" class="chap-add-time" placeholder="0:00" bind:value={addTime} bind:this={addTimeInput}
                  inputmode="decimal" spellcheck="false" aria-label="Timecode du nouveau chapitre"
                  onkeydown={onAddKey}
                />
                <input
                  type="text" class="chap-add-title" placeholder="Titre (facultatif)" bind:value={addTitle}
                  spellcheck="false" aria-label="Titre du nouveau chapitre"
                  onkeydown={onAddKey}
                />
                <button type="button" class="chap-edit-btn" disabled={!addTime.trim()} onclick={submitAdd}>Ajouter</button>
              </div>
              {#if addError}<p class="chap-error" role="alert">{addError}</p>{/if}
            {/if}
          {/if}
          {#if chapStrip.length > 0}
            <div class="chap-strip" role="img" aria-label="Répartition des {chapterRows.length} chapitres sur la durée du fichier">
              {#each chapStrip as seg (seg.i)}
                <span
                  role="presentation"
                  class="chap-seg"
                  class:chap-seg--alt={seg.i % 2 === 1}
                  class:chap-seg--hot={chapHover === seg.i}
                  style="left: {seg.left}%; width: {seg.width}%;"
                  title="{seg.i + 1}. {chapterLabel(seg.title, seg.i)} — {formatTimecodeMs(seg.start)}"
                  onmouseenter={() => (chapHover = seg.i)}
                  onmouseleave={() => (chapHover = null)}
                ></span>
              {/each}
            </div>
          {/if}
          {#if chapterRows.length > 0}
            <ol class="chap-list">
              {#each chapterRows as c, i (i)}
                <li class="chap-row" class:chap-row--hot={chapHover === i} onmouseenter={() => (chapHover = i)} onmouseleave={() => (chapHover = null)}>
                  <span class="chap-idx">{i + 1}</span>
                  <ChapterTimeEdit
                    secs={c.start_secs}
                    editable={chaptersEditable}
                    oninvalid={badTimecode}
                    onsave={(t) => shiftChap(i, t)}
                  />
                  <ChapterTitleEdit
                    title={c.title}
                    placeholder={chapterLabel("", i)}
                    editable={chaptersEditable}
                    onsave={(t) => renameChap(i, t)}
                  />
                  {#if chaptersEditable && i + 1 < chapterRows.length}
                    <button
                      type="button"
                      class="chap-merge"
                      onclick={() => mergeChap(i)}
                      aria-label="Fusionner le chapitre {i + 1} avec le suivant"
                      title="Fusionner avec le chapitre suivant (garde ce début et ce titre)"
                    >Fusionner ↓</button>
                  {/if}
                  {#if chaptersEditable}
                    <button
                      type="button"
                      class="chap-del"
                      onclick={() => removeChap(i)}
                      aria-label="Supprimer le chapitre {i + 1}"
                      title="Supprimer ce chapitre (le précédent absorbe sa durée)"
                    >
                      <Trash2 class="w-3 h-3" />
                    </button>
                  {/if}
                </li>
              {/each}
            </ol>
            {#if chaptersEditable}
              <p class="chap-hint">Double-clic sur un titre pour le renommer, sur un timecode pour décaler le début</p>
            {/if}
          {:else if chaptersEditable}
            <div class="chap-gen">
              <span>{chaptersEdited ? "Aucun chapitre." : "Aucun chapitre dans la source."} Un chapitre toutes les</span>
              <input type="number" class="chap-num" min={MIN_GENERATE_MINUTES} step="1" bind:value={chapEvery} aria-label="Intervalle en minutes" />
              <span>min</span>
              <button type="button" class="chap-edit-btn" disabled={!chapIntervalOk} onclick={generateChap}>
                Générer{chapIntervalOk ? ` (${generatedCount(file.duration_secs, chapEvery)})` : ""}
              </button>
            </div>
          {/if}
                  </div>
        {/if}
      </li>
    {/if}

    {#if audioRows.length === 0 && subRows.length === 0 && extRows.length === 0}
      <li class="note">Ce fichier ne contient ni piste audio ni sous-titres.</li>
    {/if}
  </ul>
  </div>

  <aside class="detail" aria-label={bulk ? "Actions sur les pistes sélectionnées" : "Détails de la piste sélectionnée"}>
    {#if bulk}
      <div class="detail-head">
        <span class="detail-title">{bulkTargets.length} pistes sélectionnées</span>
        <span class="tech" title={bulkSummary}>{bulkSummary}</span>
        <span class="spacer"></span>
        <button type="button" class="link-btn" onclick={() => selectOnly(bulkTargets[bulkTargets.length - 1])} title="Revenir à une seule piste (Échap)">
          Désélectionner
        </button>
      </div>

      {#if readonly}
        <p class="note">Lecture seule : le fichier n'est pas prêt.</p>
      {:else}
        <section class="detail-sec">
          <h4 class="detail-h">Actions groupées</h4>

          <div class="field">
            <span class="field-label">Sortie</span>
            <div class="seg" role="group" aria-label="Inclure ou exclure les pistes sélectionnées">
              <button type="button" class="seg-btn" onclick={() => bulkInclude(true)} title="Inclure les pistes sélectionnées dans la sortie">Activer</button>
              <button type="button" class="seg-btn" onclick={() => bulkInclude(false)} title="Exclure les pistes sélectionnées de la sortie">Désactiver</button>
            </div>
          </div>

          <div class="field">
            <span class="field-label">Langue</span>
            <Popover positioning={{ placement: "bottom-start" }}>
              <Popover.Trigger
                class="badge badge--on tp-preset-pick"
                title="Définir la langue des {bulkTargets.length} pistes"
                aria-label="Langue des pistes sélectionnées : {bulkLangShared ? langName(bulkLangShared) : 'mixte'}"
              >
                <span class="tp-preset-label">{bulkLangShared ? langName(bulkLangShared) : "Mixte"}</span>
                <ChevronDown class="tp-preset-chev" />
              </Popover.Trigger>
              <Portal>
                <Popover.Positioner>
                  <Popover.Content class="history-popover tp-popover tp-lang-popover">
                    <p class="history-header tp-head-wide">Langue de {bulkTargets.length} pistes</p>
                    {#each ASSIGNABLE_LANGS as [code, name] (code)}
                      {@const current = code === bulkLangShared}
                      <Popover.CloseTrigger
                        onclick={() => bulkLang(code)}
                        class="history-item tp-item {current ? 'history-item--active' : ''}"
                      >
                        <span class="tp-lang-code">{code.toUpperCase()}</span>
                        <span class="tp-item-label">{name}</span>
                        {#if current}<Check class="history-check" />{/if}
                      </Popover.CloseTrigger>
                    {/each}
                  </Popover.Content>
                </Popover.Positioner>
              </Portal>
            </Popover>
          </div>

          <div class="field">
            <span class="field-label">Défaut</span>
            <div class="seg" role="group" aria-label="Drapeau « par défaut » des pistes sélectionnées">
              <button
                type="button"
                class="seg-btn"
                disabled={!canBulkDefault()}
                onclick={() => bulkDefaultOn()}
                title={canBulkDefault()
                  ? "Définir la piste sélectionnée comme piste par défaut de son type"
                  : "Une seule piste « par défaut » par type : sélectionnez au plus une piste audio et une piste de sous-titres, incluses dans la sortie"}
              >Définir</button>
              <button
                type="button"
                class="seg-btn"
                disabled={flaggable(bulkTargets).length === 0}
                onclick={() => bulkDefaultOff()}
                title="Retirer le drapeau « par défaut » des pistes sélectionnées"
              >Retirer</button>
            </div>
          </div>

          <div class="field">
            <span class="field-label">Forcé</span>
            <div class="seg" role="group" aria-label="Drapeau « forcé » des pistes sélectionnées">
              <button
                type="button"
                class="seg-btn"
                disabled={flaggable(bulkTargets).length === 0}
                onclick={() => bulkForced(true)}
                title="Marquer les pistes sélectionnées comme forcées"
              >Oui</button>
              <button
                type="button"
                class="seg-btn"
                disabled={flaggable(bulkTargets).length === 0}
                onclick={() => bulkForced(false)}
                title="Retirer le drapeau « forcé » des pistes sélectionnées"
              >Non</button>
            </div>
          </div>

          {#each ATTR_FLAGS as a (a.field)}
            <div class="field">
              <span class="field-label" title={a.label}>{a.short}</span>
              <div class="seg" role="group" aria-label="{a.label} — pistes sélectionnées">
                <button
                  type="button"
                  class="seg-btn"
                  disabled={attrTargets(a.field, bulkTargets).length === 0}
                  onclick={() => bulkAttr(a.field, true)}
                  title="Marquer les pistes sélectionnées : {a.label.toLowerCase()}"
                >Oui</button>
                <button
                  type="button"
                  class="seg-btn"
                  disabled={attrTargets(a.field, bulkTargets).length === 0}
                  onclick={() => bulkAttr(a.field, false)}
                  title="Retirer « {a.label.toLowerCase()} » des pistes sélectionnées"
                >Non</button>
              </div>
            </div>
          {/each}

          <div class="field">
            <label class="field-label" for="trk-bulk-delay">Décalage</label>
            <span
              class="ext-offset"
              title="Même décalage (ms) pour toutes les pistes sélectionnées : positif = plus tard, négatif = plus tôt. Les pistes restent copiées."
            >
              <input
                id="trk-bulk-delay"
                type="number"
                class="offset-input offset-input--ms"
                step="50"
                min="-600000"
                max="600000"
                placeholder={bulkDelayShared === null ? "mixte" : "0"}
                value={bulkDelayShared ?? ""}
                onchange={(e) => {
                  const input = e.currentTarget as HTMLInputElement;
                  if (input.value === "") { input.value = bulkDelayShared === null ? "" : String(bulkDelayShared); return; }
                  bulkDelay(input.valueAsNumber);
                  input.value = bulkDelayShared === null ? "" : String(bulkDelayShared);
                }}
              />
              <span>ms</span>
            </span>
          </div>
        </section>
      {/if}
    {:else if selected}
      {@const sel = selected}
      <div class="detail-head">
        <span class="kind-ico">
          {#if sel.codec_type === "video"}<Film class="w-3.5 h-3.5" />
          {:else if sel.codec_type === "audio"}<Headphones class="w-3.5 h-3.5" />
          {:else}<MessageSquare class="w-3.5 h-3.5" />{/if}
        </span>
        <span class="detail-title">{sel.codec_type === "video" ? "Vidéo" : langName(langOf(sel))}</span>
        <span class="tech">#{sel.index}</span>
      </div>

      <section class="detail-sec">
        <h4 class="detail-h">{sel.codec_type === "video" ? "Sortie vidéo" : "Dans la sortie"}</h4>
        <dl class="kv">
          {#each selOutput as d (d.label)}
            <dt>{d.label}</dt>
            <dd title={d.value}>{d.value}</dd>
          {/each}
        </dl>
      </section>

      {#if sel.codec_type === "audio" && selAudio && selRule}
        <section class="detail-sec">
          <div class="detail-h-row">
            <h4 class="detail-h">Réglages de la piste</h4>
            {#if !readonly && hasAudioSettings(selEdit)}
              <button type="button" class="link-btn" onclick={() => commit(clearAudioSettings(edits, sel.index))} title="Remettre cette piste aux règles du profil">
                <RotateCcw class="w-3 h-3" /> Réinitialiser
              </button>
            {/if}
          </div>

          {#if audioFallback}
            <p class="note">Aucune langue ne correspond : ces réglages s'appliqueront dès que des pistes seront cochées.</p>
          {:else if !selIncluded}
            <p class="note">Piste exclue de la sortie : ces réglages n'auront aucun effet.</p>
          {/if}

          <div class="field">
            <span class="field-label">Traitement</span>
            <div class="seg" role="group" aria-label="Traitement de la piste audio">
              <button
                type="button"
                class="seg-btn"
                class:seg-btn--on={selAudio.action === "copy"}
                aria-pressed={selAudio.action === "copy"}
                disabled={readonly || selEdit?.normalize === true}
                onclick={() => setAudioAction(sel, "copy")}
                title="Copier la piste telle quelle (sans perte)"
              >Copier</button>
              <button
                type="button"
                class="seg-btn"
                class:seg-btn--on={selAudio.action === "reencode"}
                aria-pressed={selAudio.action === "reencode"}
                disabled={readonly}
                onclick={() => setAudioAction(sel, "reencode")}
                title="Ré-encoder la piste"
              >Ré-encoder</button>
            </div>
          </div>

          {#if selAudio.action === "reencode"}
            <div class="field">
              <label class="field-label" for="trk-codec">Codec</label>
              <select
                id="trk-codec"
                class="sel"
                disabled={readonly}
                value={selAudio.targetCodec}
                onchange={(e) => setAudioCodec(sel, (e.currentTarget as HTMLSelectElement).value as AudioCodec)}
              >
                {#each Object.entries(CODEC_LABEL) as [code, label] (code)}
                  <option value={code}>{label}</option>
                {/each}
              </select>
              <span class="hint" title="Débit de sortie : réglage du profil">{settings.audioBitrate} kb/s</span>
            </div>
          {/if}

          {@render delayField(sel)}

          <div class="field">
            <label class="check-line" title="EBU R128, −16 LUFS (une passe) — ré-encode la piste">
              <input
                type="checkbox"
                class="chk"
                checked={selEdit?.normalize === true}
                disabled={readonly}
                onchange={(e) => setNormalize(sel, (e.currentTarget as HTMLInputElement).checked)}
              />
              <span>Normaliser le volume</span>
            </label>
          </div>
          {#if selAudio.forcedByNormalize}
            <p class="note">La copie est impossible avec la normalisation : la piste sera ré-encodée en {CODEC_LABEL[selAudio.targetCodec]}.</p>
          {/if}
        </section>
      {:else if sel.codec_type === "video"}
        <section class="detail-sec">
          <div class="detail-h-row">
            <h4 class="detail-h">Réglages de la piste</h4>
            {#if !readonly && hasVideoSettings(videoEdit)}
              <button type="button" class="link-btn" onclick={resetVideo} title="Rétablir le titre et la langue de la source">
                <RotateCcw class="w-3 h-3" /> Réinitialiser
              </button>
            {/if}
          </div>
          <div class="field">
            <label class="field-label" for="trk-video-title">Titre</label>
            <input
              id="trk-video-title"
              type="text"
              class="title-input"
              placeholder="Sans titre"
              disabled={readonly}
              value={videoTitle}
              title={video ? titleHint(video) : ""}
              onkeydown={(e) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }}
              onchange={(e) => onVideoTitle((e.currentTarget as HTMLInputElement).value)}
            />
          </div>
          <div class="field">
            <label class="field-label" for="trk-video-lang">Langue</label>
            <select
              id="trk-video-lang"
              class="sel"
              disabled={readonly}
              value={videoLang}
              onchange={(e) => onVideoLang((e.currentTarget as HTMLSelectElement).value)}
            >
              {#each videoLangOptions as [code, name] (code)}
                <option value={code}>{name} ({code})</option>
              {/each}
            </select>
            {#if videoEdit?.language !== undefined}
              <span class="hint">source : {langName(video?.language || "und")}</span>
            {/if}
          </div>
        </section>
      {:else if sel.codec_type === "subtitle" && selSubRule}
        <section class="detail-sec">
          <h4 class="detail-h">Traitement</h4>
          <p class="detail-p">
            {selSubRule.action === "copy" ? "Copié tel quel" : `Converti en ${selSubRule.targetCodec.toUpperCase()}`}
            <span class="hint">(règle du profil)</span>
          </p>
        </section>
        <section class="detail-sec">
          <div class="detail-h-row">
            <h4 class="detail-h">Réglages de la piste</h4>
            {#if !readonly && delayOf(sel) !== 0}
              <button type="button" class="link-btn" onclick={() => setDelay(sel, 0)} title="Supprimer le décalage de cette piste">
                <RotateCcw class="w-3 h-3" /> Réinitialiser
              </button>
            {/if}
          </div>
          {#if !selIncluded}
            <p class="note">Piste exclue de la sortie : ces réglages n'auront aucun effet.</p>
          {/if}
          {@render delayField(sel)}
        </section>
      {/if}
      {#if sel.codec_type === "audio" || sel.codec_type === "subtitle"}
        <section class="detail-sec">
          <h4 class="detail-h">Attributs</h4>
          {@render attrFlagsField(sel)}
          <p class="note">Écrits dans le fichier (MKV : sourds et malentendants, audiodescription, commentaire, langue originale). Le MP4 ne les conserve pas toujours.</p>
        </section>
      {/if}
    {:else}
      <p class="detail-empty">Cliquez sur une piste pour voir son résultat en sortie{readonly ? "" : " et régler son traitement"}.</p>
    {/if}
  </aside>
  </div>
  {/if}
</div>

<!-- Menu contextuel des pistes (portail : il échappe au défilement / au rognage du panneau). -->
{#if ctx && ctxTrack}
  {@const track = ctxTrack}
  {@const many = ctxTargets.length > 1}
  {@const canDefault = canBulkDefault(ctxTargets)}
  {@const canFlag = flaggable(ctxTargets).length > 0}
  <Portal>
    <div
      class="history-popover tp-popover tp-ctx"
      role="menu"
      tabindex="-1"
      aria-label="Actions sur {many ? `${ctxTargets.length} pistes` : `la piste #${track.index}`}"
      style="left: {ctx.x}px; top: {ctx.y}px;"
      use:focusFirst
      onkeydown={onCtxKey}
    >
      <p class="history-header">
        {many ? `${ctxTargets.length} pistes sélectionnées` : `Piste #${track.index} · ${langName(langOf(track))}`}
      </p>
      <button type="button" role="menuitem" class="history-item tp-item" onclick={() => ctxDo(() => selectSameLang(track))}>
        <span class="tp-item-label">Tout sélectionner en {langName(langOf(track))}</span>
        <span class="tp-lang-code">{langOf(track)}</span>
      </button>
      <button type="button" role="menuitem" class="history-item tp-item" onclick={() => ctxDo(() => selectKind(kindOf(track), track.index))}>
        <span class="tp-item-label">Tout sélectionner ({kindOf(track) === "audio" ? "audio" : "sous-titres"})</span>
      </button>
      <div class="tp-sep" role="separator"></div>
      <button type="button" role="menuitem" class="history-item tp-item" onclick={() => ctxDo(() => bulkInclude(true, ctxTargets))} title="Inclure dans la sortie">
        <span class="tp-item-label">Activer</span>
      </button>
      <button type="button" role="menuitem" class="history-item tp-item" onclick={() => ctxDo(() => bulkInclude(false, ctxTargets))} title="Exclure de la sortie">
        <span class="tp-item-label">Désactiver</span>
      </button>
      <div class="tp-sep" role="separator"></div>
      <button
        type="button"
        role="menuitem"
        class="history-item tp-item"
        disabled={!canDefault}
        onclick={() => ctxDo(() => bulkDefaultOn(ctxTargets))}
        title={canDefault ? "" : "Une seule piste « par défaut » par type, et incluse dans la sortie"}
      >
        <span class="tp-item-label">Définir par défaut</span>
      </button>
      <button type="button" role="menuitem" class="history-item tp-item" disabled={!canFlag} onclick={() => ctxDo(() => bulkDefaultOff(ctxTargets))}>
        <span class="tp-item-label">Retirer « par défaut »</span>
      </button>
      <button type="button" role="menuitem" class="history-item tp-item" disabled={!canFlag} onclick={() => ctxDo(() => bulkForced(true, ctxTargets))}>
        <span class="tp-item-label">Marquer comme forcé</span>
      </button>
      <button type="button" role="menuitem" class="history-item tp-item" disabled={!canFlag} onclick={() => ctxDo(() => bulkForced(false, ctxTargets))}>
        <span class="tp-item-label">Retirer « forcé »</span>
      </button>
    </div>
  </Portal>
{/if}

<!-- Menu des chapitres (bouton « ⋯ ») : même style que le menu des pistes. -->
{#if chapMenu}
  <Portal>
    <div
      class="history-popover tp-popover tp-ctx"
      role="menu"
      tabindex="-1"
      aria-label="Actions sur les chapitres"
      style="left: {chapMenu.x}px; top: {chapMenu.y}px;"
      use:focusFirst
      onkeydown={onCtxKey}
    >
      <p class="history-header">Chapitres</p>
      <button
        type="button"
        role="menuitem"
        class="history-item tp-item"
        disabled={!chaptersEditable}
        onclick={() => chapMenuDo(importChaps)}
        title="Remplacer les chapitres par ceux d'un fichier texte"
      >
        <Upload class="tp-item-icon" />
        <span class="tp-item-label">Importer depuis un fichier…</span>
        <ShortcutKbd id="file-chapter-import" />
      </button>
      <button
        type="button"
        role="menuitem"
        class="history-item tp-item"
        disabled={chapterRows.length === 0}
        onclick={() => chapMenuDo(exportChaps)}
        title="Enregistrer les chapitres dans un fichier texte"
      >
        <Download class="tp-item-icon" />
        <span class="tp-item-label">Exporter vers un fichier…</span>
        <ShortcutKbd id="file-chapter-export" />
      </button>
    </div>
  </Portal>
{/if}

<style>
  /* Panneau de pistes — même famille que le reste de l'app : carte --color-panel / --r-card, texte 12 px
     (méta 11 px, 10 px réservé aux badges), police UI + chiffres tabulaires (plus de mono), états en
     neutres (sélection = voile de --color-text, comme .badge--on), badges = classes globales .badge. */
  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-3) var(--sp-4) var(--sp-4);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--r-card);
    cursor: default;
    font-size: var(--fs-sm);
    font-variant-numeric: tabular-nums;
  }
  .panel--ro .row { opacity: 0.8; }

  /* Vue séparée : liste des pistes à gauche, détail de la piste cliquée à droite. */
  .split {
    display: grid;
    /* Toujours deux colonnes, même en fenêtre réduite : le volet rétrécit (jusqu'à 150 px). */
    grid-template-columns: minmax(0, 1fr) minmax(150px, 220px);
    gap: var(--sp-4);
    align-items: start;
  }
  /* Si la fenêtre est vraiment très étroite, la liste défile plutôt que de passer sous le volet. */
  .list-col { min-width: 0; overflow-x: auto; }

  .panel-head {
    display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4);
    padding-bottom: var(--sp-3);
    border-bottom: 1px solid var(--color-border);
  }
  .panel-title { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .spacer { flex: 1; }

  /* Onglets Avant / Après : même rendu que <Segmented> (le rôle tablist et le clavier sont conservés). */
  .tabs {
    display: inline-flex; gap: 2px; padding: 2px;
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .tab {
    min-height: 22px; padding: 0 var(--sp-5); border: 0; border-radius: calc(var(--r-ctl) - 1px);
    background: transparent; color: var(--color-subtext);
    font-family: inherit; font-size: var(--fs-sm); cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease), color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .tab:hover { color: var(--color-text); background: var(--color-muted); }
  .tab--on, .tab--on:hover { color: var(--color-text); background: var(--color-border2); }
  .ro-note { font-size: var(--fs-xs); color: var(--color-subtext2); }

  .list {
    list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0;
    /* Colonnes COMMUNES aux lignes et aux en-têtes (largeurs indépendantes du contenu → alignées) :
       case · icône · Codec · Langue · Titre · Défaut · Forcé · Délai · ID · action. Le titre prend le reste. */
    --tp-cols: 16px 16px minmax(72px, 110px) minmax(56px, 84px) minmax(80px, 1fr) 32px 32px 56px 28px 24px;
    min-width: 460px;
  }

  /* En-tête de colonnes, au-dessus de chaque groupe : 11 px, sans majuscules (comme l'en-tête du tableau). */
  .cols-head {
    display: grid; grid-template-columns: var(--tp-cols); gap: var(--sp-3); align-items: center;
    padding: 0 var(--sp-4) var(--sp-1); margin-bottom: var(--sp-1);
    border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
    user-select: none; white-space: nowrap;
  }
  .cols-head > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .ch-c { text-align: center; }
  .ch-r { text-align: right; }

  .group-head {
    display: flex; align-items: center; justify-content: space-between;
    margin-top: var(--sp-4); padding: 0 var(--sp-1) var(--sp-1);
  }
  .group-head:first-child { margin-top: 0; }
  .group-label {
    display: inline-flex; align-items: center; gap: var(--sp-3);
    font-size: var(--fs-sm); font-weight: 600; color: var(--color-text);
  }
  .group-tools { display: inline-flex; gap: var(--sp-5); }

  .link-btn {
    display: inline-flex; align-items: center; gap: var(--sp-2);
    padding: 0; border: none; background: transparent; cursor: pointer;
    font-family: inherit; font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .link-btn:hover:not(:disabled) { color: var(--color-text); }
  .link-btn:disabled { opacity: 0.35; cursor: default; }

  /* Lignes plates (28 px) : voile au survol, voile + filet à la sélection. */
  .row {
    display: grid;
    grid-template-columns: var(--tp-cols);
    align-items: center;
    /* Ctrl/Maj + clic : pas de sélection de texte du navigateur. */
    user-select: none;
    gap: var(--sp-2);
    min-height: var(--ctl-h-sm);
    padding: 0 var(--sp-4);
    border-radius: var(--r-ctl);
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
  }
  /* Vidéo : le préréglage et son récapitulatif occupent les colonnes Titre → Délai. */
  .row--video .recap { grid-column: 5 / 9; }
  .row--ext { cursor: default; }
  .row:focus-visible { outline: none; border-color: var(--color-accent); }
  .row:hover:not(.row--selected):not(.row--ext) { background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  /* Piste corrigée par rapport aux règles automatiques. */
  .row--edited { border-color: color-mix(in srgb, var(--color-text) 14%, transparent); }
  /* Avertissement : fond et filet ocre, comme FileRow (plus de barre latérale). */
  .row--warn {
    background: color-mix(in srgb, var(--color-warning) 9%, transparent);
    border-color: color-mix(in srgb, var(--color-warning) 32%, transparent);
  }
  .row--selected {
    border-color: color-mix(in srgb, var(--color-text) 22%, transparent);
    background: color-mix(in srgb, var(--color-text) 10%, transparent);
  }
  .row--selected .kind-ico { color: var(--color-text); }
  .row--selected.row--off { opacity: 0.85; }

  /* Glisser-déposer : repères de dépôt (indicateur fonctionnel). */
  .row--dragging { opacity: 0.45; }
  .row--drop-before, .row--selected.row--drop-before { box-shadow: 0 -2px 0 var(--color-accent); }
  .row--drop-after, .row--selected.row--drop-after { box-shadow: 0 2px 0 var(--color-accent); }
  .row--off { opacity: 0.55; }
  .row--off:hover { opacity: 0.8; }

  .chk { width: 14px; height: 14px; margin: 0; accent-color: var(--color-accent); cursor: pointer; }
  .chk:disabled { cursor: default; }
  .kind-ico { display: inline-flex; color: var(--color-subtext2); }
  .recap { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; }
  .recap-name { flex: 0 0 auto; }
  .recap-line {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-subtext2);
  }

  /* Cellules de colonnes (Codec, Langue, Défaut, Forcé, Délai, ID). */
  .cell { min-width: 0; overflow: hidden; }
  .cell--codec { display: flex; align-items: center; gap: var(--sp-3); }
  /* Langue / drapeaux : pas de rognage (sinon le contour de focus est coupé) ; le texte s'abrège lui-même. */
  .cell--lang { display: flex; align-items: center; overflow: visible; }
  .cell--flag { display: flex; align-items: center; justify-content: center; overflow: visible; }
  .cell--na { color: var(--color-subtext2); opacity: 0.5; font-size: var(--fs-xs); }
  .cell--delay, .cell--id {
    text-align: right; white-space: nowrap; text-overflow: ellipsis;
    font-size: var(--fs-xs); color: var(--color-subtext2);
  }
  .cell--delay-on { color: var(--color-text); font-weight: 600; }
  .cell--delay-input { display: flex; align-items: center; }
  .chip { flex: 0 0 auto; }
  /* La langue ne rétrécit jamais (sinon « J… ») : c'est le détail technique qui s'abrège. */
  .lang { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-sm); color: var(--color-text); white-space: nowrap; }
  .lang--editable { cursor: default; border-radius: var(--r-ctl); }
  .lang--editable:hover { text-decoration: underline dotted; text-underline-offset: 2px; }
  /* Langue corrigée à la main (≠ source) : plus marquée, sans teinte. */
  .lang--over { font-weight: 600; }
  .lang--editing { text-decoration: underline; text-underline-offset: 2px; font-weight: 600; }

  /* Sélecteur de préréglage de la ligne vidéo : <span class="badge badge--on"> cliquable (classes passées au
     Trigger Skeleton : seul le global s'applique). */
  :global(.tp-preset-pick) {
    flex: 0 0 auto; max-width: 180px; cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1));
  }
  :global(.tp-preset-pick:hover) { background: color-mix(in srgb, var(--color-text) 16%, transparent); }
  :global(.tp-preset-ico), :global(.tp-preset-chev) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.tp-preset-chev) { opacity: 0.7; }
  .tp-preset-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tp-auto-tag {
    flex-shrink: 0; padding: 0 var(--sp-3); border-radius: var(--r-ctl);
    font-size: var(--fs-2xs); font-weight: 600; line-height: 14px; color: var(--color-subtext);
    border: 1px solid color-mix(in srgb, var(--color-text) 22%, transparent);
  }

  /* Popovers (préréglage + langue) compacts : le fond / les lignes viennent des classes `history-*`
     de la toolbar ; les sélecteurs à deux classes l'emportent sur leur espacement. */
  :global(.tp-anchor) { display: inline-flex; flex: 0 0 auto; }
  :global(.tp-popover) { min-width: 0; width: max-content; max-width: 280px; max-height: 260px; overflow-y: auto; padding: var(--sp-1) 0; }
  :global(.tp-popover .history-header) { padding: var(--sp-2) var(--sp-4); margin-bottom: var(--sp-1); font-size: var(--fs-xs); }
  :global(.tp-popover .tp-item) { align-items: center; justify-content: flex-start; gap: var(--sp-3); padding: var(--sp-2) var(--sp-4); line-height: 1.5; }
  :global(.tp-item-icon) { width: 12px; height: 12px; flex-shrink: 0; opacity: 0.7; }
  :global(.history-item--active .tp-item-icon) { color: var(--color-text); opacity: 1; }
  :global(.tp-popover .history-check) { width: 10px; height: 10px; margin-left: auto; }
  .tp-item-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tp-item-hint {
    flex: 0 1 auto; min-width: 0; margin-left: var(--sp-3); max-width: 120px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); opacity: 0.6;
  }
  /* Langues : deux colonnes pour éviter une longue liste. */
  :global(.tp-lang-popover) { display: grid; grid-template-columns: 1fr 1fr; width: 300px; max-width: 300px; }
  :global(.tp-lang-popover .tp-head-wide), :global(.tp-lang-popover .tp-item--wide) { grid-column: 1 / -1; }
  :global(.tp-lang-popover .tp-item) { padding: var(--sp-2) var(--sp-3); gap: var(--sp-3); }
  .tp-lang-code { flex: 0 0 24px; font-size: var(--fs-xs); opacity: 0.6; text-transform: uppercase; }
  .tech { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-xs); color: var(--color-subtext2); white-space: nowrap; }
  .tech--new { color: var(--color-text); font-weight: 600; }

  .title-col { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .title-text {
    flex: 1; min-width: 0; cursor: default;
    font-size: var(--fs-sm); line-height: 22px; color: var(--color-text);
    padding: 0 var(--sp-3); border-radius: var(--r-ctl); border: 1px solid transparent;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .title-text:hover:not(.title-text--off) { border-color: var(--color-border2); background: var(--color-field); }
  .title-text:focus-visible { outline: none; border-color: var(--color-accent); }
  .title-text--empty { color: var(--color-subtext2); }
  /* Titre mis à jour automatiquement par le profil (≠ titre de la source). */
  .title-text--auto { font-weight: 600; }

  /* Champs natifs compacts : même rendu que .ctl-input (fond --color-field, bordure --color-border2, 24 px). */
  .title-input, .offset-input, .sel, .chap-add-time, .chap-add-title, .chap-num {
    box-sizing: border-box; height: var(--ctl-h-sm); padding: 0 var(--sp-3);
    font-family: inherit; font-size: var(--fs-xs); color: var(--color-text);
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
    outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .title-input:hover, .offset-input:hover:not(:disabled), .sel:hover:not(:disabled),
  .chap-add-time:hover, .chap-add-title:hover, .chap-num:hover { border-color: var(--color-subtext2); }
  .title-input:focus, .offset-input:focus, .sel:focus,
  .chap-add-time:focus, .chap-add-title:focus, .chap-num:focus { border-color: var(--color-accent); }
  .offset-input:disabled, .sel:disabled { opacity: 0.5; cursor: not-allowed; }
  .title-input { flex: 1; min-width: 0; font-size: var(--fs-sm); }

  .ext-name {
    flex: 1; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .ext-offset { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .offset-input { width: 58px; text-align: right; }
  .offset-input--ms { width: 76px; }
  .offset-input--cell { width: 100%; min-width: 0; padding: 0 var(--sp-2); }

  /* Défaut / Forcé : une case par colonne (✓ = activé), comme dans MKVToolNix. */
  .flag-btn {
    width: 18px; height: 18px; padding: 0; flex: 0 0 auto;
    display: inline-flex; align-items: center; justify-content: center;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border2);
    background: var(--color-field); color: var(--color-subtext);
    cursor: pointer; user-select: none;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1));
  }
  .flag-btn:hover:not(:disabled) { border-color: var(--color-subtext2); color: var(--color-text); }
  .flag-btn:disabled { cursor: default; opacity: 0.5; }
  .flag-btn--on {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }

  .order-col { display: flex; align-items: center; gap: var(--sp-2); }
  /* Boutons-icônes : fantômes (voile au survol), comme .btn-ghost. */
  .mini-btn {
    width: 22px; height: 22px; flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center;
    border-radius: var(--r-ctl); border: 1px solid transparent;
    background: transparent; color: var(--color-subtext); cursor: pointer;
  }
  .mini-btn:hover:not(:disabled) { color: var(--color-text); background: var(--color-muted); }
  .mini-btn:disabled { opacity: 0.35; cursor: default; }

  /* ── Volet de détail ───────────────────────────────────────────────────── */
  .detail {
    position: sticky; top: 0;
    /* Hauteur FIXE, quel que soit le contenu : l'interface ne saute pas d'une piste à l'autre.
       Elle suit la hauteur de la fenêtre (de 11 à 15 rem : assez pour les 7 lignes de « Sortie vidéo ») pour rester raisonnable en fenêtre
       réduite ; si le contenu dépasse, le volet défile à l'intérieur. */
    height: var(--track-detail-h, clamp(11rem, 30vh, 15rem));
    overflow-y: auto;
    scrollbar-gutter: stable;
    box-sizing: border-box;
    display: flex; flex-direction: column; gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    min-width: 0;
  }
  .detail-head .kind-ico { color: var(--color-subtext); }
  .detail-head {
    display: flex; align-items: center; gap: var(--sp-3); line-height: 1.2;
    padding-bottom: var(--sp-3);
    border-bottom: 1px solid var(--color-border);
  }
  .detail-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .detail-empty { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }
  .detail-sec { display: flex; flex-direction: column; gap: var(--sp-3); }
  .detail-sec + .detail-sec { padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  .detail-h { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .detail-h-row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .detail-p { margin: 0; font-size: var(--fs-xs); color: var(--color-text); }

  .kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-1) var(--sp-4); margin: 0; line-height: 1.4; }
  .kv dt { font-size: var(--fs-xs); color: var(--color-subtext2); white-space: nowrap; }
  .kv dd {
    margin: 0; min-width: 0; text-align: right;
    font-size: var(--fs-xs); color: var(--color-text);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }

  .field { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); min-height: var(--ctl-h-sm); }
  .field-label { flex: 0 0 64px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .check-line { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-text); cursor: pointer; }

  /* Groupe de boutons : même rendu que <Segmented> (sélection = --color-border2). */
  .seg {
    display: inline-flex; gap: 2px; padding: 2px;
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .seg-btn {
    min-height: 20px; padding: 0 var(--sp-4); border: 0; border-radius: calc(var(--r-ctl) - 1px);
    background: transparent; color: var(--color-subtext);
    font-family: inherit; font-size: var(--fs-xs); cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease), color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .seg-btn:hover:not(:disabled) { color: var(--color-text); background: var(--color-muted); }
  .seg-btn:disabled { opacity: 0.45; cursor: default; }
  .seg-btn--on, .seg-btn--on:hover:not(:disabled) { color: var(--color-text); background: var(--color-border2); }

  /* Attributs (SDH, audiodescription…) : bascules au rendu des badges (.badge / .badge--on). */
  .attr-list { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .attr-btn {
    display: inline-flex; align-items: center; gap: var(--sp-2);
    height: 20px; padding: 0 var(--sp-3); border-radius: var(--r-ctl);
    border: 1px solid var(--color-border2); background: transparent; color: var(--color-subtext);
    font-family: inherit; font-size: var(--fs-xs); font-weight: 500; line-height: 1; cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .attr-btn:hover:not(:disabled):not(.attr-btn--on) { border-color: var(--color-subtext2); color: var(--color-text); }
  .attr-btn:disabled { opacity: 0.45; cursor: default; }
  .attr-btn--on {
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-text) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-text) 22%, transparent);
  }

  .sel { padding: 0 var(--sp-2); }

  .detail .note { padding: 0; }
  /* Remarques : même rendu que le composant <Note> (11 px, sans italique). */
  .note { margin: 0; padding: var(--sp-1) var(--sp-2); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .note--warn { display: flex; align-items: flex-start; gap: var(--sp-3); color: var(--color-warning); }
  .note--warn :global(svg) { margin-top: 3px; }

  /* ── Chapitres ─────────────────────────────────────────────────────────── */
  .chap-block {
    list-style: none; margin-top: var(--sp-3); padding: var(--sp-2) var(--sp-4) var(--sp-3);
    background: var(--color-panel2);
    border: 1px solid var(--color-border); border-radius: var(--r-ctl);
  }
  .chap-block--off .chap-list, .chap-block--off .chap-strip { opacity: 0.45; }
  .chap-head { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-sm); }
  .chap-spacer { flex: 1; }
  .chap-toggle {
    display: inline-flex; align-items: center; gap: var(--sp-3); padding: var(--sp-1) var(--sp-2); margin-left: calc(-1 * var(--sp-2));
    background: transparent; border: none; border-radius: var(--r-ctl); cursor: pointer;
    font-family: inherit; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text);
  }
  .chap-toggle:hover { background: color-mix(in srgb, var(--color-text) 6%, transparent); }
  :global(.chap-chevron) { transition: transform calc(0.15s * var(--motion-scale, 1)) var(--ease); }
  :global(.chap-chevron--closed) { transform: rotate(-90deg); }

  /* Interrupteur Conservés / Supprimés : même rendu que .toggle (app.css). */
  .chap-switch { display: inline-flex; align-items: center; gap: var(--sp-3); cursor: pointer; user-select: none; position: relative; }
  .chap-switch--locked { cursor: not-allowed; opacity: 0.55; }
  .chap-switch-input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: inherit; }
  .chap-switch-track {
    position: relative; flex: none; width: 32px; height: 17px; border-radius: var(--radius-full);
    background: var(--color-muted); border: 1px solid var(--color-border2);
    transition: background calc(0.15s * var(--motion-scale, 1)), border-color calc(0.15s * var(--motion-scale, 1));
  }
  .chap-switch-thumb {
    position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%;
    background: var(--color-text);
    transition: transform calc(0.15s * var(--motion-scale, 1)) var(--ease), background calc(0.15s * var(--motion-scale, 1));
  }
  .chap-switch--on .chap-switch-track { background: var(--color-accent); border-color: var(--color-accent2); }
  .chap-switch--on .chap-switch-thumb { transform: translateX(15px); background: var(--color-on-accent); }
  .chap-switch-input:focus-visible ~ .chap-switch-track { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .chap-switch-label { min-width: 62px; font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext); }
  .chap-switch--on .chap-switch-label { color: var(--color-text); }

  /* Boutons des chapitres : rendu de .btn-secondary.btn-sm (24 px, 11 px). */
  .chap-edit-btn {
    display: inline-flex; align-items: center; gap: var(--sp-2);
    min-height: var(--ctl-h-sm); padding: 0 var(--sp-4);
    font-family: inherit; font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
    background: transparent; cursor: pointer;
    border: 1px solid var(--color-border); border-radius: var(--r-ctl);
    transition: background calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .chap-edit-btn:hover:not(:disabled) { background: var(--color-muted); border-color: var(--color-border2); color: var(--color-text); }
  .chap-edit-btn:disabled { opacity: 0.38; cursor: not-allowed; }
  .chap-edit-btn--on { background: var(--color-muted); border-color: var(--color-border2); color: var(--color-text); }
  .chap-edit-btn--icon { padding: 0 var(--sp-3); }

  /* Liste */
  .chap-list {
    margin: var(--sp-3) 0 0; padding: var(--sp-2) 0 0; max-height: 160px; overflow-y: auto; list-style: none;
    display: flex; flex-direction: column; gap: var(--sp-1);
    border-top: 1px solid var(--color-border);
  }
  .chap-row {
    display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-sm); padding: 0 var(--sp-2); border-radius: var(--r-ctl);
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .chap-row:hover, .chap-row--hot { background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .chap-idx { flex: none; min-width: 18px; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .chap-del {
    flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
    color: var(--color-subtext2); background: transparent; border: none; border-radius: var(--r-ctl); cursor: pointer;
    opacity: 0; transition: opacity calc(0.1s * var(--motion-scale, 1));
  }
  .chap-row:hover .chap-del, .chap-del:focus-visible { opacity: 1; }
  .chap-del:hover { color: var(--color-danger); background: color-mix(in srgb, var(--color-danger) 12%, transparent); }
  .chap-tools { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-3); }

  /* Frise des chapitres : fine barre proportionnelle à la durée, segments alternés pour distinguer les limites. */
  .chap-strip {
    position: relative; height: 6px; margin-top: var(--sp-4); overflow: hidden;
    background: color-mix(in srgb, var(--color-text) 6%, transparent); border-radius: var(--radius-full);
  }
  .chap-seg {
    position: absolute; top: 0; bottom: 0;
    background: color-mix(in srgb, var(--color-accent) 38%, transparent);
    box-shadow: inset 1px 0 0 var(--color-panel2);
    transition: background calc(0.1s * var(--motion-scale, 1));
  }
  .chap-seg--alt { background: color-mix(in srgb, var(--color-accent) 24%, transparent); }
  .chap-seg--hot { background: var(--color-accent); }
  .chap-add { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-3); }
  .chap-add-time { width: 84px; }
  .chap-add-title { flex: 1 1 140px; min-width: 0; }
  .chap-error { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--color-danger); }
  .chap-merge {
    flex: none; padding: 0 var(--sp-3); font-family: inherit; font-size: var(--fs-xs); color: var(--color-subtext2); background: transparent;
    border: none; border-radius: var(--r-ctl); cursor: pointer;
    opacity: 0; transition: opacity calc(0.1s * var(--motion-scale, 1));
  }
  .chap-row:hover .chap-merge, .chap-merge:focus-visible { opacity: 1; }
  .chap-merge:hover { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 8%, transparent); }
  .chap-hint { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--color-subtext2); }

  .chap-gen { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .chap-num { width: 56px; }

  /* Menu contextuel : fixe, au-dessus du reste (le menu des fichiers est à 9962). */
  .tp-ctx { position: fixed; z-index: 9970; min-width: 210px; max-width: 280px; max-height: none; overflow: visible; }
  .tp-ctx :global(.tp-item[disabled]) { opacity: 0.4; cursor: default; }
  .tp-ctx :global(.tp-item[disabled]:hover) { background: transparent; }
  .tp-sep { height: 1px; margin: var(--sp-2) 0; background: var(--color-border); }
</style>
