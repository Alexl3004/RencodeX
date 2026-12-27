<!--
  ConfigurationTab — onglet « Configuration » de l'inspecteur.
  Mono (lot B3, inchangé) :
  · Type de média : « Auto » + les 5 ProfileKey (PROFILE_LABELS), branché sur `profileOverrides.ts` ;
    écrit via les actions existantes `encoder.setContentKind` + `encoder.setAnimation` (mêmes que le menu
    contextuel : les règles automatiques sont rejouées si le préréglage n'a pas été choisi à la main).
  · Préréglage du fichier : « Global » (= pas de `preset_id`, hérite du global) + les préréglages ; l'étiquette dit d'où il
    vient (Global, Choisi à la main, Règle n, Sinon) ;
    écrit via `encoder.setFilePreset`. [Voir le détail] : popover (Menu du DS) en lecture seule.
  · Récapitulatif : `profileRecap(settings)` (même source que TrackPanel) sur le préréglage EFFECTIF.
  · États : non analysé → récap « En attente d'analyse » ; en file / en cours / terminé → selects désactivés
    (règles `canSetContentKind` / `canSetFilePreset` du store).
  · Dossier de sortie du fichier : « Par défaut » (dossier global de la barre d'outils) ou un dossier propre au fichier
    (`file.output_dir`) ; écrit via `encoder.setFileOutputDir`. Ne change que le dossier, jamais le nom de sortie.
  Multi (≥ 2 cibles, lots C4a-b) : Type + Préréglage + Dossier de sortie + Langues à conserver en « Conserver par fichier » / « Forcer »
  (Langues : chips + assignation UND groupée, en Forcer seulement), valeurs actuelles agrégées (format « distincts »
  de C1), récapitulatif agrégé avec aperçu du brouillon.
  Le brouillon `pending` est local, perdu quand la sélection change (signature des cibles) ou en retour mono.
  C4c-1/2 : le bouton « Appliquer à la sélection » (ConfigApplyBar) est le SEUL point d'écriture ; il applique
  Type, Préréglage, Langues et assignation UND. Une seule entrée d'historique
  (`encoder.recordHistory`) pour tout le lot. Logique : #lib/inspector/configApply.
  Logique pure : #lib/inspector/configModel.
-->
<script lang="ts">
  import { Badge, Button, FolderLink, Menu, MenuItem, Note, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { CUSTOM_LABEL, CUSTOM_PRESET } from "#lib/stores/encoding/filePreset";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { detectProfileKey, isProfileKey, profileLabel, resolveLibraryType, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { FolderOpen, RotateCcw } from "@lucide/svelte";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { profileRecap, RECAP_GHOST_LABELS } from "#lib/stores/encoding/profileRecap";
  import type { AppFile } from "#lib/stores/types";
  import { presetOriginLabel } from "#lib/stores/encoding/autoPreview";
  import {
    aggregateAudioLangs, aggregateOutputDirs, aggregatePresets, aggregateSubLangs, aggregateTypes, applyLangsPending, applyPendingToRecap,
    availableAudioLangs, availableSubLangs, countUndAudio, countUndSubs, formatDistinct, hasPending, isAnalysed,
    lockedSummary, lockedText, rowDisplay, targetsSignature, withoutLangs,
    type LangsContext, type PendingConfig, type PreviewDeps, type TypeChoice,
  } from "#lib/inspector/configModel";
  import ConfigMultiHeader from "./ConfigMultiHeader.svelte";
  import ConfigLangsBlock from "./ConfigLangsBlock.svelte";
  import { trackOriginSummary, type TrackKind } from "#lib/stores/encoding/autoTracks";
  import ColsGrid from "./ColsGrid.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import PathField from "./PathField.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import SampleTest from "./SampleTest.svelte";
  import ConfigApplyBar from "./ConfigApplyBar.svelte";
  import ConfigApplyDetails from "./ConfigApplyDetails.svelte";
  import { open } from "@tauri-apps/plugin-dialog";
  import { tick, onDestroy } from "svelte";
  import { slide } from "svelte/transition";
  import { motionMs } from "#lib/motion";
  import { appliedFields, applyConfig, canApply as checkCanApply, signatureOf, type ApplyResult } from "#lib/inspector/configApply";
  import { lockedNote } from "#lib/inspector/liveModel";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import { cleanDir, effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { invoke } from "@tauri-apps/api/core";
  import type { LibraryCustomTypeId, LibraryFileMode, LibraryPreview } from "#lib/stores/types";
  import { FILE_MODE_OPTIONS, cleanLibraryDir, fileLibraryMode, libraryJobFor } from "#lib/stores/encoding/librarySort";
  import { LANG_NAMES } from "#lib/stores/naming";
  import { ASSIGNABLE_LANGS } from "#components/menus/fileContext/contextHelpers";

  // `ghost` : aucune cible → même structure que la vue mono (verdict, sections, récapitulatif replié), contrôles désactivés, valeurs « — ».
  // Rien n'est éditable : aucune écriture possible vers des fichiers (le panneau est de plus `inert`).
  let { ghost = false }: { ghost?: boolean } = $props();

  const AUTO = "auto";
  const DEFAULT_PRESET = "";
  const TYPE_OPTIONS = profileSelectOptions();

  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);

  // ── Type de média ──
  const hasOverride = $derived(
    file !== null && (!!file.content_kind_override || typeof file.animation_override === "boolean"),
  );
  const autoKey = $derived(
    file ? detectProfileKey({ ...file, content_kind_override: null, animation_override: null }) : "movie",
  );
  const typeValue = $derived(file && hasOverride ? detectProfileKey(file) : AUTO);
  const typeLocked = $derived(file === null || encoder.encoding || !encoder.canSetContentKind(file));

  function onType(v: string) {
    if (!file || typeLocked) return;
    const paths = [file.path];
    if (v === AUTO) {
      encoder.setContentKind(paths, null);
      encoder.setAnimation(paths, null);
      encoder.log(`Détection automatique du type rétablie (${PROFILE_LABELS[autoKey]})`, "success");
    } else if (isProfileKey(v)) {
      const o = overridesFromProfileKey(v);
      encoder.setContentKind(paths, o.content_kind_override);
      encoder.setAnimation(paths, o.animation_override);
      encoder.log(`Type de média « ${PROFILE_LABELS[v]} » appliqué`, "success");
    }
  }

  // ── Préréglage du fichier ──
  const presets = $derived(encoder.allEncodePresets());
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Réglages modifiés");
  // Options des listes « Préréglage » (fichier et sélection) : « Global » puis chaque préréglage.
  const presetOptions = $derived([
    { value: DEFAULT_PRESET as string, label: `Global (${globalLabel})` },
    ...presets.map((p) => ({ value: p.id, label: p.label })),
  ]);
  const presetState = $derived(file ? encoder.filePresetState(file) : ({ kind: "global" } as const));
  const presetValue = $derived(presetState.kind === "preset" ? presetState.preset.id : presetState.kind === "custom" ? CUSTOM_PRESET : DEFAULT_PRESET);
  const settingsReason = $derived(fileSettingsUi.blockedReason(file ? [file] : []));
  const presetLocked = $derived(file === null || encoder.encoding || !encoder.canSetFilePreset(file));
  const presetTag = $derived(
    !file ? "Global" : presetOriginLabel(file, presetState.kind === "preset", encoder.autoPresetRules, presets, (f) => detectProfileKey(f as AppFile), encoder.autoFallbackPresetId),
  );

  function onPreset(v: string) {
    if (!file || presetLocked) return;
    const id = v === DEFAULT_PRESET ? null : v;
    encoder.setFilePreset([file.path], id);
    const label = id ? (presets.find((p) => p.id === id)?.label ?? id) : null;
    encoder.log(label ? `Préréglage « ${label} » appliqué` : "Réglages globaux rétablis", "success");
  }

  // ── Dossier de sortie du fichier ──
  const ownDir = $derived(file ? cleanDir(file.output_dir) : null);
  const effectiveDir = $derived(file ? effectiveOutputDir(file, encoder.outputDir) : "");
  const dirLocked = $derived(file === null || encoder.encoding || !encoder.canSetFileOutputDir(file));

  async function pickDir(start: string): Promise<string | null> {
    const dir = await open({ directory: true, defaultPath: start || encoder.outputDir || undefined });
    return dir && typeof dir === "string" ? dir : null;
  }
  async function onPickFileDir() {
    if (!file || dirLocked) return;
    const dir = await pickDir(effectiveDir);
    if (!dir) return;
    encoder.setFileOutputDir([file.path], dir);
    encoder.log(`Dossier de sortie de « ${file.filename} » : ${dir}`, "success");
  }
  /** Chemin saisi ou collé dans le champ : vide = retour au dossier global. */
  function onCommitFileDir(dir: string) {
    if (!file || dirLocked) return;
    if (!dir) { onResetFileDir(); return; }
    if (dir === effectiveDir) return;
    encoder.setFileOutputDir([file.path], dir);
    encoder.log(`Dossier de sortie de « ${file.filename} » : ${dir}`, "success");
  }
  function onResetFileDir() {
    if (!file || dirLocked || !ownDir) return;
    encoder.setFileOutputDir([file.path], null);
    encoder.log(`Dossier de sortie global rétabli pour « ${file.filename} »`, "success");
  }

  // ── Tri en bibliothèque du fichier encodé ──
  const libMode = $derived<LibraryFileMode>(file ? fileLibraryMode(file) : "auto");
  const libDir = $derived(file ? cleanLibraryDir(file.library_dir) : null);
  const libLocked = $derived(file === null || encoder.encoding || !encoder.canSetFileLibrary(file));
  const libModeDesc = $derived(FILE_MODE_OPTIONS.find((o) => o.id === libMode)?.desc ?? "");
  let libPreview = $state<LibraryPreview | null>(null);
  let libSeq = 0;
  // Aperçu calculé par Rust (même fonction que le rangement réel) ; une réponse périmée est ignorée.
  $effect(() => {
    if (!file) { libPreview = null; return; }
    const job = libraryJobFor($state.snapshot(file), $state.snapshot(encoder.librarySort));
    const fileName = file.output_name || file.filename;
    const mine = ++libSeq;
    invoke<LibraryPreview>("preview_library_path", { job, fileName })
      .then((r) => { if (mine === libSeq) libPreview = r; })
      .catch((e) => { if (mine === libSeq) libPreview = { status: "kept", reason: String(e) }; });
  });
  const libPreviewText = $derived(
    !libPreview ? "…"
    : libPreview.status === "ok" ? (libPreview.path ?? libPreview.dir ?? "")
    : libPreview.status === "kept" ? `Non trié : ${libPreview.reason ?? "réglage incomplet"}`
    : encoder.librarySort.enabled ? "Ce fichier ne sera pas trié." : "Rangement automatique désactivé (Encodage › Rangement).",
  );
  // Type de bibliothèque : affectation manuelle d'un type personnalisé (prioritaire sur les règles et la détection).
  const customTypes = $derived(encoder.librarySort.custom_types);
  const libTypeId = $derived<LibraryCustomTypeId | null>(file?.library_type ?? null);
  const libTypeOwn = $derived(libTypeId ? (customTypes.find((t) => t.id === libTypeId) ?? null) : null);
  /** « ignored » : un type est affecté mais il a été supprimé ou désactivé → la détection normale s'applique. */
  const libTypeState = $derived<"auto" | "manual" | "ignored">(libTypeId === null ? "auto" : libTypeOwn?.enabled ? "manual" : "ignored");
  const libAuto = $derived(file ? resolveLibraryType(file, { customTypes, manual: null }) : null);
  const libAutoText = $derived(libAuto ? `${profileLabel(libAuto.ref, customTypes)}${libAuto.source === "rule" ? " (règle)" : ""}` : "");
  const libTypeLabel = $derived(libTypeState === "manual" && libTypeOwn ? libTypeOwn.name : `Automatique (${libAutoText})`);
  let typePick = $state<{ x: number; y: number } | null>(null);
  function toggleTypePick(e: MouseEvent) {
    if (typePick) { typePick = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    typePick = { x: r.left, y: r.bottom + 2 };
  }
  function onLibType(id: LibraryCustomTypeId | null) {
    typePick = null;
    if (!file || libLocked || id === libTypeId) return;
    encoder.setFileLibraryType([file.path], id);
    const name = id ? (customTypes.find((t) => t.id === id)?.name ?? id) : null;
    encoder.log(name ? `Type de bibliothèque de « ${file.filename} » : ${name}` : `Type de bibliothèque automatique rétabli pour « ${file.filename} »`, "success");
  }
  function onLibMode(mode: LibraryFileMode) {
    if (!file || libLocked || mode === libMode) return;
    if (mode === "custom") {
      // Sans dossier connu, on en demande un ; annulé = le mode ne change pas.
      void (async () => {
        const dir = libDir ?? (await pickDir(effectiveDir));
        if (!dir || !file) return;
        encoder.setFileLibrary([file.path], "custom", dir);
        encoder.log(`Bibliothèque de « ${file.filename} » : ${dir}`, "success");
      })();
      return;
    }
    encoder.setFileLibrary([file.path], mode);
    encoder.log(mode === "off" ? `« ${file.filename} » ne sera pas trié en bibliothèque` : `Tri en bibliothèque par défaut rétabli pour « ${file.filename} »`, "success");
  }
  async function onPickLibDir() {
    if (!file || libLocked) return;
    const dir = await pickDir(libDir ?? effectiveDir);
    if (!dir) return;
    encoder.setFileLibrary([file.path], "custom", dir);
    encoder.log(`Bibliothèque de « ${file.filename} » : ${dir}`, "success");
  }
  function onCommitLibDir(dir: string) {
    if (!file || libLocked) return;
    if (!dir) { encoder.setFileLibrary([file.path], "auto"); return; }
    if (dir === libDir) return;
    encoder.setFileLibrary([file.path], "custom", dir);
  }

  // ── Récapitulatif (préréglage effectif) ──
  const analysed = $derived(file !== null && file.status !== "pending" && file.status !== "analysing");
  const recap = $derived(file ? profileRecap(encoder.fileSettings(file)) : []);

  const lockReason = $derived.by(() => {
    if (!file) return "";
    if (file.status === "done") return "Fichier terminé";
    if (file.status === "encoding") return "Encodage en cours";
    if (file.status === "queued") return "Fichier en file d'attente";
    return encoder.encoding ? "Encodage en cours" : "";
  });

  // ── Multi (C4a) : fichiers ciblés, brouillon local, aperçu ──
  const multiFiles = $derived.by<AppFile[]>(() => {
    if (!multi) return [];
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => byPath.get(p) ?? []);
  });

  // Le brouillon porte la signature de la sélection qui l'a créé : s'il ne correspond plus (cibles changées,
  // retour en mono), `pending` redevient vide sans effet de bord.
  const sig = $derived(targetsSignature(inspector.targets));
  let draft = $state<{ sig: string; value: PendingConfig }>({ sig: "", value: {} });
  const pending = $derived<PendingConfig>(multi && draft.sig === sig ? draft.value : {});
  function setPending(next: PendingConfig) {
    draft = { sig, value: next };
  }

  const knownPresetIds = $derived(new Set(presets.map((p) => p.id)));
  const typeAgg = $derived(aggregateTypes(multiFiles));
  const typeCurrent = $derived(formatDistinct(typeAgg.labels));
  const presetAgg = $derived(
    aggregatePresets(multiFiles, knownPresetIds, (id) =>
      id === CUSTOM_PRESET ? CUSTOM_LABEL : id ? (presets.find((p) => p.id === id)?.label ?? id) : "Global",
    ),
  );
  const presetCurrent = $derived(formatDistinct(presetAgg.labels));

  const dirAgg = $derived(
    aggregateOutputDirs(multiFiles, (d) => d ?? "Par défaut"),
  );
  const dirCurrent = $derived(formatDistinct(dirAgg.labels));
  const dirForced = $derived(pending.outputDirOverride !== undefined);

  function setDirMode(forced: boolean) {
    if (!forced) {
      const { outputDirOverride: _d, ...rest } = pending;
      setPending(rest);
      return;
    }
    // Départ sur la valeur commune s'il y en a une, sinon « Par défaut » (dossier global).
    setPending({ ...pending, outputDirOverride: dirAgg.values.length === 1 ? dirAgg.values[0] : null });
  }
  function onCommitMultiDir(dir: string) {
    setPending({ ...pending, outputDirOverride: dir || null });
  }
  async function onPickMultiDir() {
    const dir = await pickDir(pending.outputDirOverride ?? "");
    if (dir) setPending({ ...pending, outputDirOverride: dir });
  }

  const typeForced = $derived(pending.typeOverride !== undefined);
  const presetForced = $derived(pending.presetOverride !== undefined);

  function setTypeMode(forced: boolean) {
    if (!forced) {
      const { typeOverride: _t, ...rest } = pending;
      setPending(rest);
      return;
    }
    // Départ sur la valeur commune s'il y en a une, sinon « Auto ».
    setPending({ ...pending, typeOverride: typeAgg.values.length === 1 ? typeAgg.values[0] : AUTO });
  }
  function onMultiType(v: string) {
    const choice: TypeChoice | null = v === AUTO ? AUTO : isProfileKey(v) ? v : null;
    if (choice) setPending({ ...pending, typeOverride: choice });
  }

  function setPresetMode(forced: boolean) {
    if (!forced) {
      const { presetOverride: _p, ...rest } = pending;
      setPending(rest);
      return;
    }
    setPending({ ...pending, presetOverride: presetAgg.values.length === 1 && presetAgg.values[0] !== CUSTOM_PRESET ? presetAgg.values[0] : null });
  }
  function onMultiPreset(v: string) {
    setPending({ ...pending, presetOverride: v === DEFAULT_PRESET ? null : v });
  }
  // Maquette L2-17 : chaque liste montre la valeur commune (ou « Valeurs mixtes (N) ») ; en choisir une autre l'impose
  // à la sélection, revenir à la première la rend à chaque fichier. Même brouillon `pending`, mêmes écritures.
  const KEEP = "__keep";
  const keepLabel = (agg: { values: readonly unknown[] }, text: string) =>
    agg.values.length > 1 ? `Valeurs mixtes (${agg.values.length})` : text;
  function onTypePick(v: string) {
    if (v === KEEP) setTypeMode(false);
    else onMultiType(v);
  }
  function onPresetPick(v: string) {
    if (v === KEEP) setPresetMode(false);
    else onMultiPreset(v);
  }
  const changeCount = $derived(Object.values(pending).filter((v) => v !== undefined).length);

  // Lecture seule : aucune écriture dans les stores (autoPresetFor ne fait que calculer).
  const previewDeps: PreviewDeps = {
    recapFor: (id) => profileRecap(encoder.settingsFor(id)),
    recapOf: (f) => profileRecap(encoder.fileSettings(f)),
    autoPresetFor: (streams, key) => prefs.autoPresetFor(streams, key),
    canSetType: (f) => encoder.canSetContentKind(f),
    canSetPreset: (f) => encoder.canSetFilePreset(f),
  };
  const analysedFiles = $derived(multiFiles.filter(isAnalysed));
  const unanalysedCount = $derived(multiFiles.length - analysedFiles.length);
  const previewing = $derived(hasPending(pending));

  // ── Langues (C4b) : lecture seule des sélections par fichier ; les fichiers non analysés n'ont pas de pistes ──
  const langsCtx = $derived<LangsContext>({
    selAudio: encoder.fileSelAudio,
    selSubs: encoder.fileSelSubs,
    audioOverrides: encoder.audioOverrides,
    subOverrides: encoder.subOverrides,
    ruleLangs: (f, kind) => {
      const r = encoder.ruleSelFor(f);
      return kind === "audio" ? r.audio : r.subs;
    },
  });
  /** Origine des sélections (affichée seulement quand des règles de pistes s'appliquent à l'un des fichiers). */
  const originOf = (kind: TrackKind) =>
    analysedFiles.some((f) => encoder.trackRulesFor(f.preset_id).enabled)
      ? trackOriginSummary(analysedFiles.map((f) => ({ origin: encoder.trackSelFor(f, kind).origin, ruleIndex: encoder.ruleSelFor(f).ruleIndex })))
      : "";
  const audioOrigin = $derived(originOf("audio"));
  const subsOrigin = $derived(originOf("subs"));
  const audioCur = $derived(aggregateAudioLangs(analysedFiles, langsCtx));
  const subsCur = $derived(aggregateSubLangs(analysedFiles, langsCtx));
  const availAudio = $derived(availableAudioLangs(analysedFiles, langsCtx));
  const availSubs = $derived(availableSubLangs(analysedFiles, langsCtx));
  const undAudioCount = $derived(countUndAudio(analysedFiles, encoder.audioOverrides));
  const undSubsCount = $derived(countUndSubs(analysedFiles, encoder.subOverrides));
  const langsForced = $derived(pending.langsOverride !== undefined);
  const langName = (code: string): string | undefined => LANG_NAMES[code];
  const langFull = (code: string) => `${LANG_NAMES[code] ?? code.toUpperCase()} (${code.toUpperCase()})`;

  function setLangsMode(mode: "keep" | "force") {
    if (mode === "keep") { setPending(withoutLangs(pending)); return; }
    // Départ : union des langues actuellement conservées par fichier, dédoublonnée.
    setPending({ ...pending, langsOverride: { audio: [...audioCur.codes], subs: [...subsCur.codes] } });
  }
  function setForcedLangs(patch: Partial<{ audio: string[]; subs: string[] }>) {
    const cur = pending.langsOverride ?? { audio: [], subs: [] };
    setPending({ ...pending, langsOverride: { ...cur, ...patch } });
  }

  const multiRecap = $derived(
    applyLangsPending(
      applyPendingToRecap(analysedFiles, pending, previewDeps),
      { audio: audioCur, subs: subsCur },
      pending,
      { audio: undAudioCount, subs: undSubsCount },
      langFull,
    ).map(rowDisplay),
  );

  // ── Appliquer (C4c-1) : Type + Préréglage uniquement ──
  const UNDO_HINT_MS = 8000;
  const apply = $derived(checkCanApply(multiFiles, pending));
  let applying = $state(false);
  let undoId = $state<number | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(undoTimer));
  // L'annulation proposée concerne la sélection qui l'a produite.
  $effect(() => { sig; clearTimeout(undoTimer); undoId = null; });

  // Dernier rapport (ignorés / échecs), propre à la sélection qui l'a produit ; vidé si elle change.
  let report = $state<{ sig: string; result: ApplyResult } | null>(null);
  const reportShown = $derived(report && report.sig === signatureOf(multiFiles) ? report.result : null);
  let reportMenu = $state<{ x: number; y: number } | null>(null);
  $effect(() => { sig; report = null; reportMenu = null; });
  function openReport(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    reportMenu = { x: r.left, y: r.bottom + 2 };
  }

  // Le brouillon est lié à la signature (`draft.sig`), pas à un watcher : aucun reset n'a lieu pendant l'écriture
  // (synchrone). On compare seulement la signature avant/après pour ne pas vider le brouillon d'une AUTRE sélection.
  async function onApply() {
    if (applying || !apply.ok) return;
    const startSig = sig;
    const startKey = signatureOf(multiFiles);
    const targets = multiFiles;
    const snapshotPending = pending;
    applying = true;
    reportMenu = null;
    report = null;
    await tick(); // laisse le libellé « Application… » se peindre
    try {
      // UNE entrée d'historique, AVANT toute écriture (null si l'historique est inactif : fichiers non analysés…).
      // Elle porte l'état de TOUS les fichiers d'avant : annuler défait aussi les réussites d'un lot partiel.
      const id = encoder.recordHistory(`Configuration de ${filesLabel(targets.length)}`);
      const r = applyConfig(targets, snapshotPending, encoder);
      const n = r.applied.length;
      const m = r.skipped.length;
      const k = r.failed.length;
      if (k > 0 || m > 0) report = { sig: startKey, result: r };
      if (k > 0) {
        const detail = r.failed.map((x) => `${x.file.filename} : ${x.error}`).join("\n");
        encoder.log(`${n} appliqué${n > 1 ? "s" : ""} · ${k} en échec`, "error", detail);
        undoId = id; // pas de rollback automatique : l'undo défait le lot entier
        clearTimeout(undoTimer);
        if (id !== null) undoTimer = setTimeout(() => (undoId = null), UNDO_HINT_MS);
        return; // brouillon conservé : l'utilisateur peut réessayer
      }
      const fields = appliedFields(snapshotPending).join(", ");
      if (m > 0) encoder.log(`${n} appliqué${n > 1 ? "s" : ""} · ${m} ignoré${m > 1 ? "s" : ""}`, "warn", r.skipped.map((x) => `${x.file.filename} : ${x.reason}`).join("\n"));
      else encoder.log(`${filesLabel(n)} : ${fields} mis à jour`, "success");
      if (sig === startSig) {
        setPending({});
        undoId = id;
        clearTimeout(undoTimer);
        if (id !== null) undoTimer = setTimeout(() => (undoId = null), UNDO_HINT_MS);
      }
    } finally {
      applying = false;
    }
  }
  function onUndoApply() {
    const id = undoId;
    undoId = null;
    clearTimeout(undoTimer);
    encoder.undoEntry(id);
  }

  // ── Popover « Voir le détail » (mono : préréglage du fichier ; multi : préréglage forcé) ──
  let detail = $state<{ x: number; y: number } | null>(null);
  function toggleDetail(e: MouseEvent) {
    if (detail) { detail = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    detail = { x: r.left, y: r.bottom + 2 };
  }
  const detailTitle = $derived.by(() => {
    if (multi) {
      const id = pending.presetOverride ?? null;
      return id ? (presets.find((p) => p.id === id)?.label ?? id) : `Global (${globalLabel})`;
    }
    return presetState.kind === "preset" ? presetState.preset.label : presetState.kind === "custom" ? CUSTOM_LABEL : `Global (${globalLabel})`;
  });
  const detailRows = $derived(multi ? profileRecap(encoder.settingsFor(pending.presetOverride ?? null)) : recap);
  // Verdict mono : type effectif, préréglage effectif, dossier de sortie.
</script>

{#snippet dirActions()}
  {#if ownDir}
    <Button size="sm" variant="ghost" disabled={dirLocked} onclick={onResetFileDir} title="Revenir au dossier par défaut">
      <RotateCcw class="ico" aria-hidden="true" /> Par défaut
    </Button>
  {:else}
    <span title="Le dossier de sortie par défaut s'applique">Par défaut</span>
  {/if}
{/snippet}

{#snippet row(label: string, value: string)}
  <ConfigRow {label} {value} />
{/snippet}

{#if multi}
  <div class="flex min-h-full flex-col">
    <ConfigMultiHeader filesCount={multiFiles.length} lockedText={lockedText(lockedSummary(multiFiles))} />

    <div class="cfg cfg--multi">
    <ColsGrid from="lg">
    <ConfigSection title="Type de média">
      <Select
        size="md"
        class="w-full"
        aria-label="Type de média"
        title={typeCurrent.title}
        value={typeForced ? (pending.typeOverride as string) : KEEP}
        onchange={onTypePick}
        options={[
          { value: KEEP, label: keepLabel(typeAgg, `Actuel (${typeCurrent.text})`) },
          { value: AUTO as string, label: "Auto (détection automatique)" },
          ...TYPE_OPTIONS.map((o) => ({ value: o.value as string, label: o.label })),
        ]}
      />
      <span class="cfg-note" title={typeCurrent.title}>{typeForced ? `Imposé aux ${multiFiles.length} fichiers` : `Chaque fichier garde le sien : ${typeCurrent.text}`}</span>
    </ConfigSection>

    <ConfigSection title="Préréglage du fichier">
      <div class="cfg-line">
        <Select
          size="md"
          class="cfg-sel"
          aria-label="Préréglage du fichier"
          title={presetForced ? (presets.find((p) => p.id === pending.presetOverride)?.label ?? `Global (${globalLabel})`) : presetCurrent.title}
          value={presetForced ? (pending.presetOverride ?? DEFAULT_PRESET) : KEEP}
          onchange={onPresetPick}
          options={[{ value: KEEP, label: keepLabel(presetAgg, presetCurrent.text) }, ...presetOptions]}
        />
        <Button size="md" variant="ghost" class="cfg-link" aria-haspopup="menu" aria-expanded={!!detail} onclick={toggleDetail}>
          Voir le détail
        </Button>
      </div>
    </ConfigSection>
    </ColsGrid>

    <ConfigSection title="Dossier de sortie">
      {#snippet actions()}
        {#if dirForced && pending.outputDirOverride !== null}
          <Button size="sm" variant="ghost" onclick={() => setPending({ ...pending, outputDirOverride: null })} title="Imposer le dossier par défaut">
            <RotateCcw class="ico" aria-hidden="true" /> Par défaut
          </Button>
        {:else}
          <span>{dirForced ? "Par défaut" : dirAgg.values.length > 1 ? "Mixte" : "Actuel"}</span>
        {/if}
      {/snippet}
      <div class="cfg-line">
        <span class="cfg-path">
          <FolderOpen class="cfg-path-i" aria-hidden="true" />
          <PathField
            class="min-w-0 flex-1"
            value={dirForced
              ? (pending.outputDirOverride ?? `Par défaut (${encoder.outputDir || "non défini"})`)
              : keepLabel(dirAgg, dirCurrent.text)}
            editValue={pending.outputDirOverride ?? (dirAgg.values.length === 1 ? (dirAgg.values[0] ?? "") : "")}
            onCommit={onCommitMultiDir}
          />
        </span>
        <Button size="md" variant="secondary" onclick={onPickMultiDir}>Choisir…</Button>
      </div>
      <span class="cfg-note" title={dirCurrent.title}>Ne change que le dossier : le nom de sortie reste celui du fichier.</span>
    </ConfigSection>
    </div>

    <ConfigLangsBlock
      {audioOrigin}
      {subsOrigin}
      mode={langsForced ? "force" : "keep"}
      onModeChange={setLangsMode}
      audio={audioCur}
      subs={subsCur}
      availableAudio={availAudio}
      availableSubs={availSubs}
      selectedAudio={pending.langsOverride?.audio ?? []}
      selectedSubs={pending.langsOverride?.subs ?? []}
      onAudioChange={(codes) => setForcedLangs({ audio: codes })}
      onSubsChange={(codes) => setForcedLangs({ subs: codes })}
      {undAudioCount}
      {undSubsCount}
      undAudioLang={pending.undAudioLang ?? null}
      undSubsLang={pending.undSubsLang ?? null}
      undLangOptions={ASSIGNABLE_LANGS}
      onUndAudioChange={(code) => setPending({ ...pending, undAudioLang: code })}
      onUndSubsChange={(code) => setPending({ ...pending, undSubsLang: code })}
      {langName}
    />

    <ConfigSection title="Récapitulatif d'encodage (agrégé, lecture seule)" flush>
      {#if previewing || unanalysedCount > 0}
        <div class="flex flex-col gap-2 px-3 py-2">
          {#if previewing}
            <Note>Aperçu avec modifications en attente</Note>
          {/if}
          {#if unanalysedCount > 0}
            <Note>
              {unanalysedCount} fichier{unanalysedCount > 1 ? "s" : ""} non analysé{unanalysedCount > 1 ? "s" : ""} :
              absent{unanalysedCount > 1 ? "s" : ""} du récapitulatif.
            </Note>
          {/if}
        </div>
      {/if}
      {#if analysedFiles.length > 0}
        {#each multiRecap as r (r.label)}
          <ConfigRow label={r.label} value={r.text} title={r.title} />
        {/each}
      {:else}
        <p class="px-3 py-2 text-subtext text-body">En attente d'analyse</p>
      {/if}
    </ConfigSection>

    {#if apply.ok && apply.warning}
      <ConfigSection><p class="text-right text-subtext text-meta">{apply.warning}</p></ConfigSection>
    {/if}
    {#if reportShown}
      <ConfigSection><Note tone="warn">
        <span class="flex items-center justify-between gap-2">
          <span>
            {reportShown.applied.length} appliqué{reportShown.applied.length > 1 ? "s" : ""}
            {#if reportShown.skipped.length}· {reportShown.skipped.length} ignoré{reportShown.skipped.length > 1 ? "s" : ""}{/if}
            {#if reportShown.failed.length}· {reportShown.failed.length} en échec{/if}
          </span>
          <Button size="sm" variant="secondary" aria-haspopup="menu" aria-expanded={!!reportMenu} onclick={openReport}>Voir le détail</Button>
        </span>
      </Note></ConfigSection>
    {/if}
    <ConfigApplyBar
      canApply={apply.ok}
      reason={apply.reason}
      loading={applying}
      onApply={onApply}
      onUndo={undoId !== null ? onUndoApply : null}
      changes={changeCount}
      files={multiFiles.length}
      onDiscard={() => setPending({})}
    />
  </div>
{:else if ghost}
  <!-- Même structure que le mono : verdict · type · préréglage · dossier · récapitulatif replié. Rien d'actif. -->
  <div class="flex flex-col">
    <ConfigSection title="Type de média">
      <Select size="sm" class="w-full" options={[{ value: "", label: "—" }]} value="" disabled aria-label="Type de média" />
      <span class="text-subtext text-meta">Automatique</span>
    </ConfigSection>

    <ConfigSection title="Préréglage du fichier">
      <div class="flex items-center gap-2">
        <Select size="sm" class="min-w-0 flex-1" options={[{ value: "", label: "—" }]} value="" disabled aria-label="Préréglage du fichier" />
        <Badge tone="muted">—</Badge>
        <Button size="sm" variant="secondary" disabled>Voir le détail</Button>
      </div>
    </ConfigSection>

    {#snippet ghostDirActions()}
      <Button size="sm" variant="ghost" disabled><FolderOpen class="ico" aria-hidden="true" /> Choisir…</Button>
      <Button size="sm" variant="ghost" disabled><RotateCcw class="ico" aria-hidden="true" /> Par défaut</Button>
    {/snippet}
    <ConfigSection title="Dossier de sortie" actions={ghostDirActions}>
      <div class="flex items-center gap-2">
        <span class="min-w-0 flex-1 truncate text-subtext2 text-body">—</span>
        <Badge tone="muted">—</Badge>
      </div>
      <span class="text-subtext text-meta">Ne change que le dossier : le nom de sortie reste celui du fichier.</span>
    </ConfigSection>

    <DetailsFold title="Récapitulatif d'encodage" />
  </div>
{:else if !file}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Fichier non chargé</p>
  </div>
{:else}
  <div class="flex flex-col">
    <!-- 1. Contenu (maquette L2-16) : type, préréglage, dossier, bibliothèque, d'un seul bloc ; 2 colonnes au-delà de 680 px -->
    <div class="cfg">
    <ColsGrid from="lg">
    <ConfigSection title="Type de média" labelFor="insp-cfg-type">
      <Select
        id="insp-cfg-type"
        size="md"
        class="w-full"
        value={typeValue as string}
        disabled={typeLocked}
        onchange={onType}
        options={[{ value: AUTO as string, label: `Auto (${PROFILE_LABELS[autoKey]})` }, ...TYPE_OPTIONS.map((o) => ({ value: o.value as string, label: o.label }))]}
      />
      <span class="cfg-note">
        {hasOverride ? `Détecté automatiquement : ${PROFILE_LABELS[autoKey]}` : "Détecté automatiquement"}
      </span>
    </ConfigSection>

    <ConfigSection title="Préréglage du fichier" labelFor="insp-cfg-preset">
      <div class="cfg-line">
        <Select
          id="insp-cfg-preset"
          size="md"
          class="cfg-sel"
          title={presetValue === CUSTOM_PRESET ? "Paramètres propres à ce fichier" : presetValue === DEFAULT_PRESET ? `Par défaut (${globalLabel})` : (presets.find((p) => p.id === presetValue)?.label ?? "")}
          value={presetValue}
          placeholder={CUSTOM_LABEL}
          disabled={presetLocked}
          onchange={onPreset}
          options={presetOptions}
        />
        <span class="cfg-tag">{presetTag}</span>
        <Button size="md" variant="ghost" class="cfg-link" disabled={!!settingsReason} title={settingsReason ?? "Régler l'encodage de ce fichier sans créer de préréglage"}
          onclick={() => { if (file) fileSettingsUi.open([file]); }}>
          Modifier…
        </Button>
        <Button size="md" variant="ghost" class="cfg-link" aria-haspopup="menu" aria-expanded={!!detail} onclick={toggleDetail}>
          Voir le détail
        </Button>
      </div>
      {#if presetState.kind === "missing"}
        <Note tone="warn">Le préréglage choisi pour ce fichier n'existe plus : les réglages globaux s'appliquent.</Note>
      {/if}
    </ConfigSection>
    </ColsGrid>

    <ColsGrid from="lg">
    <ConfigSection title="Dossier de sortie" actions={dirActions}>
      <div class="cfg-line">
        <span class="cfg-path">
          <FolderOpen class="cfg-path-i" aria-hidden="true" />
          <PathField class="min-w-0 flex-1" value={effectiveDir} placeholder="Non défini" disabled={dirLocked} onCommit={onCommitFileDir} />
        </span>
        <Button size="md" variant="secondary" disabled={dirLocked} onclick={onPickFileDir} title="Choisir un dossier de sortie pour ce fichier">Choisir…</Button>
      </div>
      <span class="cfg-note">Ne change que le dossier : le nom de sortie reste celui du fichier.</span>
    </ConfigSection>

    <ConfigSection title="Bibliothèque">
      <div class="cfg-line">
        <Select size="md" class="cfg-sel cfg-sel--lib" aria-label="Tri en bibliothèque" options={fromSegments(FILE_MODE_OPTIONS)} value={libMode} disabled={libLocked} onchange={onLibMode} />
        <span class="cfg-tag cfg-tag--wrap">{libModeDesc}</span>
      </div>
      {#if libMode === "custom"}
        <div class="flex flex-wrap items-center gap-2" transition:slide={{ duration: motionMs(120) }}>
          <PathField class="min-w-0 flex-1 basis-36" value={libDir ?? ""} placeholder="Choisir un dossier" disabled={libLocked} openOnCtrlClick onCommit={onCommitLibDir} />
          <Button size="md" variant="secondary" disabled={libLocked} onclick={onPickLibDir}>Choisir…</Button>
        </div>
      {/if}
      {#if customTypes.length > 0 || libTypeId}
        <div class="flex items-center gap-2">
          <span class="text-subtext text-meta">Type</span>
          <Button size="sm" variant="secondary" class="min-w-0" aria-haspopup="menu" aria-expanded={!!typePick} disabled={libLocked} onclick={toggleTypePick}>
            {libTypeLabel}
          </Button>
          <Badge tone="muted">{libTypeState === "manual" ? "Manuel" : "Auto"}</Badge>
        </div>
        {#if libTypeState === "ignored"}
          <Note tone="warn">Le type affecté à ce fichier n'existe plus ou est désactivé : la détection normale s'applique.</Note>
        {/if}
      {/if}
      {#if libMode !== "off"}
        <FolderLink class="min-w-0 break-all text-subtext text-meta" path={libPreview?.status === "ok" ? (libPreview.dir ?? "") : ""} title={libPreviewText}>Destination : {libPreviewText}</FolderLink>
      {/if}
    </ConfigSection>
    </ColsGrid>
    </div>

    <!-- Essai d'encodage (venu de l'onglet Sortie) : fichier prêt uniquement -->
    {#if file.status === "ready"}<SampleTest {file} />{/if}

    <!-- 2. États -->
    {#if (typeLocked || presetLocked || dirLocked || libLocked) && lockReason}
      <ConfigSection><Note>{lockedNote(file.status) ?? `${lockReason} : la configuration n'est plus modifiable.`}</Note></ConfigSection>
    {/if}

    <!-- 3. Détails repliés -->
    <DetailsFold title="Récapitulatif d'encodage">
      {#if analysed}
        {#each recap as r (r.label)}
          {@render row(r.label, r.value)}
        {/each}
      {:else}
        <p class="px-3 py-2 text-subtext text-body">En attente d'analyse</p>
      {/if}
    </DetailsFold>
  </div>
{/if}

{#if reportMenu && reportShown}
  <ConfigApplyDetails x={reportMenu.x} y={reportMenu.y} result={reportShown} onclose={() => (reportMenu = null)} />
{/if}

{#if typePick}
  <Menu x={typePick.x} y={typePick.y} onclose={() => (typePick = null)} label="Type de bibliothèque du fichier" width={260}>
    <MenuItem checked={libTypeState !== "manual"} onclick={() => onLibType(null)}>Automatique ({libAutoText})</MenuItem>
    {#each customTypes.filter((t) => t.enabled) as t (t.id)}
      <MenuItem checked={libTypeState === "manual" && libTypeId === t.id} onclick={() => onLibType(t.id)}>{t.name}</MenuItem>
    {/each}
  </Menu>
{/if}

{#if detail}
  <Menu x={detail.x} y={detail.y} onclose={() => (detail = null)} label="Détail du préréglage" width={300} initialFocus="menu">
    <div class="flex flex-col gap-2 p-3">
      <span class="text-text text-body">{detailTitle}</span>
      {#each detailRows as r (r.label)}
        {@render row(r.label, r.value)}
      {/each}
    </div>
  </Menu>
{/if}

<style>
  /* Bloc de réglages (maquette L2-16) : les quatre groupes se suivent sans filet ; un seul filet sous le bloc. */
  .cfg { border-bottom: 1px solid var(--color-border); padding-bottom: var(--sp-3); }
  .cfg--multi { border-bottom: 0; }
  .cfg :global(.csec) { border-bottom: 0; }
  .cfg :global(.cbody) { padding-bottom: var(--sp-2); }
  .cfg :global(.chead) { padding-top: var(--sp-5); }
  .cfg-note { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cfg-line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); min-width: 0; }
  .cfg-line :global(.cfg-sel) { flex: 0 1 12.5rem; min-width: 8rem; }
  .cfg-line :global(.cfg-sel--lib) { flex-basis: 10rem; }
  .cfg-tag { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .cfg-tag--wrap { flex: 1 1 8rem; min-width: 0; }
  .cfg-line :global(.btn.cfg-link) { padding-inline: var(--sp-3); font-size: var(--fs-xs); font-weight: 400; }
  /* Dossier : icône de dossier devant le chemin, dans le champ. */
  .cfg-path { position: relative; flex: 1 1 10rem; min-width: 0; display: flex; }
  .cfg-path :global(.cfg-path-i) { position: absolute; left: var(--sp-4); top: 50%; translate: 0 -50%; width: 16px; height: 16px; color: var(--color-subtext); pointer-events: none; z-index: 1; }
  .cfg-path :global(.pf-view), .cfg-path :global(.ctl-input) { flex: 1 1 auto; min-height: var(--ctl-h-md); height: var(--ctl-h-md); padding-left: calc(var(--sp-4) + 16px + var(--sp-4)); font-size: var(--fs-xs); }
</style>
