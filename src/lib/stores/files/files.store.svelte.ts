import { invoke } from "@tauri-apps/api/core";
import type { AppFile, FileAnalysis, CleanedName, StreamInfo, ExternalSubtitleTrack, LangEntry, MediaKind, FileTrackEdits } from "../types";
import { cloneTrackEdits, isEmptyTrackEdits } from "../encoding/trackEdits";
import { detectProfileKey } from "../encoding/contentProfiles";
import { collapseByLang } from "./langTags";
import {
  computeTag,
  computeAudioTag,
  computeVideoCodecTag,
  buildOutputName,
  formatDuration,
  formatMb,
  langName,
  sortedLangs,
} from "../naming";
import { prefs } from "../prefs/prefs.store.svelte";

// ─── Store fichiers ───────────────────────────────────────────────────────────

function createFilesStore() {
  let files      = $state<AppFile[]>([]);
  let audioLangs = $state<Set<string>>(new Set());
  let subLangs   = $state<Set<string>>(new Set());

  // null = suivre les prefs, Set = override manuel de la session
  let selAudioOverride = $state<Set<string> | null>(null);
  let selSubsOverride  = $state<Set<string> | null>(null);

  // Getters calculés — pas de rune $derived pour rester compatible hors composant
  function getSelAudio() { return selAudioOverride ?? new Set(prefs.defaultAudioLangs); }
  function getSelSubs()  { return selSubsOverride  ?? new Set(prefs.defaultSubLangs);  }

  // Surcharges par fichier (chemin → Set de langues sélectionnées)
  let fileSelAudio = $state<Map<string, Set<string>>>(new Map());
  let fileSelSubs  = $state<Map<string, Set<string>>>(new Map());

  // Overrides de langues et codecs sur les streams
  let audioOverrides      = $state<Record<string, Record<string, string>>>({});
  let subOverrides        = $state<Record<string, Record<string, string>>>({});
  // Région forcée par piste audio (chemin → index de stream → "FR" | "CA" | "").
  // "" = « aucune région » forcée. Map SÉPARÉE de audioOverrides : audioOverrides
  // est réécrit tel quel dans -metadata language=… (code ISO attendu par ffmpeg),
  // alors que la région n'influence jamais que le NOM de fichier.
  let regionOverrides     = $state<Record<string, Record<string, string>>>({});
  let globalCodecOverride = $state<Record<string, string>>({});
  // Corrections manuelles par fichier (panneau « Pistes ») : ordre de sortie, titres, drapeaux
  // « défaut » / « forcé ». Absent = le fichier suit les règles automatiques.
  let trackEdits = $state<Record<string, FileTrackEdits>>({});

  // Sélection extraction
  let selectedForExtraction = $state<Set<string>>(new Set());
  let extractSelectionMode  = $state(false);

  // Sélection encodage
  let encodeSelectionMode  = $state(false);
  let selectedForEncoding  = $state<Set<string>>(new Set());
  // Fichiers NON prêts (échec, annulé, ignoré, terminé) cochés dans le même mode sélection : ils ne
  // comptent pas dans « Encoder (N) » mais servent aux actions groupées du menu (Réessayer, Relancer,
  // Ouvrir la destination). Vidée avec le mode sélection.
  let selectedForState     = $state<Set<string>>(new Set());

  // ─── Log callback (injecté par la façade) ────────────────────────────────

  let _log: (msg: string, level?: "info" | "warn" | "error" | "success") => void =
    (msg) => console.log(msg);

  function setLogger(fn: typeof _log) {
    _log = fn;
  }

  // ─── Helpers internes ────────────────────────────────────────────────────

  function _buildOptions() {
    return {
      disabledTags:    prefs.disabledTags,
      resolutionCase:  prefs.resolutionCase,
      titleCase:       prefs.titleCase,
      codecFormat:     prefs.codecFormat,
      sourceCase:      prefs.sourceCase,
      yearFormat:      prefs.yearFormat,
      webSourceFormat: prefs.webSourceFormat,
      tagSeparator:    prefs.tagSeparator,
      providerCase:    prefs.providerCase,
      keepJapaneseVer: prefs.keepJapaneseVer,
      videoMode:       prefs.videoMode,
      langTagMapping:  prefs.langTagMapping,
    };
  }

  // Langues (et régions) réellement en vigueur pour un jeu de streams, en tenant
  // compte des overrides de langue (context menu / FileLangModal) et de région.
  // Sans ça, le tag audio du nom de sortie (VF/VFQ/VOSTFR/MULTI…) reste calculé
  // sur les valeurs brutes ffprobe et ignore les réassignations manuelles.
  // Une entrée par langue (pas de doublon) ; la région n'est conservée que si
  // toutes les pistes de la langue qui en déclarent une sont d'accord.
  function effectiveLangs(
    streams: StreamInfo[],
    overridesForFile: Record<string, string> | undefined,
    codecType: "audio" | "subtitle",
    regionOverridesForFile?: Record<string, string>,
  ): LangEntry[] {
    const overrides = overridesForFile ?? {};
    const regions   = regionOverridesForFile ?? {};
    const items: LangEntry[] = [];
    for (const s of streams) {
      if (s.codec_type !== codecType) continue;
      const lang   = overrides[s.index] || s.language;
      const region = (s.index in regions ? regions[s.index] : s.region) || undefined;
      items.push({ lang, region });
    }
    const collapsed = collapseByLang(items);
    return sortedLangs(collapsed.map((c) => c.lang), prefs.langOrder)
      .map((l) => collapsed.find((c) => c.lang === l)!);
  }

  function rebuildLangs() {
    const a = new Set<string>(), s = new Set<string>();
    files.forEach((f) => {
      f.audio_langs.forEach((l) => a.add(l));
      f.sub_langs.forEach((l)   => s.add(l));
    });
    // Trier selon l'ordre configurable (prefs.langOrder) plutôt que l'ordre d'insertion
    audioLangs = new Set(sortedLangs([...a], prefs.langOrder));
    subLangs   = new Set(sortedLangs([...s], prefs.langOrder));
  }

  // ─── Rafraîchissement des noms ────────────────────────────────────────────

  function refreshOutputNames() {
    const _tagOrder     = prefs.tagOrder;
    const _disabled     = prefs.disabledTags;
    const _resCase      = prefs.resolutionCase;
    const _titleCase    = prefs.titleCase;
    const _codecFmt     = prefs.codecFormat;
    const _srcCase      = prefs.sourceCase;
    const _yearParen    = prefs.yearFormat;
    const _webFmt       = prefs.webSourceFormat;
    const _tagSep       = prefs.tagSeparator;
    const _provCase     = prefs.providerCase;
    const _seFormat     = prefs.seasonEpisodeFormat;
    const _team         = prefs.team;
    const _selAudio     = getSelAudio();
    const _selSubs      = getSelSubs();
    const _fileSelAudio = fileSelAudio;
    const _fileSelSubs  = fileSelSubs;
    const _keepJapVer   = prefs.keepJapaneseVer;
    const _audioCodecRules = prefs.audioCodecRules;
    const _videoMode    = prefs.videoMode;
    const _langMapping  = prefs.langTagMapping;

    files = files.map((f) => {
      if (!f.cleaned || f.status === "encoding" || f.status === "done") return f;
      const effAudio = _fileSelAudio.get(f.path) ?? _selAudio;
      const effSubs  = _fileSelSubs.get(f.path)  ?? _selSubs;
      const effAudioLangs = effectiveLangs(f.streams, audioOverrides[f.path], "audio", regionOverrides[f.path]);
      const effSubLangs   = effectiveLangs(f.streams, subOverrides[f.path],   "subtitle");
      // Préréglage propre au fichier : mode vidéo et règles audio effectifs.
      const own      = f.preset_id ? prefs.settingsFor(f.preset_id) : null;
      const fileVideoMode  = own?.videoMode       ?? _videoMode;
      const fileAudioRules = own?.audioCodecRules ?? _audioCodecRules;
      const tag      = computeTag(effAudioLangs, effSubLangs, effAudio, effSubs, _langMapping);
      const audioTag = computeAudioTag(f.streams, effAudio, fileAudioRules);
      const codecTag = computeVideoCodecTag(f.streams, fileVideoMode, _codecFmt);
      const name     = buildOutputName(
        f.cleaned,
        tag,
        _seFormat,
        audioTag,
        _tagOrder,
        _team,
        {
          disabledTags:    _disabled,
          resolutionCase:  _resCase,
          titleCase:       _titleCase,
          codecFormat:     codecTag as import("../types").CodecFormat,
          sourceCase:      _srcCase,
          yearFormat:      _yearParen,
          webSourceFormat: _webFmt,
          tagSeparator:    _tagSep,
          providerCase:    _provCase,
          keepJapaneseVer: _keepJapVer,
          videoMode:       fileVideoMode,
        },
        f.hdr_format,
      );
      return { ...f, output_name: name };
    });
  }

  // ─── Recalcul ciblé des noms (re-nettoyage) ───────────────────────────────

  /** Calcule le nom de sortie d'un fichier à partir de son `cleaned` et des
   * réglages courants (langues par fichier et overrides inclus). */
  function _nameFor(f: AppFile): string {
    const effAudio = fileSelAudio.get(f.path) ?? getSelAudio();
    const effSubs  = fileSelSubs.get(f.path)  ?? getSelSubs();
    const effAudioLangs = effectiveLangs(f.streams, audioOverrides[f.path], "audio", regionOverrides[f.path]);
    const effSubLangs   = effectiveLangs(f.streams, subOverrides[f.path],   "subtitle");
    const own      = prefs.settingsFor(f.preset_id);   // = réglages globaux si le fichier n'a pas de préréglage
    const tag      = computeTag(effAudioLangs, effSubLangs, effAudio, effSubs, prefs.langTagMapping);
    const audioTag = computeAudioTag(f.streams, effAudio, own.audioCodecRules);
    const codecTag = computeVideoCodecTag(f.streams, own.videoMode, prefs.codecFormat);
    return buildOutputName(
      f.cleaned!,
      tag,
      prefs.seasonEpisodeFormat,
      audioTag,
      prefs.tagOrder,
      prefs.team,
      { ..._buildOptions(), codecFormat: codecTag as import("../types").CodecFormat, videoMode: own.videoMode },
      f.hdr_format,
    );
  }

  /**
   * Relance `clean_filename` (backend) sur le nom d'origine des fichiers
   * indiqués, puis reconstruit leur nom de sortie. Sert à appliquer un
   * nouveau groupe de release aux fichiers déjà présents dans la file.
   *
   * Ignore les fichiers non analysés ou en cours / déjà encodés.
   * Écrase un éventuel renommage manuel des fichiers ciblés.
   */
  async function recomputeNames(
    paths: string[],
  ): Promise<{ total: number; changed: number }> {
    const wanted = new Set(paths);
    const targets = files.filter(
      (f) =>
        wanted.has(f.path) &&
        f.cleaned &&
        f.status !== "encoding" &&
        f.status !== "done",
    );
    if (targets.length === 0) return { total: 0, changed: 0 };

    const results = new Map<string, CleanedName>();
    await Promise.all(
      targets.map(async (f) => {
        try {
          const cleaned = await invoke<CleanedName>("clean_filename", {
            raw: f.filename,
            audioLangs: f.audio_langs,
            subLangs: f.sub_langs,
          });
          // Même règle qu'à l'ajout : métadonnées ffprobe prioritaires pour le HDR
          results.set(f.path, { ...cleaned, hdr: f.hdr_format || cleaned.hdr || "" });
        } catch (e) {
          _log(`Erreur recalcul : ${f.filename} — ${e}`, "error");
        }
      }),
    );

    let changed = 0;
    files = files.map((f) => {
      const cleaned = results.get(f.path);
      if (!cleaned) return f;
      // Le fichier a pu passer en "encoding"/"done" pendant l'attente
      if (f.status === "encoding" || f.status === "done") return f;
      const next = { ...f, cleaned };
      const name = _nameFor(next);
      if (name !== f.output_name) changed++;
      return { ...next, output_name: name };
    });

    return { total: results.size, changed };
  }

  // ─── Pool de concurrence ────────────────────────────────────────────────
  // Limite le nombre d'analyses ffprobe lancées en parallèle. Sans ça,
  // ajouter 200 fichiers d'un coup spawn 200 process ffprobe quasi
  // simultanément → pic CPU/E-S disque, en particulier sur disque mécanique
  // ou dossier réseau. Bornes : au moins 2, au plus 8, sinon le nombre de
  // cœurs logiques dispo.
  // `navigator` n'existe pas en Node < 21 (CI, tests, SSR) : on le teste
  // avant usage, car ce code s'exécute dès l'import du module.
  const logicalCores =
    (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
  const MAX_CONCURRENT_ANALYSIS = Math.max(2, Math.min(logicalCores, 8));

  /** Exécute `worker` sur chaque item de `items`, avec au plus `limit` en vol
   * simultanément. `worker` ne doit jamais rejeter (catcher ses propres
   * erreurs) sous peine d'interrompre son "runner". */
  async function runWithConcurrency<T>(
    items: T[],
    limit: number,
    worker: (item: T) => Promise<void>,
  ): Promise<void> {
    let cursor = 0;
    async function runNext(): Promise<void> {
      const i = cursor++;
      if (i >= items.length) return;
      await worker(items[i]);
      return runNext();
    }
    const runners = Array.from(
      { length: Math.min(limit, items.length) },
      () => runNext(),
    );
    await Promise.allSettled(runners);
  }

  // ─── Ajout de fichiers ────────────────────────────────────────────────────

  async function addFiles(paths: string[]) {
    const ignored = paths.filter((p) => !/\.(mp4|mkv|avi|mov|flv)$/i.test(p));
    ignored.forEach((p) => {
      _log(`Ignoré : ${p.split(/[\\\/]/).pop() ?? p} (format non supporté)`, "warn");
    });
    const valid = paths.filter(
      (p) =>
        /\.(mp4|mkv|avi|mov|flv)$/i.test(p) && !files.find((f) => f.path === p),
    );
    if (valid.length === 0) return;
    if (valid.length === 1)
      _log(`Ajout : ${valid[0].split(/[\\\/]/).pop()}`, "info");
    else
      _log(`Ajout de ${valid.length} fichiers…`, "info");

    // Ajouter tous les placeholders d'un coup
    for (const path of valid) {
      const placeholder: AppFile = {
        path,
        filename: path.split(/[\\\/]/).pop() ?? path,
        size_mb: 0,
        duration_secs: 0,
        fps: 25,
        audio_langs: [],
        sub_langs: [],
        streams: [],
        status: "analysing",
        output_name: path.split(/[\\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "",
        output_ext: ".mkv",
        sub_extract_status: "none",
        external_subs: [],
      };
      files = [...files, placeholder];
    }

    // Analyser tous les fichiers, avec au plus MAX_CONCURRENT_ANALYSIS
    // analyses ffprobe en vol simultanément (voir runWithConcurrency).
    await runWithConcurrency(valid, MAX_CONCURRENT_ANALYSIS, async (path) => {
        const name = path.split(/[\\\/]/).pop() ?? path;
        try {
          const analysis = await invoke<FileAnalysis>("analyze_file", { path });
          const idx = files.findIndex((f) => f.path === path);
          if (idx < 0) return;

          const cleaned = await invoke<CleanedName>("clean_filename", {
            raw: analysis.filename,
            audioLangs: analysis.audio_langs,
            subLangs: analysis.sub_langs,
            
          });
          

          // Si cleaned.hdr est vide (nom de fichier sans tag HDR) mais analysis.hdr_format
          // est rempli (vraies métadonnées ffprobe), on utilise la valeur ffprobe.
          const hdrTag = analysis.hdr_format || cleaned.hdr || "";
          const cleanedWithHdr = { ...cleaned, hdr: hdrTag };

          const effAudioLangs = effectiveLangs(analysis.streams, audioOverrides[path], "audio", regionOverrides[path]);
          const effSubLangs   = effectiveLangs(analysis.streams, subOverrides[path],   "subtitle");
          // Règles automatiques : préréglage attribué d'après la source (résolution, codec).
          // Jamais appliqué si le fichier en a déjà un (choix manuel / session restaurée).
          // Le type de contenu (film / série / animé) fait aussi partie des critères : il vient
          // de l'analyse + du nom nettoyé, ou de la correction manuelle déjà posée sur le fichier.
          const contentKind = detectProfileKey({
            audio_langs:           analysis.audio_langs,
            filename:              analysis.filename,
            path:                  files[idx].path,
            duration_secs:         analysis.duration_secs,
            cleaned:               cleanedWithHdr,
            content_kind_override: files[idx].content_kind_override,
            animation_override:    files[idx].animation_override,
          });
          const autoPresetId = files[idx].preset_id ? null : prefs.autoPresetFor(analysis.streams, contentKind);
          const own      = prefs.settingsFor(autoPresetId ?? files[idx].preset_id);
          const tag      = computeTag(effAudioLangs, effSubLangs, getSelAudio(), getSelSubs(), prefs.langTagMapping);
          const audioTag = computeAudioTag(analysis.streams, getSelAudio(), own.audioCodecRules);
          const codecTag = computeVideoCodecTag(analysis.streams, own.videoMode, prefs.codecFormat);
          const outName  = buildOutputName(
            cleanedWithHdr,
            tag,
            prefs.seasonEpisodeFormat,
            audioTag,
            prefs.tagOrder,
            prefs.team,
            { ..._buildOptions(), codecFormat: codecTag as import("../types").CodecFormat, videoMode: own.videoMode },
          );

          const updated: AppFile = {
            ...files[idx],
            ...analysis,
            status: "ready",
            output_name: outName,
            output_ext: ".mkv",
            cleaned: cleanedWithHdr,
            sub_extract_status: "none",
            hdr_format:      hdrTag,
            color_primaries: analysis.color_primaries,
            color_transfer:  analysis.color_transfer,
            color_space:     analysis.color_space,
            // Préserver les external_subs déjà associées (si l'utilisateur les
            // a ajoutées pendant l'analyse, ce qui est rare mais possible)
            external_subs: files[idx].external_subs ?? [],
            ...(autoPresetId ? { preset_id: autoPresetId, preset_auto: true } : {}),
          };
          files = files.map((f, i) => (i === idx ? updated : f));

          const mergedAudio = sortedLangs([...new Set([...audioLangs, ...analysis.audio_langs])], prefs.langOrder);
          const mergedSubs  = sortedLangs([...new Set([...subLangs,   ...analysis.sub_langs])],   prefs.langOrder);
          audioLangs = new Set(mergedAudio);
          subLangs   = new Set(mergedSubs);

          const dur   = formatDuration(analysis.duration_secs);
          const size  = formatMb(analysis.size_mb);
          const audio = analysis.audio_langs.map((l) => l.toUpperCase()).join("+") || "—";
          const subs  = analysis.sub_langs.map((l) => l.toUpperCase()).join("+") || "aucun";
          _log(
            `Analysé : ${analysis.filename} — ${size}${dur ? `, ${dur}` : ""}, audio [${audio}], sous-titres [${subs}]`,
            "info",
          );
          const audioMatch = analysis.audio_langs.some((l) => getSelAudio().has(l));
          if (!audioMatch)
            _log(
              `  ⚠ Aucune piste audio sélectionnée présente dans ${name} — toutes les pistes seront conservées`,
              "warn",
            );
        } catch (e) {
          const idx = files.findIndex((f) => f.path === path);
          if (idx >= 0)
            files = files.map((f, i) => (i === idx ? { ...f, status: "error" } : f));
          _log(`Erreur analyse : ${name} — ${e}`, "error");
        }
    });
  }

  // ─── Suppression ─────────────────────────────────────────────────────────

  function removeFile(path: string) {
    const f = files.find((f) => f.path === path);
    if (f) _log(`Retiré : ${f.filename}`, "info");
    files = files.filter((f) => f.path !== path);

    const es = new Set(selectedForExtraction); es.delete(path);
    selectedForExtraction = es;
    const cs = new Set(selectedForEncoding);   cs.delete(path);
    selectedForEncoding = cs;
    const ss = new Set(selectedForState);      ss.delete(path);
    selectedForState = ss;
    rebuildLangs();
  }

  // ─── Sélection de langues globales ───────────────────────────────────────

  function toggleAudioLang(lang: string) {
    const s = new Set(getSelAudio());
    s.has(lang) ? s.delete(lang) : s.add(lang);
    selAudioOverride = s;
    refreshOutputNames();
    _log(`Piste audio : ${langName(lang)} ${s.has(lang) ? "activée" : "désactivée"}`, "info");
  }

  function toggleSubLang(lang: string) {
    const s = new Set(getSelSubs());
    s.has(lang) ? s.delete(lang) : s.add(lang);
    selSubsOverride = s;
    refreshOutputNames();
    _log(`Sous-titres : ${langName(lang)} ${s.has(lang) ? "activés" : "désactivés"}`, "info");
  }

  // ─── Sélection de langues par fichier ─────────────────────────────────────

  function setFileLangSel(path: string, audio: Set<string> | null, subs: Set<string> | null) {
    if (audio !== null) {
      const m = new Map(fileSelAudio);
      if (audio.size === 0) m.delete(path); else m.set(path, audio);
      fileSelAudio = m;
    }
    if (subs !== null) {
      const m = new Map(fileSelSubs);
      if (subs.size === 0) m.delete(path); else m.set(path, subs);
      fileSelSubs = m;
    }
    refreshOutputNames();
  }

  function setBatchFileLangSel(
    paths: string[],
    audio: Set<string> | null,
    subs: Set<string> | null,
  ) {
    if (audio !== null) {
      const m = new Map(fileSelAudio);
      for (const path of paths) {
        if (audio.size === 0) m.delete(path); else m.set(path, audio);
      }
      fileSelAudio = m;
    }
    if (subs !== null) {
      const m = new Map(fileSelSubs);
      for (const path of paths) {
        if (subs.size === 0) m.delete(path); else m.set(path, subs);
      }
      fileSelSubs = m;
    }
    refreshOutputNames();
  }

  // ─── Préréglage d'encodage par fichier ────────────────────────────────────

  /** Un préréglage ne peut plus changer une fois le fichier en file, en cours ou terminé. */
  function canSetFilePreset(f: AppFile): boolean {
    return f.status !== "encoding" && f.status !== "queued" && f.status !== "done";
  }

  /**
   * Attribue le préréglage `presetId` (null = réglages globaux) aux fichiers
   * `paths`. Les fichiers non éligibles sont ignorés. Retourne le nombre de
   * fichiers réellement modifiés.
   */
  function setFilePreset(paths: string[], presetId: string | null): number {
    const wanted = new Set(paths);
    const next = presetId || null;
    let changed = 0;
    files = files.map((f) => {
      if (!wanted.has(f.path) || !canSetFilePreset(f)) return f;
      if ((f.preset_id ?? null) === next) return f;
      changed++;
      // Choix manuel : le fichier sort du pilotage automatique (plus recalculé si son type change).
      const { preset_id: _drop, preset_auto: _auto, ...rest } = f;
      return next ? { ...rest, preset_id: next } : rest;
    });
    if (changed > 0) refreshOutputNames();
    return changed;
  }

  // ─── Type de contenu (film / série / animé) ──────────────────────────────

  /** Le type ne peut plus être corrigé une fois le fichier en file / en cours / terminé, ni avant analyse. */
  function canSetContentKind(f: AppFile): boolean {
    return canSetFilePreset(f) && f.status !== "pending" && f.status !== "analysing";
  }

  /**
   * Force le type de contenu de `paths` (null = retour à la détection automatique).
   *
   * Corrige les fichiers que la détection a mal classés. Si le préréglage du fichier vient des
   * règles automatiques (ou s'il n'en a pas), les règles sont rejouées avec le nouveau type ;
   * un préréglage choisi à la main n'est jamais touché.
   * Retourne le nombre de fichiers dont le type ET/OU le préréglage a changé.
   */
  function setContentKind(
    paths: string[],
    kind: MediaKind | null,
  ): { changed: number; presetChanged: number } {
    const wanted = new Set(paths);
    const next = kind ?? null;
    let changed = 0;
    let presetChanged = 0;

    files = files.map((f) => {
      if (!wanted.has(f.path) || !canSetContentKind(f)) return f;
      if ((f.content_kind_override ?? null) === next) return f;
      changed++;

      const { content_kind_override: _k, ...base } = f;
      let out: AppFile = next ? { ...base, content_kind_override: next } : base;

      // Rejoue les règles automatiques avec le nouveau type effectif.
      if (!out.preset_id || out.preset_auto) {
        const effective = detectProfileKey(out);
        const newId = prefs.autoPresetFor(out.streams, effective);
        if ((newId ?? null) !== (out.preset_id ?? null)) presetChanged++;
        const { preset_id: _p, preset_auto: _a, ...rest } = out;
        out = newId ? { ...rest, preset_id: newId, preset_auto: true } : rest;
      }
      return out;
    });

    if (changed > 0) refreshOutputNames();
    return { changed, presetChanged };
  }

  /**
   * Force « animation » (true) ou « prise de vue réelle » (false) pour `paths`, ou rétablit la détection
   * automatique (null). Ne change que le profil de préréglage : le nommage et l'audio par défaut gardent
   * le type film / série / animé. Un préréglage choisi à la main n'est jamais touché.
   * Retourne le nombre de fichiers modifiés et dont le préréglage a changé.
   */
  function setAnimation(
    paths: string[],
    value: boolean | null,
  ): { changed: number; presetChanged: number } {
    const wanted = new Set(paths);
    const next = value ?? null;
    let changed = 0;
    let presetChanged = 0;

    files = files.map((f) => {
      if (!wanted.has(f.path) || !canSetContentKind(f)) return f;
      if ((f.animation_override ?? null) === next) return f;
      changed++;

      const { animation_override: _o, ...base } = f;
      let out: AppFile = next === null ? base : { ...base, animation_override: next };

      if (!out.preset_id || out.preset_auto) {
        const newId = prefs.autoPresetFor(out.streams, detectProfileKey(out));
        if ((newId ?? null) !== (out.preset_id ?? null)) presetChanged++;
        const { preset_id: _p, preset_auto: _a, ...rest } = out;
        out = newId ? { ...rest, preset_id: newId, preset_auto: true } : rest;
      }
      return out;
    });

    if (changed > 0) refreshOutputNames();
    return { changed, presetChanged };
  }

  /**
   * Rejoue l'attribution automatique (profils par type de contenu / règles selon la source) sur les
   * fichiers déjà dans la liste. À appeler quand un réglage d'attribution change, pour que le tableau
   * reflète tout de suite le nouveau résultat. Ne touche ni aux préréglages choisis à la main, ni aux
   * fichiers en file / en cours / terminés. Retourne le nombre de fichiers dont le préréglage a changé.
   */
  function reapplyAutoPresets(): number {
    let changed = 0;
    files = files.map((f) => {
      if (!canSetContentKind(f) || !f.streams?.length) return f;
      if (f.preset_id && !f.preset_auto) return f;
      const newId = prefs.autoPresetFor(f.streams, detectProfileKey(f));
      if ((newId ?? null) === (f.preset_id ?? null)) return f;
      changed++;
      const { preset_id: _p, preset_auto: _a, ...rest } = f;
      return newId ? { ...rest, preset_id: newId, preset_auto: true } : rest;
    });
    if (changed > 0) refreshOutputNames();
    return changed;
  }

  /** Retire un préréglage supprimé de tous les fichiers qui l'utilisaient. */
  function clearPresetRefs(presetId: string): number {
    let changed = 0;
    files = files.map((f) => {
      if (f.preset_id !== presetId) return f;
      changed++;
      const { preset_id: _drop, preset_auto: _auto, ...rest } = f;
      return rest;
    });
    if (changed > 0) refreshOutputNames();
    return changed;
  }

  function clearFileLangSel(path: string) {
    const ma = new Map(fileSelAudio); ma.delete(path);
    const ms = new Map(fileSelSubs);  ms.delete(path);
    fileSelAudio = ma;
    fileSelSubs  = ms;
    refreshOutputNames();
  }

  // ─── Overrides streams ────────────────────────────────────────────────────

  function setAudioOverride(filePath: string, streamIndex: number, newLang: string) {
    audioOverrides = {
      ...audioOverrides,
      [filePath]: { ...(audioOverrides[filePath] ?? {}), [streamIndex]: newLang },
    };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Override audio stream ${streamIndex} → ${newLang.toUpperCase()} sur ${name}`, "info");
    refreshOutputNames();
  }

  /**
   * Force la région d'une piste audio ("FR", "CA", ou "" = aucune région).
   * N'affecte QUE le nom de sortie : `audioOverrides` (donc les métadonnées
   * ffmpeg) n'est jamais touché, et la région n'est pas envoyée à l'encodage.
   */
  function setRegionOverride(filePath: string, streamIndex: number, region: string) {
    regionOverrides = {
      ...regionOverrides,
      [filePath]: { ...(regionOverrides[filePath] ?? {}), [streamIndex]: region.toUpperCase() },
    };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Région audio stream ${streamIndex} → ${region ? region.toUpperCase() : "aucune"} sur ${name}`, "info");
    refreshOutputNames();
  }

  /** Retire la région forcée d'UNE piste (retour à la détection automatique). */
  function clearRegionOverride(filePath: string, streamIndex: number) {
    const cur = regionOverrides[filePath];
    if (!cur || !(streamIndex in cur)) return;
    const { [streamIndex]: _removed, ...rest } = cur;
    regionOverrides = { ...regionOverrides, [filePath]: rest };
    refreshOutputNames();
  }

  /** Supprime les régions forcées d'un fichier (ou de tous si `filePath` est omis). */
  function clearRegionOverrides(filePath?: string) {
    if (filePath === undefined) {
      regionOverrides = {};
    } else {
      const { [filePath]: _removed, ...rest } = regionOverrides;
      regionOverrides = rest;
    }
    refreshOutputNames();
  }

  // ─── Corrections manuelles de pistes (panneau « Pistes ») ─────────────────

  /**
   * Remplace les corrections de pistes d'un fichier (ordre, titres, drapeaux).
   * Une valeur vide (rien de corrigé) retire l'entrée : le fichier retombe sur les règles auto.
   * N'affecte pas le nom de sortie : pas de `refreshOutputNames`.
   */
  function setFileTrackEdits(filePath: string, edits: FileTrackEdits) {
    if (isEmptyTrackEdits(edits)) {
      clearFileTrackEdits(filePath);
      return;
    }
    trackEdits = { ...trackEdits, [filePath]: cloneTrackEdits(edits) };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Pistes corrigées à la main sur ${name}`, "info");
  }

  function clearFileTrackEdits(filePath: string) {
    if (!(filePath in trackEdits)) return;
    const { [filePath]: _removed, ...rest } = trackEdits;
    trackEdits = rest;
  }

  function setSubOverride(filePath: string, streamIndex: number, newLang: string) {
    subOverrides = {
      ...subOverrides,
      [filePath]: { ...(subOverrides[filePath] ?? {}), [streamIndex]: newLang },
    };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Override sous-titre stream ${streamIndex} → ${newLang.toUpperCase()} sur ${name}`, "info");
    refreshOutputNames();
  }

  function setGlobalCodecOverride(sourceCodec: string, targetCodec: string) {
    globalCodecOverride = { ...globalCodecOverride, [sourceCodec]: targetCodec };
    _log(`Codec audio : toutes les pistes ${sourceCodec.toUpperCase()} → ${targetCodec}`, "info");
  }

  // ─── Renommage manuel ─────────────────────────────────────────────────────

  function renameFile(path: string, newName: string) {
    const f = files.find((f) => f.path === path);
    if (f) _log(`Renommé : ${f.output_name} → ${newName}`, "info");
    files = files.map((f) => (f.path === path ? { ...f, output_name: newName } : f));
  }

  // ─── Réordonnancement manuel (drag & drop des lignes) ──────────────────────

  function reorderFiles(fromPath: string, toPath: string) {
    const arr = [...files];
    const fromIdx = arr.findIndex((f) => f.path === fromPath);
    const toIdx = arr.findIndex((f) => f.path === toPath);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    const [moved] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, moved);
    files = arr;
  }

  // ─── Sélections extraction ────────────────────────────────────────────────

  function setExtractSelectionMode(value: boolean) {
    extractSelectionMode = value;
    if (!value) selectedForExtraction = new Set();
  }
  function toggleExtractSelection(path: string) {
    const s = new Set(selectedForExtraction);
    s.has(path) ? s.delete(path) : s.add(path);
    selectedForExtraction = s;
  }
  function setExtractSelection(paths: string[])  { selectedForExtraction = new Set(paths); }
  function clearExtractSelection()               { selectedForExtraction = new Set(); }

  // ─── Sélections encodage ──────────────────────────────────────────────────

  function setEncodeSelectionMode(value: boolean) {
    encodeSelectionMode = value;
    if (!value) { selectedForEncoding = new Set(); selectedForState = new Set(); }
  }
  function toggleEncodeSelection(path: string) {
    const s = new Set(selectedForEncoding);
    s.has(path) ? s.delete(path) : s.add(path);
    selectedForEncoding = s;
  }
  function setEncodeSelection(paths: string[])   { selectedForEncoding = new Set(paths); }
  // « Aucun » / désélectionner tout vide aussi les fichiers non prêts cochés.
  function clearEncodeSelection()                { selectedForEncoding = new Set(); selectedForState = new Set(); }

  // ─── Sélection des fichiers non prêts (actions groupées) ──────────────────

  function toggleStateSelection(path: string) {
    const s = new Set(selectedForState);
    s.has(path) ? s.delete(path) : s.add(path);
    selectedForState = s;
  }
  function setStateSelection(paths: string[])    { selectedForState = new Set(paths); }
  function clearStateSelection()                 { selectedForState = new Set(); }

  // ─── Sous-titres externes ─────────────────────────────────────────────────

  function addExternalSub(filePath: string, track: ExternalSubtitleTrack) {
    const file = files.find((f) => f.path === filePath);
    if (!file) return;
    // Éviter les doublons (même chemin de fichier)
    if (file.external_subs.some((s) => s.path === track.path)) return;
    files = files.map((f) =>
      f.path === filePath
        ? { ...f, external_subs: [...f.external_subs, track] }
        : f,
    );
    const name = track.path.split(/[\\\/]/).pop() ?? track.path;
    _log(`Sous-titre externe ajouté : ${name} (${track.language.toUpperCase()}) sur ${file.filename}`, "info");
  }

  function updateExternalSubLang(filePath: string, trackPath: string, lang: string) {
    files = files.map((f) =>
      f.path === filePath
        ? {
            ...f,
            external_subs: f.external_subs.map((s) =>
              s.path === trackPath ? { ...s, language: lang } : s,
            ),
          }
        : f,
    );
  }

  function updateExternalSubTitle(filePath: string, trackPath: string, title: string) {
    files = files.map((f) =>
      f.path === filePath
        ? {
            ...f,
            external_subs: f.external_subs.map((s) =>
              s.path === trackPath ? { ...s, title } : s,
            ),
          }
        : f,
    );
  }

  /** Décalage de synchronisation d'une piste externe, en ms (arrondi ; non fini → 0). */
  function updateExternalSubOffset(filePath: string, trackPath: string, offsetMs: number) {
    const offset_ms = Number.isFinite(offsetMs) ? Math.round(offsetMs) : 0;
    files = files.map((f) =>
      f.path === filePath
        ? {
            ...f,
            external_subs: f.external_subs.map((s) =>
              s.path === trackPath ? { ...s, offset_ms } : s,
            ),
          }
        : f,
    );
  }

  function removeExternalSub(filePath: string, trackPath: string) {
    files = files.map((f) =>
      f.path === filePath
        ? { ...f, external_subs: f.external_subs.filter((s) => s.path !== trackPath) }
        : f,
    );
    const name = trackPath.split(/[\\\/]/).pop() ?? trackPath;
    const file = files.find((f) => f.path === filePath);
    _log(`Sous-titre externe retiré : ${name}${file ? ` de ${file.filename}` : ""}`, "info");
  }

  // ─── Persistance de la session ────────────────────────────────────────────
  // La liste de fichiers (avec analyses ffprobe, noms de sortie, overrides…)
  // est sauvegardée automatiquement dans localStorage et restaurée au
  // démarrage. Les statuts transitoires (en file, en cours d'encodage…) sont
  // ramenés à "ready" : l'app a été fermée, plus rien ne tourne.

  const SESSION_KEY = "rencodex.session.v1";
  const SESSION_VERSION = 1;
  const SAVE_DEBOUNCE_MS = 400;

  let _saveTimer: ReturnType<typeof setTimeout> | undefined;
  let _pendingJson: string | null = null;
  let _stopAutoSave: (() => void) | null = null;

  const _mapToObj = (m: Map<string, Set<string>>) =>
    Object.fromEntries([...m].map(([k, v]) => [k, [...v]]));
  const _objToMap = (o: Record<string, string[]> | undefined) =>
    new Map<string, Set<string>>(
      Object.entries(o ?? {}).map(([k, v]) => [k, new Set(v)]),
    );

  function _snapshot() {
    return {
      v: SESSION_VERSION,
      files:               $state.snapshot(files),
      selAudioOverride:    selAudioOverride ? [...selAudioOverride] : null,
      selSubsOverride:     selSubsOverride  ? [...selSubsOverride]  : null,
      fileSelAudio:        _mapToObj(fileSelAudio),
      fileSelSubs:         _mapToObj(fileSelSubs),
      audioOverrides:      $state.snapshot(audioOverrides),
      subOverrides:        $state.snapshot(subOverrides),
      regionOverrides:     $state.snapshot(regionOverrides),
      trackEdits:          $state.snapshot(trackEdits),
      globalCodecOverride: $state.snapshot(globalCodecOverride),
    };
  }

  function _writeSession(json: string) {
    try {
      localStorage.setItem(SESSION_KEY, json);
      _pendingJson = null;
    } catch (e) {
      // Quota dépassé ou stockage indisponible : on ne bloque jamais l'app
      console.warn("Sauvegarde de session impossible :", e);
    }
  }

  /** Démarre la sauvegarde automatique (debounce). À appeler APRÈS restoreSession(). */
  function startAutoSave() {
    if (_stopAutoSave || typeof localStorage === "undefined") return;
    _stopAutoSave = $effect.root(() => {
      $effect(() => {
        // La lecture de tout l'état ici déclenche l'effet à chaque modification
        const json = JSON.stringify(_snapshot());
        _pendingJson = json;
        clearTimeout(_saveTimer);
        _saveTimer = setTimeout(() => _writeSession(json), SAVE_DEBOUNCE_MS);
      });
    });
  }

  /** Écrit immédiatement la sauvegarde en attente (fermeture de la fenêtre). */
  function flushSession() {
    clearTimeout(_saveTimer);
    if (_pendingJson !== null && typeof localStorage !== "undefined") {
      _writeSession(_pendingJson);
    }
  }

  /**
   * Recharge la session sauvegardée. Les fichiers qui n'existent plus sur le
   * disque sont écartés ; ceux dont l'analyse n'avait pas fini sont ré-analysés.
   */
  async function restoreSession(): Promise<{ restored: number; missing: number }> {
    const none = { restored: 0, missing: 0 };
    if (typeof localStorage === "undefined") return none;

    let data: any;
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return none;
      data = JSON.parse(raw);
    } catch {
      return none;
    }
    if (data?.v !== SESSION_VERSION || !Array.isArray(data.files) || data.files.length === 0) {
      return none;
    }

    const saved: AppFile[] = data.files;

    // Quels fichiers existent encore ? (en cas d'échec de la commande, on garde tout)
    let existing: Set<string>;
    try {
      const ok = await invoke<string[]>("check_paths_exist", { paths: saved.map((f) => f.path) });
      existing = new Set(ok);
    } catch {
      existing = new Set(saved.map((f) => f.path));
    }

    const present = saved.filter((f) => existing.has(f.path));
    const missing = saved.length - present.length;

    // Analyse interrompue → pas de métadonnées, on relance l'analyse plus bas
    const interrupted = present.filter((f) => f.status === "analysing" || f.status === "pending");
    const usable = present
      .filter((f) => f.status !== "analysing" && f.status !== "pending")
      .filter((f) => !files.some((cur) => cur.path === f.path)) // pas de doublon si déjà ajouté
      .map((f): AppFile => ({
        ...f,
        status: ["queued", "encoding", "cancelled"].includes(f.status) ? "ready" : f.status,
        sub_extract_status: f.sub_extract_status === "extracting" || f.sub_extract_status === "paused" ? "none" : f.sub_extract_status,
        external_subs: f.external_subs ?? [],
      }));
    const keep = new Set(usable.map((f) => f.path));

    files               = [...files, ...usable];
    selAudioOverride    = data.selAudioOverride ? new Set(data.selAudioOverride) : null;
    selSubsOverride     = data.selSubsOverride  ? new Set(data.selSubsOverride)  : null;
    fileSelAudio        = _objToMap(data.fileSelAudio);
    fileSelSubs         = _objToMap(data.fileSelSubs);
    audioOverrides      = data.audioOverrides      ?? {};
    subOverrides        = data.subOverrides        ?? {};
    regionOverrides     = data.regionOverrides     ?? {};
    trackEdits          = data.trackEdits          ?? {};
    globalCodecOverride = data.globalCodecOverride ?? {};
    // Nettoyage des overrides orphelins (fichiers disparus)
    const prune = <T,>(o: Record<string, T>) =>
      Object.fromEntries(Object.entries(o).filter(([p]) => keep.has(p)));
    audioOverrides  = prune(audioOverrides);
    subOverrides    = prune(subOverrides);
    regionOverrides = prune(regionOverrides);
    trackEdits      = prune(trackEdits);
    fileSelAudio    = new Map([...fileSelAudio].filter(([p]) => keep.has(p)));
    fileSelSubs     = new Map([...fileSelSubs].filter(([p]) => keep.has(p)));

    rebuildLangs();

    if (usable.length > 0) _log(`Session restaurée : ${usable.length} fichier(s)`, "info");
    if (missing > 0)
      _log(`${missing} fichier(s) introuvable(s) sur le disque — retiré(s) de la liste`, "warn");

    if (interrupted.length > 0) void addFiles(interrupted.map((f) => f.path));

    return { restored: usable.length, missing };
  }

  // ─── Reset ────────────────────────────────────────────────────────────────

  function clearAll() {
    files                 = [];
    audioLangs            = new Set();
    subLangs              = new Set();
    selAudioOverride      = null;
    selSubsOverride       = null;
    audioOverrides        = {};
    subOverrides          = {};
    regionOverrides       = {};
    trackEdits            = {};
    globalCodecOverride   = {};
    selectedForExtraction = new Set();
    selectedForEncoding   = new Set();
    selectedForState      = new Set();
  }

  function clearSession() {
    files                 = [];
    audioLangs            = new Set();
    subLangs              = new Set();
    selAudioOverride      = null;
    selSubsOverride       = null;
    audioOverrides        = {};
    subOverrides          = {};
    regionOverrides       = {};
    trackEdits            = {};
    globalCodecOverride   = {};
    selectedForExtraction = new Set();
    extractSelectionMode  = false;
    selectedForEncoding   = new Set();
    selectedForState      = new Set();
    encodeSelectionMode   = false;
  }

  // ─── Instantané de session (annulation de « Vider la session ») ────────────

  /** Copie indépendante de tout l'état de la liste de fichiers. */
  function takeSnapshot() {
    const cloneMapSet = (m: Map<string, Set<string>>) =>
      new Map([...m].map(([k, v]) => [k, new Set(v)] as [string, Set<string>]));
    return {
      files:                 $state.snapshot(files) as AppFile[],
      audioLangs:            new Set(audioLangs),
      subLangs:              new Set(subLangs),
      selAudioOverride:      selAudioOverride ? new Set(selAudioOverride) : null,
      selSubsOverride:       selSubsOverride  ? new Set(selSubsOverride)  : null,
      fileSelAudio:          cloneMapSet(fileSelAudio),
      fileSelSubs:           cloneMapSet(fileSelSubs),
      audioOverrides:        $state.snapshot(audioOverrides),
      subOverrides:          $state.snapshot(subOverrides),
      regionOverrides:       $state.snapshot(regionOverrides),
      trackEdits:            $state.snapshot(trackEdits),
      globalCodecOverride:   $state.snapshot(globalCodecOverride),
      selectedForExtraction: new Set(selectedForExtraction),
      selectedForEncoding:   new Set(selectedForEncoding),
      selectedForState:      new Set(selectedForState),
    };
  }
  type SessionSnapshot = ReturnType<typeof takeSnapshot>;

  function applySnapshot(s: SessionSnapshot) {
    files                 = s.files;
    audioLangs            = new Set(s.audioLangs);
    subLangs              = new Set(s.subLangs);
    selAudioOverride      = s.selAudioOverride ? new Set(s.selAudioOverride) : null;
    selSubsOverride       = s.selSubsOverride  ? new Set(s.selSubsOverride)  : null;
    fileSelAudio          = new Map(s.fileSelAudio);
    fileSelSubs           = new Map(s.fileSelSubs);
    audioOverrides        = s.audioOverrides;
    subOverrides          = s.subOverrides;
    regionOverrides       = s.regionOverrides;
    trackEdits            = s.trackEdits ?? {};
    globalCodecOverride   = s.globalCodecOverride;
    selectedForExtraction = new Set(s.selectedForExtraction);
    selectedForEncoding   = new Set(s.selectedForEncoding);
    selectedForState      = new Set(s.selectedForState ?? []);
  }

  // ─── Exports ──────────────────────────────────────────────────────────────

  return {
    get files()      { return files; },
    set files(v)     { files = v; },  // accès écriture pour encoding.store
    get audioLangs() { return audioLangs; },
    get subLangs()   { return subLangs; },
    get selAudio()   { return getSelAudio(); },
    get selSubs()    { return getSelSubs(); },
    get fileSelAudio()   { return fileSelAudio; },
    get fileSelSubs()    { return fileSelSubs; },
    get audioOverrides() { return audioOverrides; },
    get subOverrides()   { return subOverrides; },
    get regionOverrides() { return regionOverrides; },
    get trackEdits()      { return trackEdits; },
    get globalCodecOverride() { return globalCodecOverride; },

    get selectedForExtraction() { return selectedForExtraction; },
    get extractSelectionMode()  { return extractSelectionMode; },
    get encodeSelectionMode()   { return encodeSelectionMode; },
    get selectedForEncoding()   { return selectedForEncoding; },
    set selectedForEncoding(v)  { selectedForEncoding = v; },
    get selectedForState()      { return selectedForState; },
    set encodeSelectionMode(v)  { encodeSelectionMode = v; },

    setLogger,
    restoreSession,
    startAutoSave,
    flushSession,
    addFiles,
    removeFile,
    clearAll,
    clearSession,
    takeSnapshot,
    applySnapshot,
    refreshOutputNames,
    recomputeNames,
    toggleAudioLang,
    toggleSubLang,
    setFileLangSel,
    setBatchFileLangSel,
    canSetFilePreset,
    setFilePreset,
    canSetContentKind,
    setContentKind,
    setAnimation,
    reapplyAutoPresets,
    clearPresetRefs,
    clearFileLangSel,
    setAudioOverride,
    setSubOverride,
    setRegionOverride,
    clearRegionOverride,
    clearRegionOverrides,
    setFileTrackEdits,
    clearFileTrackEdits,
    setGlobalCodecOverride,
    renameFile,
    reorderFiles,
    setExtractSelectionMode,
    toggleExtractSelection,
    setExtractSelection,
    clearExtractSelection,
    setEncodeSelectionMode,
    toggleEncodeSelection,
    setEncodeSelection,
    clearEncodeSelection,
    toggleStateSelection,
    setStateSelection,
    clearStateSelection,
    addExternalSub,
    updateExternalSubLang,
    updateExternalSubTitle,
    updateExternalSubOffset,
    removeExternalSub,
  };
}

export const filesStore = createFilesStore();