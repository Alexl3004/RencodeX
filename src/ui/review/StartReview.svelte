<!--
  StartReview — revue avant encodage, affichée À LA PLACE de la file (colonne centrale) pendant que le lot attend
  sa confirmation ; l'inspecteur reste à droite. Remplace l'ancienne fenêtre « Récapitulatif avant encodage ».
    · bandeau : nombre de fichiers, durée et heure de fin estimées, « Retour à la file » ;
    · carte du lot : images, taille finale estimée ; dessous, « À vérifier » (contrôles et points d'attention) ;
    · le lot, fichier par fichier : inclure / retirer, nom, destination, pistes, préréglage ; ordre, sort du fichier
      d'origine et rangement dans le menu « ⋯ » (= clic droit). Nom, destination et préréglage s'écrivent sur le FICHIER
      (mêmes réglages que l'inspecteur), pas sur le lot seul ;
    · panneau « Réglages du lot », à la place d'« Activité » du lot en cours : réglages de CE lot, puis contrôles
      ENREGISTRÉS (les changer ici les change partout, et ils sont reportés sur les jobs de ce lot). Réductible à une ligne.
  Ce composant ne calcule rien d'autre que l'état d'écran : il rend `startRecapUi` et lui rend la décision.
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Field, Flyout, FolderLink, Menu, MenuItem, MenuSeparator, Select, Switch, type SelectOption } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import {
    commonValue, droppedSubLangs, liveRow, mosaicPick, nameParts, settingsLine, sizeStory, tailPath, timeShare, trackLines, typedName,
  } from "#lib/review/reviewView";
  import { clock } from "#lib/encoding/batchTimeline";
  import { estimateTitle, formatGain } from "#lib/fileTable/outputEstimate";
  import { workKeyOf } from "#lib/fileTable/queueViewsModel";
  import { durationClock } from "#lib/fileTable/rowModel";
  import { sizeTotal } from "#lib/inspector/summaryText";
  import { reviewPanel } from "#lib/stores/app/reviewPanel.svelte";
  import { formatApproxDuration } from "#lib/stores/encoding/diskSpace";
  import { langName } from "#lib/stores/naming";
  import { fileTracksOf, setTrackIncluded } from "#lib/inspector/fileTracks";
  import { isImageSubtitle } from "#lib/inspector/playerTracks";
  import RowThumb from "#components/fileTable/RowThumb.svelte";
  import MediaThumb from "#components/inspector/MediaThumb.svelte";
  import ShowInspectorButton from "#components/inspector/ShowInspectorButton.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { computeCopyAlert } from "#lib/stores/files/copyHint";
  import { revealPath } from "#lib/revealPath";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { REVIEW_BLOCKS_NAV } from "#lib/stores/app/goToQueue";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { notEncodedPaths } from "#lib/stores/encoding/preflight";
  import { shortcutsStore, bindingEquals, eventKey } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionLabel, endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import {
    allSame, chosenAction, forcesVerification, isInert, lacksAudio, losesSubs, plural, sourceCounts, totalSourceMb,
    tracksAtRisk, type BatchNotifyChoice, type BatchSettings,
  } from "#lib/stores/encoding/startRecap";
  import { isBesideSource, moveOutput } from "#lib/stores/encoding/outputPath";
  import { moveDirLabel } from "#lib/stores/encoding/sourceAction";
  import { formatSize } from "#lib/utils";
  import type { OutputExistsPolicy, QualityMetric, SizeGuardMode, SourceAction } from "#lib/stores/types";
  import { ChevronDown, CircleAlert, Ellipsis, TriangleAlert, Info, ArrowUp, ArrowDown, Folder, FolderPlus, FolderPen, PanelRightClose, Pencil, Settings2, Undo2 } from "@lucide/svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import ReviewTracks from "./ReviewTracks.svelte";
  import { MeasuredRows } from "#lib/actions/measuredRows.svelte";
  import { CUSTOM_LABEL, CUSTOM_PRESET, presetSelectOptions } from "#lib/stores/encoding/filePreset";
  import { presetLabel as globalPresetLabel } from "#lib/stores/encoding/progressView";
  import { cleanDir } from "#lib/stores/files/outputDir";
  import { fixOutputName, outputNameProblem } from "#lib/stores/files/outputNameCheck";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { isUnreadable, unreadableNotice } from "#lib/stores/encoding/analysisError";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";

  const recap = $derived(startRecapUi.current);
  // Pistes en direct : modifiées dans l'inspecteur pendant la revue, la colonne et les alertes suivent.
  const liveTracks = $derived(recap?.liveTracks?.() ?? null);
  /** Fichiers dont le préréglage a été choisi sur leur ligne : un choix délibéré, pas un écart avec les règles à signaler. */
  let chosenPreset = $state<Set<string>>(new Set());
  // Réglages du fichier en direct (modifiés ici ou dans l'inspecteur) : nom, destination, détail et préréglage de la ligne.
  const liveEncode = $derived(recap?.liveEncode?.() ?? null);
  const allRows = $derived.by(() => {
    const base = recap?.rows ?? [];
    return base.map((r) => {
      const t = liveTracks?.get(r.key);
      const row = liveRow(r, liveEncode?.get(r.key), recap?.library);
      if (row.preset?.mismatch && chosenPreset.has(r.key)) row.preset = { ...row.preset, mismatch: false };
      return t ? { ...row, tracks: t } : row;
    });
  });
  /** Fichiers de la file écartés d'office : on le dit, au lieu de les laisser manquer sans explication. */
  const unreadable = $derived(encoder.files.filter(isUnreadable));
  const encodeSig = $derived(liveEncode ? [...liveEncode.values()].map((e) => e.key).join("|") : "");

  /** À droite, une vidéo de la revue : celle déjà choisie si elle en fait partie, sinon la première. */
  function showInReview(keys: readonly string[]) {
    if ([...encoder.selectedForState].some((p) => !keys.includes(p))) encoder.clearStateSelection();
    if (keys.length > 0 && !keys.includes(inspector.focusedPath ?? "")) inspector.setFocusedPath(keys[0]);
  }

  // ── État de la revue (une ouverture = un nouvel état) ─────────────────────
  let libChecked = $state<Set<string>>(new Set());
  let choices = $state<Map<string, SourceAction>>(new Map());
  let order = $state<string[]>([]);
  let excluded = $state<Set<string>>(new Set());
  /** Réglages changés ici (seuls ceux-là sont reportés sur les jobs). */
  let settings = $state<BatchSettings>({});
  let notify = $state<BatchNotifyChoice>({});
  let summary = $state<boolean | undefined>(undefined);
  /** Action de fin de file choisie dans la revue ; `undefined` : celle déjà programmée (ex. depuis Discord). */
  let endChoice = $state<EndActionId | undefined>(undefined);
  /** Dossier de sortie choisi pour tout ce lot ; `undefined` : celui de chaque fichier. */
  let outDir = $state<string | undefined>(undefined);
  /** Fichiers dont le dossier de sortie a été choisi sur leur ligne : `outDir` ne les concerne pas. */
  let ownOutput = $state<Set<string>>(new Set());
  /** Ligne dont le nom est en cours de saisie. */
  let nameKey = $state<string | null>(null);
  let seeded: unknown = null;
  $effect.pre(() => {
    if (recap && seeded !== recap) {
      seeded = recap;
      libChecked = new Set(recap.rows.filter((r) => r.library?.selectable && r.libraryEditable && r.library.checked).map((r) => r.key));
      choices = new Map();
      order = recap.rows.map((r) => r.key);
      excluded = new Set();
      settings = {};
      notify = {};
      summary = undefined;
      endChoice = undefined;
      outDir = undefined;
      ownOutput = new Set();
      chosenPreset = new Set();
      nameKey = null;
      untrack(() => showInReview(recap.rows.map((r) => r.key)));
    }
  });

  // ── Espace disque en direct : une case de tri, un fichier retiré ou le dossier de sortie changent le volume écrit ──
  // Contrôle refait ~300 ms après le dernier changement (pas une commande par clic) ; une réponse dépassée par un
  // choix plus récent est ignorée. Le constat affiché reste en place pendant le calcul. À l'ouverture, rien : les
  // constats viennent d'être calculés pour ces mêmes choix.
  let diskSeeded: unknown = null;
  $effect(() => {
    const r = recap;
    const kept = new Set(libChecked);
    const out = new Set(excluded);
    const dir = outDir;
    const own = new Set(ownOutput);
    void encodeSig; // autres réglages = autre taille de sortie ou autre volume
    if (!r?.diskFor) return;
    if (diskSeeded !== r) { diskSeeded = r; return; }
    let stale = false;
    const timer = setTimeout(() => {
      const picked = { libraryKept: kept, excluded: out, outputDir: dir, ownOutput: own };
      void r.diskFor!(picked)
        .then((items) => { if (!stale && items && startRecapUi.current === r) startRecapUi.setDiskItems(items); })
        .catch(() => { /* contrôle impossible : le constat affiché reste */ });
      // Même chose pour les noms et les dossiers : un autre dossier ne contient pas les mêmes fichiers.
      void r.outputsFor?.(picked, encoder.onOutputExists)
        .then((res) => {
          if (stale || !res || startRecapUi.current !== r) return;
          startRecapUi.setOutputItems(res);
          startRecapUi.setOutputExistsPolicy(encoder.onOutputExists); // politique changée pendant le contrôle
        })
        .catch(() => { /* contrôle impossible : le constat affiché reste */ });
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  });

  // ── Réglages d'un fichier modifiés pendant la revue : contrôles (noms, dossiers), rangement et estimation refaits de même ──
  let checkSeeded: { recap: unknown; sig: string } | null = null;
  $effect(() => {
    const r = recap;
    const sig = encodeSig;
    if (!r?.recheck) return;
    if (checkSeeded?.recap !== r) { checkSeeded = { recap: r, sig }; return; }
    if (checkSeeded.sig === sig) return;
    let stale = false;
    const timer = setTimeout(() => {
      void r.recheck!(encoder.onOutputExists, { libraryKept: new Set(libChecked), excluded: new Set(excluded), outputDir: outDir, ownOutput: new Set(ownOutput) })
        .then((res) => {
          if (stale || startRecapUi.current !== r) return;
          checkSeeded = { recap: r, sig };
          startRecapUi.setRecheck(res);
          startRecapUi.setOutputExistsPolicy(encoder.onOutputExists); // politique changée pendant le contrôle
        })
        .catch(() => { /* contrôle impossible : les constats affichés restent */ });
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  });

  // Discord configuré ? (sinon pas d'interrupteur) — lu une fois, sans bloquer l'affichage.
  let discordReady = $state(false);
  onMount(() => {
    void invoke<Record<string, unknown>>("load_config")
      .then((c) => { discordReady = !!(c.discord_enabled ?? c.discordEnabled) && !c.discord_encoding_off; })
      .catch(() => { discordReady = false; });
  });

  // ── Lignes ────────────────────────────────────────────────────────────────
  /** Vérification effective : celle choisie ici, sinon celle de chaque fichier. */
  const verifyNow = $derived(settings.verify ?? encoder.verifyEnabled);
  const listed = $derived.by(() => {
    const byKey = new Map(allRows.map((r) => [r.key, r] as const));
    return order.flatMap((k) => byKey.get(k) ?? []).map((r) => ({
      ...r,
      ...(settings.verify !== undefined && { verifyEnabled: settings.verify }),
      // Dossier du lot changé : le « (1) » qui évite l'original suit le dossier.
      ...(outDir && !ownOutput.has(r.key) && { outputName: moveOutput(r.key, `${r.outputDir}\\${r.outputName}`, outDir).split("\\").pop() ?? r.outputName }),
    }));
  });
  const rows = $derived(listed.filter((r) => !excluded.has(r.key)));
  /** Fichiers que les contrôles annoncent « pas encodés » (sortie déjà là avec « Ignorer », dossier inutilisable). */
  const notRun = $derived(notEncodedPaths(recap?.preflight?.items ?? []));
  const badDirs = $derived(new Set(recap?.preflight?.items.find((x) => x.id === "output_dir")?.paths ?? []));
  /** Fichiers réellement encodés : le bouton, la durée et le gain ne comptent qu'eux. */
  const runRows = $derived(rows.filter((r) => !notRun.has(r.key)));
  const lackAudio = $derived(rows.filter((r) => lacksAudio(r.tracks)).length);
  // Sous-titres : fichiers qui les perdent tous sans que ce soit un choix fait à la main, et fichiers qui les gardent tous
  // faute de sous-titre dans les langues demandées.
  const byPath = $derived(new Map(encoder.files.map((f) => [f.path, f] as const)));
  const lostSubs = $derived(rows.filter((r) => {
    const f = byPath.get(r.key);
    if (!f || !losesSubs(r.tracks) || encoder.trackSelFor(f, "subs").origin === "manual") return false;
    const edits = encoder.trackEdits[f.path]?.edits ?? {};
    return !f.streams.some((s) => s.codec_type === "subtitle" && edits[String(s.index)]?.included !== undefined);
  }).map((r) => r.key));
  const lostSubSet = $derived(new Set(lostSubs));
  const allSubsKept = $derived(rows.filter((r) => {
    const f = byPath.get(r.key);
    return f !== undefined && encoder.trackSelFor(f, "subs").unmatched !== undefined;
  }).map((r) => r.key));
  /** Noms de sortie impossibles sous Windows : le lot ne part pas tant qu'il en reste. */
  const nameCtxOf = (r: { key: string; outputDir: string }) => ({ ext: extOf(r.key), dir: ownOutput.has(r.key) ? r.outputDir : (outDir ?? r.outputDir) });
  const badNames = $derived(rows.flatMap((r) => {
    const problem = outputNameProblem(byPath.get(r.key)?.output_name ?? "x", nameCtxOf(r));
    return problem ? [{ row: r, problem }] : [];
  }));
  function fixNames() {
    for (const { row } of [...badNames]) {
      const next = fixOutputName(byPath.get(row.key)?.output_name ?? "", nameCtxOf(row));
      if (next) encoder.renameFile(row.key, next);
    }
  }
  /** Sous-titres image gardés alors que la sortie est un MP4, qui ne sait pas les contenir. */
  const imageSubs = $derived(rows.filter((r) => r.tracks.subImage > 0 && /\.mp4$/i.test(r.outputName)).map((r) => r.key));
  const imageSubsToMkv = () => encoder.setFileSettings([...imageSubs], (f) => ({ ...encoder.fileSettings(f), container: "mkv" }));
  function dropImageSubs() {
    for (const key of [...imageSubs]) {
      for (const s of byPath.get(key)?.streams.filter((x) => x.codec_type === "subtitle" && isImageSubtitle(x.codec_name)) ?? []) {
        // Relu à chaque piste : chaque retrait s'appuie sur le précédent.
        const f = byPath.get(key);
        const e = f && fileTracksOf(f);
        const t = e?.views.after.find((x) => x.index === s.index);
        if (e && t?.included) setTrackIncluded(e, t, false);
      }
    }
  }
  /** Déjà compacts, mais réencodés quand même : même avis que « Copie conseillée » dans la liste (et mêmes réglages d'alerte). */
  const compact = $derived(rows.filter((r) => {
    const f = byPath.get(r.key);
    if (!f) return false;
    const s = encoder.fileSettings(f);
    return !heavier.includes(r.key) && s.videoMode !== "copy" && computeCopyAlert(f, appearance.codecAlert, s.videoCodec).suggest;
  }).map((r) => r.key));
  /** Taille MESURÉE (essai ou encodage déjà fait) au-dessus de l'original : lancer ne servirait à rien. */
  const heavier = $derived(rows.filter((r) => {
    const e = estimates.get(r.key);
    return e?.kind === "encode" && !!e.measured && e.gainPct >= 0;
  }).map((r) => r.key));
  const removeHeavier = () => { excluded = new Set([...excluded, ...heavier]); };
  const copyCompact = () => encoder.setFileSettings([...compact], (f) => ({ ...encoder.fileSettings(f), videoMode: "copy" }));
  const atRisk = $derived(rows.filter((r) => tracksAtRisk(r, choices)).length);
  const presetGaps = $derived(rows.filter((r) => r.preset?.mismatch).length);
  const counts = $derived(sourceCounts(rows, choices));
  const libEditable = $derived(rows.filter((r) => r.library?.selectable && r.libraryEditable));
  /** Fichiers inclus et rangés (un fichier retiré du lot ne compte pas). */
  const libKept = $derived(libEditable.filter((r) => libChecked.has(r.key)).length);
  const libOn = $derived(rows.filter((r) => r.library && r.library.state === "ready" && (!r.libraryEditable || libChecked.has(r.key))).length);
  /** Fichiers listés qui seront rangés en bibliothèque après l'encodage (pour eux, le dossier de sortie est une étape). */
  const libLater = $derived(listed.filter((r) => r.library && r.library.state === "ready" && (!r.libraryEditable || libChecked.has(r.key))).length);

  const estimates = $derived(new Map(encoder.files.map((f) => [f.path, fileEstimates.forFile(f)] as const)));
  /** Taille de sortie d'une ligne et, dessous, ce qu'elle change ; sans estimation, la taille d'origine. */
  function sizeCell(r: (typeof listed)[number]): { main: string; sub: string; title?: string } {
    const src = r.sizeMb > 0 ? formatSize(r.sizeMb, 0) : "—";
    const e = estimates.get(r.key);
    if (!e) return { main: src, sub: "" };
    const title = estimateTitle(e);
    if (e.kind === "encode") return { main: `≈ ${formatSize(e.expectedMb, 0)}`, sub: formatGain(e.gainPct), title };
    return { main: src, sub: e.kind === "copy" ? "copie" : "gain faible", title };
  }

  // ── Carte du lot et durée : fichiers inclus seulement ──
  const story = $derived.by(() => {
    const known = runRows.map((r) => ({ sourceMb: r.sizeMb, e: estimates.get(r.key) ?? null }));
    const total = sizeTotal(known.map(({ sourceMb, e }) => ({ sourceMb, outMb: e ? (e.kind === "encode" ? e.expectedMb : e.sourceMb) : null, done: false })));
    if (rows.length === 0) return { big: "Aucun fichier à lancer", aside: "", line: "Cochez au moins un fichier", fill: null };
    if (runRows.length === 0) return { big: "Aucun fichier à encoder", aside: "", line: "La raison est dans « À vérifier »", fill: null };
    return sizeStory(totalSourceMb(runRows), total.outMb, new Set(known.map(({ e }) => e?.kind ?? "")));
  });
  const pics = $derived(mosaicPick(rows.flatMap((r) => byPath.get(r.key) ?? []), (f) => workKeyOf(f) ?? f.path));
  /** Durée du lot en secondes ; l'estimation porte sur tous les fichiers, on en retire la part de ceux qui ne seront pas encodés. */
  const lotSecs = $derived.by(() => {
    const secs = recap?.estimate?.timeSecs ?? null;
    if (secs === null || runRows.length === 0 || runRows.length === listed.length) return runRows.length === 0 ? null : secs;
    const run = new Set(runRows.map((r) => r.key));
    return secs * timeShare(listed.flatMap((r) => {
      const f = byPath.get(r.key);
      return f ? [{ secs: f.duration_secs, copy: encoder.fileSettings(f).videoMode === "copy", kept: run.has(r.key) }] : [];
    }));
  });
  const timeText = $derived(lotSecs === null ? null : runRows.length === listed.length ? (recap?.estimate?.timeLabel ?? null) : `≈ ${formatApproxDuration(lotSecs)}`);
  let now = $state(Date.now());
  $effect(() => {
    const id = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(id);
  });

  // ── Dossier de destination : celui où la sortie arrivera (bibliothèque si rangée, sinon dossier de sortie) ──
  type Row = (typeof listed)[number];
  /** Le fichier sera rangé en bibliothèque, d'après les choix en cours. */
  const isSorted = (r: Row) => !!r.library && r.library.state !== "blocked" && (!r.libraryEditable || !r.library.selectable || libChecked.has(r.key));
  function destOf(r: Row): string {
    if (isSorted(r)) return r.library!.to;
    return ownOutput.has(r.key) ? r.outputDir : (outDir ?? r.outputDir);
  }
  /** Existence de chaque dossier affiché (chemin → oui / non) ; absent = pas encore connu (aucun indicateur). */
  let dirExists = $state<Map<string, boolean>>(new Map());
  $effect(() => {
    const paths = [...new Set(listed.map(destOf).filter((p) => p && !dirExists.has(p)))];
    if (paths.length === 0) return;
    let stale = false;
    void invoke<boolean[]>("dirs_exist", { paths })
      .then((res) => {
        if (stale) return;
        const next = new Map(dirExists);
        paths.forEach((p, i) => next.set(p, !!res[i]));
        dirExists = next;
      })
      .catch(() => {});
    return () => { stale = true; };
  });

  function toggleIncluded(key: string) {
    const next = new Set(excluded);
    next.has(key) ? next.delete(key) : next.add(key);
    excluded = next;
  }
  function move(key: string, delta: -1 | 1) {
    const i = order.indexOf(key), j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    order = next;
  }
  function toggleLib(key: string) {
    const next = new Set(libChecked);
    next.has(key) ? next.delete(key) : next.add(key);
    libChecked = next;
  }
  function setLibAll(on: boolean) { libChecked = on ? new Set(libEditable.map((r) => r.key)) : new Set(); }
  function setSource(key: string, a: SourceAction) { const next = new Map(choices); next.set(key, a); choices = next; }
  function setSourceAll(a: SourceAction) { choices = allSame(allRows, a); }
  const bulkValue = $derived.by(() => {
    if (rows.length === 0) return "";
    const first = chosenAction(rows[0], choices);
    return rows.every((r) => chosenAction(r, choices) === first) ? first : "";
  });

  // ── Réglages enregistrés (changés partout) ────────────────────────────────
  function setVerify(v: boolean) { encoder.setVerifyEnabled(v); settings = { ...settings, verify: v }; }
  function setQuality(v: QualityMetric) { encoder.setQualityMetric(v); settings = { ...settings, quality: v }; }
  function setGuard(v: SizeGuardMode) { encoder.setSizeGuardMode(v); settings = { ...settings, sizeGuard: v }; }
  function setExists(v: OutputExistsPolicy) { encoder.setOnOutputExists(v); startRecapUi.setOutputExistsPolicy(v); }

  const QUALITY: SelectOption<QualityMetric>[] = [
    { value: "none", label: "Aucun" }, { value: "vmaf", label: "VMAF" }, { value: "ssim", label: "SSIM" },
  ];
  const GUARD: SelectOption<SizeGuardMode>[] = [
    { value: "keep", label: "Garder l'original" }, { value: "warn", label: "Avertir" },
    { value: "discard", label: "Supprimer la sortie" }, { value: "off", label: "Ne rien faire" },
  ];
  const EXISTS: SelectOption<OutputExistsPolicy>[] = [
    { value: "number", label: "Numéroter" }, { value: "skip", label: "Ignorer" }, { value: "overwrite", label: "Écraser" },
  ];
  const SOURCE_OPTIONS: readonly { id: SourceAction; label: string }[] = [
    { id: "keep", label: "Conserver" }, { id: "move", label: "Déplacer" }, { id: "trash", label: "Corbeille" },
  ];
  /** Même choix, en liste compacte pour chaque ligne (la commande « toutes les sources » garde les boutons). */
  const SOURCE_SELECT: SelectOption<SourceAction>[] = SOURCE_OPTIONS.map((o) => ({ value: o.id, label: o.label }));

  // ── Points d'attention → fichiers concernés ───────────────────────────────
  // Un clic montre le fichier suivant concerné : il passe dans l'inspecteur (à droite) et sa ligne défile en vue ; la
  // revue reste affichée. La sélection n'est pas touchée (elle définit peut-être le lot).
  // Gros lots : seules les lignes proches de la zone visible sont montées (une ligne compte une soixantaine d'éléments).
  const vrows = new MeasuredRows(() => listed.map((r) => r.key));
  const shown = $derived(listed.slice(vrows.win.start, vrows.win.end));
  let headH = $state(0);
  const alertKeys = $derived({
    audio: rows.filter((r) => lacksAudio(r.tracks)).map((r) => r.key),
    risk: rows.filter((r) => tracksAtRisk(r, choices)).map((r) => r.key),
    preset: rows.filter((r) => r.preset?.mismatch).map((r) => r.key),
    inert: rows.filter((r) => isInert(r, choices)).map((r) => r.key),
  });
  // ── À vérifier : tout ce qui mérite un regard, le plus grave d'abord ──
  interface Point { id: string; severity: "error" | "warn" | "info"; keys: readonly string[]; title: string; detail: string; tip?: string; note?: string }
  const points = $derived.by<Point[]>(() => {
    const out: Point[] = [];
    const many = (n: number, one: string, more: string) => (n > 1 ? more : one);
    if (lackAudio > 0) out.push({ id: "audio", severity: "error", keys: alertKeys.audio, title: `${lackAudio} ${plural(lackAudio, "fichier")} sans piste audio en sortie`, detail: "vérifiez les langues cochées ou les pistes" });
    if (lostSubs.length > 0) {
      const n = lostSubs.length;
      out.push({ id: "subs", severity: "warn", keys: lostSubs, title: `${n} ${plural(n, "fichier")} ${many(n, "perd tous ses", "perdent tous leurs")} sous-titres`, detail: "aucun n'est dans vos langues" });
    }
    if (badNames.length > 0) {
      const n = badNames.length;
      out.push({ id: "names", severity: "error", keys: badNames.map((b) => b.row.key), title: `${n} ${plural(n, "nom")} de sortie impossible${n > 1 ? "s" : ""}`, detail: `${fileOf(badNames[0].row.key)?.output_name ?? ""} : ${badNames[0].problem}` });
    }
    if (imageSubs.length > 0) {
      const n = imageSubs.length;
      out.push({ id: "image-subs", severity: "error", keys: imageSubs, title: `${n} ${plural(n, "fichier")} : sous-titres image impossibles en MP4`, detail: `${many(n, "il échouera", "ils échoueront")} ; passez en MKV ou retirez ces sous-titres` });
    }
    if (atRisk > 0) out.push({ id: "risk", severity: "warn", keys: alertKeys.risk, title: `${atRisk} ${plural(atRisk, "fichier")} : pistes retirées et original traité`, detail: "elles ne seront plus récupérables" });
    if (presetGaps > 0) out.push({ id: "preset", severity: "warn", keys: alertKeys.preset, title: `${presetGaps} ${plural(presetGaps, "fichier")} sans le préréglage des règles automatiques`, detail: "voir son préréglage" });
    if (counts.inert > 0) out.push({ id: "inert", severity: "warn", keys: alertKeys.inert, title: `${counts.inert} ${many(counts.inert, "original ne sera pas traité", "originaux ne seront pas traités")}`, detail: "vérification désactivée ; choisissez un sort pour l'activer" });
    if (heavier.length > 0) {
      const n = heavier.length;
      out.push({ id: "heavier", severity: "warn", keys: heavier, title: `${n} ${plural(n, "vidéo")} ${many(n, "serait plus lourde", "seraient plus lourdes")} que l'original`, detail: "d'après une mesure faite sur ce fichier",
        tip: heavier.map((k) => estimateTitle(estimates.get(k)!)).join("\n\n") });
    }
    if (compact.length > 0) {
      const n = compact.length;
      out.push({ id: "compact", severity: "info", keys: compact, title: `${n} ${plural(n, "vidéo")} déjà ${plural(n, "compacte")}`, detail: `${many(n, "la", "les")} réencoder ferait perdre un peu de qualité`,
        tip: "Vidéo déjà en H.265 ou AV1 à faible débit : la réencoder ferait perdre un peu de qualité pour un gain faible" });
    }
    if (allSubsKept.length > 0) {
      const n = allSubsKept.length;
      out.push({ id: "subs-kept", severity: "info", keys: allSubsKept, title: `${n} ${plural(n, "fichier")} ${many(n, "garde tous ses", "gardent tous leurs")} sous-titres`, detail: "aucun n'est dans vos langues" });
    }
    if (unreadable.length > 0) {
      out.push({ id: "unreadable", severity: "info", keys: [], title: unreadableNotice(unreadable.length), detail: unreadable.map((f) => f.filename).join(", "), tip: unreadable.map((f) => f.path).join("\n") });
    }
    for (const x of recap?.preflight?.items ?? []) {
      const total = x.lines.length + x.more;
      out.push({ id: `pf-${x.id}`, severity: x.severity, keys: x.paths ?? [], title: x.title, detail: `${x.lines[0] ?? ""}${total > 1 ? ` (+${total - 1})` : ""}`, tip: x.lines.join("\n"), note: x.note });
    }
    const rank = { error: 0, warn: 1, info: 2 };
    return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
  });

  /** Ce qu'une ligne doit signaler à la place de son dossier, le plus grave d'abord. */
  function lineNotes(r: Row): { text: string; tone: "" | "warn" | "err"; tip?: string }[] {
    if (excluded.has(r.key)) return [{ text: "Retiré de ce lot", tone: "" }];
    const notes: { text: string; tone: "" | "warn" | "err"; tip?: string }[] = [];
    const n = r.tracks.dropped.length;
    if (badDirs.has(r.key)) notes.push({ text: "Dossier de sortie inutilisable : ne sera pas encodé", tone: "err" });
    else if (notRun.has(r.key)) notes.push({ text: "Ne sera pas encodé : ce nom de sortie est déjà pris", tone: "warn" });
    if (lacksAudio(r.tracks)) notes.push({ text: "Aucune piste audio en sortie", tone: "err" });
    if (lostSubSet.has(r.key)) {
      const langs = droppedSubLangs(r.tracks.dropped, langName);
      notes.push({ text: `Perd tous ses sous-titres${langs ? ` (${langs})` : ""}`, tone: "warn" });
    }
    if (tracksAtRisk(r, choices)) {
      const text = `Original ${chosenAction(r, choices) === "trash" ? "à la corbeille" : "déplacé"} · ${n} ${n > 1 ? "pistes retirées ne seront plus récupérables" : "piste retirée ne sera plus récupérable"}`;
      notes.push({ text, tone: "warn", tip: `${text} : ${r.tracks.dropped.join(", ")}` });
    }
    if (isBesideSource(r.key, `${ownOutput.has(r.key) ? r.outputDir : (outDir ?? r.outputDir)}\\${r.outputName}`)) {
      notes.push({ text: "« (1) » ajouté : l'original porte déjà ce nom", tone: "", tip: "La sortie est écrite à côté de l'original, qui n'est jamais écrasé" });
    }
    if (isInert(r, choices)) notes.push({ text: "Vérification désactivée : original non traité", tone: "warn" });
    if (r.library?.state === "blocked") notes.push({ text: `Non rangé en bibliothèque : ${r.library.note}`, tone: "warn" });
    return notes;
  }

  const cursor = new Map<string, number>();
  function showAlert(id: string, keys: readonly string[]) {
    const known = keys.filter((k) => listed.some((r) => r.key === k));
    if (known.length === 0) return;
    const i = (cursor.get(id) ?? 0) % known.length;
    cursor.set(id, i + 1);
    const key = known[i];
    inspector.setFocusedPath(key);
    vrows.scrollTo(key, headH);
    rowFlash.mark([key]);
  }
  const alertTitle = (n: number) => (n > 1 ? `Montrer les ${n} fichiers concernés, un par clic` : "Montrer le fichier concerné");

  // ── Destination : double-clic = ouvrir le dossier, ou le créer d'abord s'il est marqué « nouveau » ──
  async function openDest(dest: string) {
    if (!dest) return;
    if (dirExists.get(dest) === false) {
      try {
        await invoke("create_dir", { path: dest });
        const next = new Map(dirExists);
        next.set(dest, true);
        dirExists = next;
      } catch (e) {
        notice.show(`Dossier non créé : ${String(e)}`);
        return;
      }
    }
    void revealPath(dest);
  }

  // ── Réglages du fichier modifiés sur sa ligne ─────────────────────────────
  const fileOf = (key: string) => encoder.files.find((f) => f.path === key);

  // Destination : l'endroit où le fichier arrivera. Rangé (ou rangement impossible) = son dossier de bibliothèque ;
  // sinon = son dossier de sortie.
  const destInLibrary = (r: Row) => isSorted(r) || r.library?.state === "blocked";
  /** Destination choisie pour ce fichier (ici ou dans l'inspecteur) : peut être rétablie. */
  function hasOwnDest(r: Row): boolean {
    const f = fileOf(r.key);
    if (destInLibrary(r)) return f?.library_mode === "custom";
    return ownOutput.has(r.key) || (!outDir && !!cleanDir(f?.output_dir));
  }
  async function pickDest(r: Row) {
    const from = destOf(r);
    const inLibrary = destInLibrary(r);
    let dir: string | null = null;
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const picked = await dialog.open({ directory: true, defaultPath: from || undefined, title: `Destination de ${r.outputName}` });
      dir = typeof picked === "string" && picked ? picked : null;
    } catch (e) {
      notice.show(`Sélecteur de dossier indisponible : ${String(e)}`);
    }
    // La revue a pu être fermée pendant le choix : le lot est alors parti (ou annulé).
    if (!dir || dir === from || !startRecapUi.current) return;
    if (inLibrary) {
      encoder.setFileLibrary([r.key], "custom", dir);
      libChecked = new Set(libChecked).add(r.key);
    } else {
      encoder.setFileOutputDir([r.key], dir);
      ownOutput = new Set(ownOutput).add(r.key);
    }
    encoder.log(`Destination de « ${r.outputName} » : ${dir}`, "success");
  }
  function resetDest(r: Row) {
    if (destInLibrary(r)) encoder.setFileLibrary([r.key], "auto");
    else {
      encoder.setFileOutputDir([r.key], null);
      ownOutput = new Set([...ownOutput].filter((k) => k !== r.key));
    }
    encoder.log(`Destination prévue rétablie pour « ${r.outputName} »`, "success");
  }

  // Préréglage : même liste que l'inspecteur.
  const presets = $derived(encoder.allEncodePresets());
  const presetOptions = $derived(presetSelectOptions(presets, globalPresetLabel(encoder.activePresetId, encoder.customPresets) ?? CUSTOM_LABEL));
  function presetValue(key: string): string {
    const f = fileOf(key);
    const st = f ? encoder.filePresetState(f) : null;
    return st?.kind === "preset" ? st.preset.id : st?.kind === "custom" ? CUSTOM_PRESET : "";
  }
  /** Le préréglage posé par les règles automatiques est signalé comme tel. */
  function presetOptionsFor(r: Row, value: string) {
    return r.preset?.origin === "auto" ? presetOptions.map((o) => (o.value === value ? { ...o, label: `${o.label} (auto)` } : o)) : presetOptions;
  }
  const presetName = (value: string) => presetOptions.find((o) => o.value === value)?.label ?? CUSTOM_LABEL;
  function setPreset(r: Row, id: string) {
    encoder.setFilePreset([r.key], id || null);
    chosenPreset = new Set(chosenPreset).add(r.key);
    encoder.log(`Préréglage de « ${r.sourceName} » : ${presetOptions.find((o) => o.value === id)?.label ?? id}`, "success");
  }

  // Pistes : volet ouvert depuis la ligne ou le clic droit ; le reste (ordre, langues, calage) est dans l'inspecteur.
  let tracksOpen = $state<string | null>(null);
  function showTracks(key: string) {
    tracksOpen = null;
    inspectorPanel.reveal();
    inspector.focusSingle(key);
    inspector.setActiveTab("pistes");
  }

  // Nom de sortie : double-clic, crayon ou F2 ; Entrée ou clic ailleurs = valider, Échap = annuler. Extension fixe.
  let nameDraft = $state("");
  let nameEl = $state<HTMLInputElement | null>(null);
  const extOf = (key: string) => fileOf(key)?.output_ext ?? "";
  function startName(key: string) {
    const f = fileOf(key);
    if (!f || excluded.has(key)) return;
    nameDraft = f.output_name;
    vrows.scrollTo(key, headH); // F2 sur le fichier de l'inspecteur : sa ligne n'est peut-être pas montée
    nameKey = key;
  }
  $effect(() => { nameEl?.focus(); nameEl?.select(); });
  function commitName() {
    const key = nameKey;
    if (!key) return;
    nameKey = null;
    const next = typedName(nameDraft, extOf(key));
    if (next && next !== fileOf(key)?.output_name) encoder.renameFile(key, next);
  }
  function onNameKey(e: KeyboardEvent) {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) return;   // « Lancer » : valide aussi la saisie
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Enter") commitName(); else nameKey = null;
  }

  // ── Dossier de sortie du lot : celui de tous les fichiers s'il est commun, sinon « Mixte » ──
  const baseOutDir = $derived(listed.length === 1 ? listed[0].outputDir : commonValue(listed, (r) => r.outputDir));
  const outDirShown = $derived(outDir ?? baseOutDir);
  async function pickOutDir() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const picked = await dialog.open({ directory: true, defaultPath: outDirShown ?? undefined, title: "Dossier de sortie de ce lot" });
      if (typeof picked === "string" && picked) outDir = picked === baseOutDir ? undefined : picked;
    } catch (e) {
      notice.show(`Sélecteur de dossier indisponible : ${String(e)}`);
    }
  }

  // ── Ce lot seulement ──────────────────────────────────────────────────────
  const nativeOn = $derived(notify.native ?? encoder.nativeNotifyBatch);
  const discordOn = $derived(notify.discord ?? true);
  const summaryOn = $derived(summary ?? encoder.batchSummaryAuto);
  const endOn = $derived(endChoice ?? endAction.action);
  const END_OPTIONS = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ value: o.id, label: o.label })));

  // ── Panneau des réglages : à droite s'il y a la place, sinon réduit à une ligne tant qu'on ne l'ouvre pas ──
  const SIDE_MIN = 1040;
  let bodyW = $state(0);
  let narrowOpen = $state(false);
  let foldEl = $state<HTMLButtonElement | null>(null);
  const wide = $derived(bodyW === 0 || bodyW >= SIDE_MIN);
  const panelOpen = $derived(wide ? reviewPanel.shown : narrowOpen);
  const foldLine = $derived(settingsLine({ action: bulkValue as SourceAction | "", verify: verifyNow, end: endActionLabel(endOn), outDir }));
  async function setPanel(open: boolean) {
    if (wide) reviewPanel.set(open); else narrowOpen = open;
    await tick();
    foldEl?.focus(); // le bouton cliqué a disparu : le focus passe à celui qui fait l'inverse
  }

  // ── Lancement ─────────────────────────────────────────────────────────────
  const startLabel = $derived(runRows.length === 0 ? "Aucun fichier à lancer" : `Lancer l'encodage${runRows.length < rows.length ? ` · ${runRows.length} ${plural(runRows.length, "fichier")}` : ""}`);
  function confirm() {
    commitName();
    if (runRows.length === 0) return;
    if (badNames.length > 0) {
      showAlert("names", badNames.map((b) => b.row.key));
      notice.show(`Lot non lancé : ${badNames[0].problem} Corrigez le nom dans « À vérifier ».`);
      return;
    }
    // Comme les autres choix de « Ce lot seulement » : appliqué au lancement seulement (« Retour à la file » ne change rien).
    if (endChoice !== undefined && endChoice !== endAction.action) {
      void endAction.set(endChoice).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
    }
    recap?.settle({
      libraryKept: new Set(libChecked), sources: new Map(choices), order: [...order], excluded: new Set(excluded),
      settings: { ...settings }, notify: { ...notify }, summary, outputDir: outDir, ownOutput: new Set(ownOutput),
    });
    // Lancé depuis une page : elle laisse la place au lot en cours, au lieu de réapparaître.
    if (encoder.batchRunAuto) void windows.closeAllWindows();
  }
  function cancel() { recap?.settle(null); }
  // Le bouton « Lancer » vit dans la barre du bas (même place que le clic qui a ouvert la revue).
  $effect(() => {
    startRecapUi.setLauncher(recap ? { label: startLabel, disabled: runRows.length === 0, run: confirm } : null);
  });
  $effect(() => () => startRecapUi.setLauncher(null));
  // La revue occupe la zone centrale : une page ouverte maintenant resterait cachée derrière. On le dit au lieu de l'ouvrir.
  $effect(() => {
    windows.setBlocked(() => notice.show(REVIEW_BLOCKS_NAV));
    return () => windows.setBlocked(null);
  });

  // ── Menu contextuel d'une ligne (clic droit, Maj+F10 / touche Menu) ──────────────────────────────────────────
  let ctx = $state<{ x: number; y: number; key: string; end?: boolean } | null>(null);
  let ctxSub = $state<string | null>(null);
  function openCtx(e: MouseEvent, key: string) {
    e.preventDefault();
    ctxSub = null;
    ctx = { ...menuPoint(e), key };
  }
  /** « ⋯ » : le même menu, sous le bouton. */
  function openMore(e: MouseEvent, key: string) {
    const b = (e.currentTarget as Element).getBoundingClientRect();
    ctxSub = null;
    ctx = { x: b.right, y: b.bottom, key, end: true };
  }
  /** Clic droit dans le tableau : la ligne visée (délégation, les lignes ne sont pas focalisables). */
  function onTableCtx(e: MouseEvent) {
    const key = (e.target as Element | null)?.closest<HTMLElement>("[data-rv-key]")?.dataset.rvKey;
    if (key) openCtx(e, key);
  }
  /** Exécute PUIS ferme : le contenu du menu se recalcule après `ctx = null`. */
  function act(fn: (key: string) => void) {
    if (!ctx) return;
    const key = ctx.key;
    try { fn(key); } finally { ctx = null; }
  }
  const ctxRow = $derived(ctx ? (listed.find((r) => r.key === ctx?.key) ?? null) : null);
  const filesOf = (key: string) => encoder.files.filter((f) => f.path === key);
  const settingsReason = $derived(ctx ? fileSettingsUi.blockedReason(filesOf(ctx.key)) : undefined);
  function openSettings(key: string) { fileSettingsUi.open(filesOf(key)); }
  const ctxIndex = $derived(ctx ? listed.findIndex((r) => r.key === ctx?.key) : -1);

  // ── Clavier : Échap annule le lot, le raccourci « Lancer l'encodage » (Ctrl+Entrée par défaut) le lance ──
  // Phase de capture : passe avant les raccourcis globaux. On s'efface devant ce qui possède déjà la touche : liste
  // ouverte (Select), menu, vraie modale, palette, capture d'un raccourci, champ texte (Échap y vide la saisie).
  function overlayOpen(): boolean {
    // Seulement les surfaces visibles : la liste de la file (role="listbox") reste montée, masquée, sous la revue.
    const found = document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"], [aria-modal="true"], [data-surface="palette"], [data-surface="flyout"]');
    return Array.from(found).some((el) => el.checkVisibility());
  }
  function textFocused(): boolean {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    if (el instanceof HTMLTextAreaElement || el.isContentEditable) return true;
    return el instanceof HTMLInputElement && !["checkbox", "radio", "button", "range"].includes(el.type);
  }
  function onKey(e: KeyboardEvent) {
    if (!recap || shortcutsStore.capturing || e.repeat || overlayOpen()) return;
    if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      if (textFocused()) return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
      return;
    }
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const isShortcut = (id: string) => shortcutsStore.shortcuts.some((x) => x.id === id && bindingEquals(x.binding, pressed));
    if (isShortcut("start-encoding")) {
      e.preventDefault();
      e.stopPropagation();
      confirm();
    } else if (isShortcut("rename-file") && !textFocused()) {
      // Ligne du contrôle focalisé, sinon celle montrée dans l'inspecteur.
      const key = document.activeElement?.closest<HTMLElement>("[data-rv-key]")?.dataset.rvKey ?? inspector.focusedPath;
      if (!key || !listed.some((r) => r.key === key)) return;
      e.preventDefault();
      e.stopPropagation();
      startName(key);
    }
  }
  $effect(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
</script>

{#snippet pointRow(p: Point)}
  <li class="pt pt--{p.severity}" class:pt--keys={p.keys.length > 0 && !p.id.startsWith("pf-")} class:pt--full={["pf-overwrite", "pf-replace_copy", "pf-renamed", "pf-blocked", "names"].includes(p.id)} title={p.tip}>
    {#if p.severity === "error"}<CircleAlert class="ico" aria-hidden="true" />{:else if p.severity === "warn"}<TriangleAlert class="ico" aria-hidden="true" />{:else}<Info class="ico" aria-hidden="true" />{/if}
    <b>{p.title}</b>
    <span class="pt-detail">{p.detail}{#if p.note}<small>{p.note}</small>{/if}</span>
    {#if p.id === "subs"}
      <Button size="sm" variant="secondary" onclick={() => encoder.keepAllSubs(lostSubs)}>Les garder</Button>
      <Button size="sm" variant="ghost" onclick={() => { showAlert("subs", lostSubs.slice(0, 1)); tracksOpen = lostSubs[0]; }}>Choisir…</Button>
    {:else if p.id === "names"}
      <Button size="sm" variant="secondary" onclick={fixNames}>{badNames.length > 1 ? "Corriger les noms" : "Corriger le nom"}</Button>
    {:else if p.id === "image-subs"}
      <Button size="sm" variant="secondary" onclick={imageSubsToMkv}>Passer en MKV</Button>
      <Button size="sm" variant="ghost" onclick={dropImageSubs}>Retirer ces sous-titres</Button>
    {:else if p.id === "heavier"}
      <Select size="md" class="rv-preset" options={presetOptions} value={undefined as unknown as string} placeholder="Changer de préréglage…"
        onchange={(id) => { for (const r of rows.filter((x) => heavier.includes(x.key))) setPreset(r, id); }} aria-label="Changer le préréglage de ces vidéos" />
      <Button size="sm" variant="secondary" onclick={removeHeavier}>Retirer du lot</Button>
    {:else if p.id === "compact"}
      <Button size="sm" variant="secondary" onclick={copyCompact} title="La vidéo garde sa qualité d'origine ; les pistes et le nom suivent toujours vos réglages">Copier sans réencoder</Button>
    {/if}
    {#if p.keys.length > 0}
      <Button size="sm" variant="ghost" title={alertTitle(p.keys.length)} onclick={() => showAlert(p.id, p.keys)}>Montrer</Button>
    {/if}
  </li>
{/snippet}

<!-- Réglages du lot : colonne de droite, ou sous la carte dans une fenêtre étroite. -->
{#snippet settingsPanel()}
  <section class="pn" aria-label="Réglages du lot">
    <div role="group" aria-labelledby="rv-g2">
      <div class="pn-head">
        <h3 id="rv-g2">Réglages du lot</h3>
        <Button size="sm" variant="ghost" class="mv" bind:el={foldEl} onclick={() => void setPanel(false)} aria-expanded={true} aria-label="Réduire les réglages du lot" title="Réduire à une ligne"><PanelRightClose class="ico-sm" aria-hidden="true" /></Button>
      </div>
      <div class="rv-set">
        <span>Dossier de sortie</span>
        <span class="rv-outdir">
          {#if outDirShown}
            <FolderLink class="rv-path" path={outDirShown} title={outDir ? `${outDirShown} — choisi pour ce lot` : outDirShown}>{tailPath(outDirShown, 1)}</FolderLink>
          {:else}
            <span class="dim" title="Les fichiers du lot n'ont pas tous le même dossier de sortie">Mixte</span>
          {/if}
          {#if outDir}
            <Button size="sm" variant="ghost" class="mv" onclick={() => (outDir = undefined)} aria-label="Rétablir le dossier de sortie" title="Revenir au dossier de chaque fichier"><Undo2 class="ico-sm" aria-hidden="true" /></Button>
          {/if}
          <Button size="sm" onclick={pickOutDir} title="Choisir un autre dossier de sortie pour tous les fichiers de ce lot (sauf ceux rangés en bibliothèque ou dont la destination a été choisie sur leur ligne)">Changer…</Button>
        </span>
      </div>
      {#if libLater > 0}
        <!-- Rangement actif : la destination finale vient de la bibliothèque, ce dossier n'est qu'une étape. -->
        <p class="rv-hint">
          {libLater === listed.length ? (libLater > 1 ? "Les fichiers seront" : "Le fichier sera") : `${libLater} fichier${libLater > 1 ? "s" : ""} sur ${listed.length} ${libLater > 1 ? "seront" : "sera"}`}
          ensuite rangé{libLater > 1 ? "s" : ""} en bibliothèque : ce dossier n'est qu'une étape.
        </p>
      {/if}
      <div class="rv-set" title={`Ce que devient le fichier d'origine, seulement si la vérification est OK — « Déplacer » : vers « ${moveDirLabel(recap?.moveDir ?? "")} »`}>
        <span>Fichiers d'origine</span>
        <Select size="md" class={`rv-select rv-src--${bulkValue || "mixed"}`} options={SOURCE_SELECT} value={bulkValue as SourceAction}
          placeholder="Au cas par cas" onchange={setSourceAll} aria-label="Sort de tous les fichiers d'origine" title="Appliquer le même sort à tous les fichiers d'origine du lot" />
      </div>
      {#if bulkValue === "trash"}<p class="rv-hint">Chaque original part à la Corbeille Windows une fois sa nouvelle vidéo vérifiée. Vider la Corbeille le supprime pour de bon.</p>{/if}
      <div class="rv-set"><span>À la fin du lot</span><Select size="md" class="rv-select" options={END_OPTIONS} value={endOn} onchange={(v) => (endChoice = v)} aria-label="Action à la fin du lot" /></div>
      {#if libEditable.length > 0}
        <label class="rv-set"><span>Ranger en bibliothèque <span class="dim rv-n">{libKept} / {libEditable.length}</span></span>
          <Switch checked={libKept === libEditable.length} onchange={setLibAll} label="Ranger tous les fichiers en bibliothèque" /></label>
      {/if}
      <label class="rv-set"><span>Synthèse à la fin</span><Switch checked={summaryOn} onchange={(v) => (summary = v)} label="Synthèse à la fin du lot" /></label>
      <label class="rv-set"><span>Notification Windows</span><Switch checked={nativeOn} onchange={(v) => (notify = { ...notify, native: v })} label="Notification Windows de fin de lot" /></label>
      {#if discordReady}
        <label class="rv-set"><span>Messages Discord</span><Switch checked={discordOn} onchange={(v) => (notify = { ...notify, discord: v })} label="Messages Discord pour ce lot" /></label>
      {/if}
    </div>
    <div role="group" aria-labelledby="rv-g1">
      <div class="pn-head" title="Ces réglages sont enregistrés : les changer ici les change aussi pour les prochains lots.">
        <h3 id="rv-g1">Contrôles <span class="dim">valent aussi pour les prochains lots</span></h3>
      </div>
      <label class="rv-set"><span>Vérification</span><Switch checked={verifyNow} onchange={setVerify} label="Vérification des sorties" /></label>
      <div class="rv-set"><span>Score qualité</span><Select size="md" class="rv-select" options={QUALITY} value={settings.quality ?? encoder.qualityMetric} onchange={setQuality} aria-label="Score qualité" /></div>
      <div class="rv-set"><span>Si la sortie est plus lourde</span><Select size="md" class="rv-select" options={GUARD} value={settings.sizeGuard ?? encoder.sizeGuardMode} onchange={setGuard} aria-label="Si la sortie est plus lourde que l'original" /></div>
      <div class="rv-set"><span>Si la sortie existe</span><Select size="md" class="rv-select" options={EXISTS} value={encoder.onOutputExists} onchange={setExists} aria-label="Si la sortie existe" /></div>
      {#if encoder.onOutputExists === "overwrite"}<p class="rv-hint">Une vidéo du même nom déjà présente dans le dossier est mise à la Corbeille, puis remplacée.</p>{/if}
    </div>
  </section>
{/snippet}

{#if recap}
<section class="rv" class:rv--tight={!wide} aria-label="Revue avant encodage">
  <header class="rv-head">
    <h2 class="rv-title">Revue avant encodage</h2>
    <dl class="rv-stats">
      <div><dt>Fichiers</dt><dd>{runRows.length < allRows.length ? `${runRows.length} / ${allRows.length}` : runRows.length}</dd></div>
      <div title={recap.estimate?.timeTitle ?? "Durée estimée dès 3 fichiers encodés sur cette machine"}><dt>Durée estimée</dt><dd class:rv-unknown={!timeText}>{timeText ?? "inconnue"}</dd></div>
      {#if timeText && lotSecs !== null}<div title="Si le lot est lancé maintenant"><dt>Fin estimée</dt><dd>{clock(now + lotSecs * 1000)}</dd></div>{/if}
    </dl>
    <span class="rv-gap"></span>
    <Button size="md" onclick={cancel} title="Fermer la revue sans rien lancer (Échap)">Retour à la file</Button>
    <ShowInspectorButton />
  </header>

  <div class="rv-scroll" bind:clientWidth={bodyW} {@attach vrows.scroller}>
    <div class="rv-body" class:rv-body--side={wide && panelOpen}>
      <div class="rv-main">
        <section class="card" aria-label="Taille du lot" title={recap.estimate?.sizeTitle}>
          <div class="card-pics" aria-hidden="true">
            {#each pics as f (f.path)}<MediaThumb file={f} />{/each}
          </div>
          <div class="card-body">
            <p class="card-size"><b>{story.big}</b> {story.aside}</p>
            {#if story.fill !== null}<div class="card-bar"><span class="card-fill" style:width="{story.fill * 100}%"></span></div>{/if}
            {#if story.line}<p class="dim">{story.line}</p>{/if}
          </div>
        </section>

        {#if !panelOpen}
          <div class="fold">
            <b>Réglages du lot</b>
            <span class="fold-line" title={foldLine}>{foldLine}</span>
            <Button size="sm" variant="ghost" bind:el={foldEl} onclick={() => void setPanel(true)} aria-expanded={false} aria-label="Modifier les réglages du lot">Modifier</Button>
          </div>
        {:else if !wide}
          {@render settingsPanel()}
        {/if}

        {#if points.length > 0}
          <h3 class="sec">À vérifier <span class="dim">{points.length}</span></h3>
          <ul class="pts" aria-label="Points d'attention du lot">
            {#each points as p (p.id)}{@render pointRow(p)}{/each}
          </ul>
        {/if}

        <h3 class="sec">Fichiers <span class="dim">{listed.length}</span></h3>
        <div class="rv-table" role="table" aria-label="Fichiers du lot" aria-rowcount={listed.length + 1} oncontextmenu={onTableCtx}>
          <div class="rv-row rv-row--head" role="row" aria-rowindex={1} bind:clientHeight={headH}>
            <span role="columnheader" class="c-img"><span class="sr-only">Inclure</span></span>
            <span role="columnheader" class="c-name">Fichier</span>
            <span role="columnheader" class="c-tracks">Pistes</span>
            <span role="columnheader" class="c-preset">Préréglage</span>
            <span role="columnheader" class="c-size">Taille estimée</span>
            <span role="columnheader" class="c-act"><span class="sr-only">Actions</span></span>
          </div>
          <div class="rv-pad" role="presentation" style:height="{vrows.win.padTop}px" {@attach vrows.list}></div>
          {#each shown as r, n (r.key)}
            {@const i = vrows.win.start + n}
            {@const action = chosenAction(r, choices)}
            {@const out = excluded.has(r.key)}
            {@const file = byPath.get(r.key)}
            {@const preset = presetValue(r.key)}
            {@const name = nameParts(r.outputName, file?.cleaned?.season_episode)}
            {@const notes = lineNotes(r)}
            {@const size = sizeCell(r)}
            {@const dest = destOf(r)}
            {@const known = dirExists.get(dest)}
            <div class="rv-row {rowFlash.has(r.key) ? 'anim-row-hit' : ''}" class:rv-row--out={out} class:rv-row--focus={inspector.focusedPath === r.key} data-rv-key={r.key} role="row" aria-rowindex={i + 2} {@attach vrows.row(r.key)}>
              <span class="c-img" role="cell">
                {#if file}<RowThumb {file} kind="capture" />{/if}
                <input type="checkbox" checked={!out} onchange={() => toggleIncluded(r.key)} aria-label={`Inclure ${r.outputName} dans ce lot`} title="Inclure dans ce lot" />
                {#if file && durationClock(file.duration_secs)}<span class="dur"><span class="sr-only">Durée </span>{durationClock(file.duration_secs)}</span>{/if}
              </span>
              <span class="c-name" role="cell">
                {#if nameKey === r.key}
                  <span class="line">
                    <Field size="sm" bind:el={nameEl} bind:value={nameDraft} onblur={commitName} onkeydown={onNameKey} spellcheck={false} autocomplete="off"
                      aria-label={`Nom de sortie de ${r.sourceName}`} />
                    <span class="dim">{extOf(r.key)}</span>
                  </span>
                {:else}
                  <span class="line">
                    <span class="name" role="presentation" title={`${r.outputName}\n${r.detail}\nSource : ${r.sourceName}\nDouble-clic ou F2 : renommer`} ondblclick={() => startName(r.key)}><span class="name-head">{name.head}</span>{#if name.tail}<span class="name-tail">{name.tail}</span>{/if}<span class="name-ext">{name.ext}</span></span>
                    <Button size="sm" variant="ghost" class="mv row-hint" disabled={out} onclick={() => startName(r.key)} aria-label={`Renommer ${r.outputName}`} title="Renommer la sortie (F2)"><Pencil class="ico-sm" aria-hidden="true" /></Button>
                  </span>
                {/if}
                <span class="line sub">
                  <span class="sub-preset" class:warn={r.preset?.mismatch}>{presetName(preset)} ·</span>
                  {#if notes.length > 0}
                    <span class="cut {notes[0].tone}" title={[...notes.map((x) => x.tip ?? x.text), dest && `Destination : ${dest}`].filter(Boolean).join("\n")}>{notes[0].text}</span>
                  {:else}
                    {#if known === false}<FolderPlus class="ico-sm" aria-hidden="true" />{:else}<Folder class="ico-sm" aria-hidden="true" />{/if}
                    <span class="dest" role="presentation" ondblclick={() => void openDest(dest)}>
                      <FolderLink class="rv-path" path={dest} title={known === false ? `${dest}\nSera créé au lancement — double-clic pour le créer maintenant et l'ouvrir` : `${dest}\nDouble-clic pour ouvrir le dossier`}>{dest ? tailPath(dest) : "dossier de sortie"}</FolderLink>
                    </span>
                    {#if known === false}<span class="cut">· dossier créé au lancement</span>{/if}
                    {#if action !== "keep"}<span class="cut" class:warn={action === "trash"} title={forcesVerification(r, choices) ? "Vérification activée pour ce fichier, afin de pouvoir traiter l'original" : undefined}>· original {action === "trash" ? "à la corbeille" : "déplacé"}</span>{/if}
                  {/if}
                  {#if hasOwnDest(r)}
                    <Button size="sm" variant="ghost" class="mv row-hint" disabled={out} onclick={() => resetDest(r)} aria-label={`Rétablir la destination de ${r.outputName}`} title="Rétablir la destination prévue"><Undo2 class="ico-sm" aria-hidden="true" /></Button>
                  {/if}
                  <Button size="sm" variant="ghost" class="mv row-hint" disabled={out} onclick={() => void pickDest(r)} aria-label={`Changer la destination de ${r.outputName}`} title="Choisir la destination de ce fichier"><FolderPen class="ico-sm" aria-hidden="true" /></Button>
                </span>
              </span>
              <span class="c-tracks" role="cell">
                <Flyout label={`Pistes de ${r.outputName}`} title={r.tracks.dropped.length ? `Retirées : ${r.tracks.dropped.join(", ")}\nCliquez pour choisir les pistes` : "Choisir les pistes audio et sous-titres"}
                  variant="secondary" size="md" width={480} triggerClass={`rv-tracks${lacksAudio(r.tracks) ? " rv-tracks--err" : ""}`} disabled={out || !file}
                  bind:open={() => tracksOpen === r.key, (v) => { if (v) tracksOpen = r.key; else if (tracksOpen === r.key) tracksOpen = null; }}>
                  {#snippet trigger()}<span class="cut">{lacksAudio(r.tracks) ? "Aucun audio" : trackLines(r.tracks).kept}</span><ChevronDown class="ico-sm" aria-hidden="true" />{/snippet}
                  {#if file}<ReviewTracks {file} onmore={() => showTracks(r.key)} />{/if}
                </Flyout>
              </span>
              <span class="c-preset" role="cell">
                <Select size="md" class={`rv-preset${r.preset?.mismatch ? " rv-preset--warn" : ""}`} options={presetOptions} value={preset} placeholder={CUSTOM_LABEL}
                  onchange={(id) => setPreset(r, id)} disabled={out} aria-label={`Préréglage de ${r.sourceName}`}
                  title={r.preset?.mismatch ? `Les règles automatiques donneraient « ${r.preset.expectedLabel ?? "aucun préréglage"} »` : `${r.detail}${r.preset?.origin === "auto" ? "\nChoisi par les règles automatiques" : ""}`} />
                <Button size="sm" variant="ghost" class="mv" disabled={out} onclick={() => openSettings(r.key)} aria-label={`Paramètres d'encodage de ${r.outputName}`} title="Modifier les paramètres d'encodage sans créer de préréglage"><Settings2 class="ico-sm" aria-hidden="true" /></Button>
              </span>
              <span class="c-size" role="cell" title={size.title}><span>{out ? "—" : size.main}</span>{#if !out && size.sub}<span class="dim">{size.sub}</span>{/if}</span>
              <span class="c-act" role="cell">
                <Button size="sm" variant="ghost" class="mv row-hint mv-order" disabled={i === 0} onclick={() => move(r.key, -1)} aria-label={`Monter ${r.outputName}`} title="Monter dans la file"><ArrowUp class="ico-sm" aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" class="mv row-hint mv-order" disabled={i === listed.length - 1} onclick={() => move(r.key, 1)} aria-label={`Descendre ${r.outputName}`} title="Descendre dans la file"><ArrowDown class="ico-sm" aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" class="mv" onclick={(e) => openMore(e, r.key)} aria-haspopup="menu" aria-label={`Autres actions pour ${r.outputName}`} title="Destination, fichier d'origine, ordre… (clic droit)"><Ellipsis class="ico-sm" aria-hidden="true" /></Button>
              </span>
            </div>
          {/each}
          <div class="rv-pad" role="presentation" style:height="{vrows.win.padBottom}px"></div>
        </div>
        {#if libOn > 0 || counts.forcedVerify > 0}
          <p class="rv-foot">
            {#if libOn > 0}{libOn} {plural(libOn, "fichier rangé", "fichiers rangés")} en bibliothèque.{/if}
            {#if counts.forcedVerify > 0} La vérification sera activée pour {counts.forcedVerify} {plural(counts.forcedVerify, "fichier")} afin de pouvoir traiter {plural(counts.forcedVerify, "l'original", "les originaux")}.{/if}
          </p>
        {/if}
      </div>
      {#if wide && panelOpen}{@render settingsPanel()}{/if}
    </div>
  </div>
</section>

{#if ctx && ctxRow}
  {@const row = ctxRow}
  {@const isOut = excluded.has(row.key)}
  {@const dest = destOf(row)}
  {@const action = chosenAction(row, choices)}
  {@const preset = presetValue(row.key)}
  <Menu x={ctx.x} y={ctx.y} alignEnd={ctx.end} label={row.outputName} class="ctx-menu" bind:sub={ctxSub} flyLabel="Préréglage" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={row.sourceName}>{row.outputName}</span></div>
    <div class="ctx-detect-info">{row.detail}{row.sizeMb > 0 ? ` · ${formatSize(row.sizeMb)}` : ""}</div>
    <MenuSeparator />
    <MenuItem reserve="check" onclick={() => act((k) => inspector.setFocusedPath(k))}>Montrer dans l'inspecteur</MenuItem>
    <MenuItem reserve="check" disabled={isOut} onclick={() => act(startName)}>Renommer la sortie</MenuItem>
    <MenuItem reserve="check" disabled={isOut} onclick={() => act((k) => (tracksOpen = k))}>Pistes…</MenuItem>
    <MenuItem reserve="check" disabled={isOut} sub="preset" expanded={ctxSub === "preset"} value={presetName(preset)}>Préréglage</MenuItem>
    <MenuItem reserve="check" disabled={!!settingsReason} note={settingsReason} onclick={() => act(openSettings)}>Paramètres d'encodage…</MenuItem>
    <MenuItem reserve="check" onclick={() => act(toggleIncluded)}>{isOut ? "Réinclure dans ce lot" : "Retirer de ce lot"}</MenuItem>
    <MenuItem reserve="check" disabled={ctxIndex <= 0} onclick={() => act((k) => move(k, -1))}>Monter</MenuItem>
    <MenuItem reserve="check" disabled={ctxIndex < 0 || ctxIndex >= listed.length - 1} onclick={() => act((k) => move(k, 1))}>Descendre</MenuItem>
    <MenuSeparator />
    <MenuItem reserve="check" disabled={!dest} onclick={() => act(() => void openDest(dest))}>{dirExists.get(dest) === false ? "Créer et ouvrir la destination" : "Ouvrir la destination"}</MenuItem>
    <MenuItem reserve="check" disabled={isOut} onclick={() => act(() => void pickDest(row))}>Changer la destination…</MenuItem>
    {#if hasOwnDest(row)}
      <MenuItem reserve="check" disabled={isOut} onclick={() => act(() => resetDest(row))}>Rétablir la destination prévue</MenuItem>
    {/if}
    {#if row.library && row.libraryEditable && row.library.selectable}
      <MenuItem checked={libChecked.has(row.key)} checkbox onclick={() => act(toggleLib)}>Ranger en bibliothèque</MenuItem>
    {/if}
    <MenuSeparator />
    <div class="ctx-detect-info">Fichier d'origine, si la vérification est OK</div>
    {#each SOURCE_OPTIONS as o (o.id)}
      <MenuItem checked={action === o.id} disabled={isOut} onclick={() => act((k) => setSource(k, o.id))}>{o.label}</MenuItem>
    {/each}
    {#snippet fly()}
      {#each presetOptionsFor(row, preset) as o (o.value)}
        <MenuItem checked={o.value === preset} onclick={() => act(() => setPreset(row, o.value))}>{o.label}</MenuItem>
      {/each}
    {/snippet}
  </Menu>
{/if}
{/if}

<style>
  /* Même grammaire que le lot en cours (RunReview) : bandeau, carte, liste à gauche, panneau à droite. */
  .rv { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .rv-head {
    flex: none; display: flex; align-items: center; gap: var(--sp-6); min-height: 64px; padding: var(--sp-4) var(--sp-7);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .rv-head :global(.btn) { flex: none; }
  .rv-title { margin: 0 var(--sp-6) 0 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  /* Un chiffre qui ne tient pas passe à la ligne, hors de vue : jamais coupé en deux. */
  .rv-stats { display: flex; flex-wrap: wrap; gap: var(--sp-6) var(--sp-7); height: 36px; margin: 0; min-width: 0; overflow: hidden; }
  .rv--tight .rv-title { margin-right: 0; }
  .rv--tight .rv-stats { column-gap: var(--sp-6); }
  .rv-stats div { display: flex; flex-direction: column; gap: 1px; white-space: nowrap; }
  .rv-stats dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rv-stats dd { margin: 0; font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rv-stats .rv-unknown { font-weight: 400; color: var(--color-subtext); }
  .rv-gap { flex: 1 1 auto; }

  .rv-scroll { flex: 1 1 0; min-height: 0; overflow: auto; }
  .rv-body {
    display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: var(--sp-7);
    padding: var(--sp-6) var(--sp-7) var(--sp-7); font-size: var(--fs-body); font-variant-numeric: tabular-nums; color: var(--color-text);
  }
  .rv-body--side { grid-template-columns: minmax(0, 1fr) 340px; }
  .rv-main { min-width: 0; container: rvmain / inline-size; }
  .rv-main b { font-weight: 600; }
  .dim { color: var(--color-subtext); font-weight: 400; }
  .warn { color: var(--color-warning); }
  .err { color: var(--color-danger); }
  .cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Carte du lot : même forme que le fichier en cours. */
  .card {
    display: grid; grid-template-columns: 208px minmax(0, 1fr); height: 136px; overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .card-pics { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; min-height: 0; overflow: hidden; }
  .card-body { display: flex; flex-direction: column; justify-content: center; gap: var(--sp-4); min-width: 0; padding: var(--sp-5) var(--sp-6); }
  .card-body p { margin: 0; }
  .card-size { color: var(--color-subtext); }
  .card-size b { font-family: var(--font-display); font-size: var(--fs-display); color: var(--color-text); white-space: nowrap; }
  .card-bar { height: var(--sp-3); border-radius: var(--sp-2); background: var(--color-track); overflow: hidden; }
  .card-fill { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }

  .sec { margin: var(--sp-6) 0 var(--sp-3); font-size: var(--fs-body); font-weight: 600; }
  .sec .dim { margin-left: var(--sp-2); }

  /* À vérifier : une ligne par point, seule l'icône est colorée. */
  .pts { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--color-border); }
  .pt { display: flex; align-items: center; gap: var(--sp-4); min-height: 40px; padding: var(--sp-2) 0; border-bottom: 1px solid var(--color-border); }
  .pt b { flex: none; }
  .pt-detail { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }
  /* Fichier remplacé ou refusé : le nom et la raison se lisent en entier, sans survol. */
  .pt--full .pt-detail { white-space: normal; overflow-wrap: anywhere; }
  .pt-detail small { display: block; font-size: var(--fs-xs); }
  .pt > :global(svg) { flex: none; color: var(--color-subtext); }
  .pt--error > :global(svg) { color: var(--color-danger); }
  .pt--warn > :global(svg) { color: var(--color-warning); }
  .pt :global(.btn) { flex: none; }

  /* Réglages repliés : une ligne qui dit l'essentiel. */
  .fold {
    display: flex; align-items: center; gap: var(--sp-5); min-height: 40px; margin-top: var(--sp-6); padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-6);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .fold b { flex: none; }
  .fold-line { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }

  /* Panneau des réglages : une seule surface, deux parties séparées par leur titre (comme « Activité »). */
  .pn { min-width: 0; overflow: hidden; padding-bottom: var(--sp-3); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .rv-main .pn { margin-top: var(--sp-6); }
  .pn-head { display: flex; align-items: center; justify-content: space-between; min-height: 36px; padding: 0 var(--sp-4) 0 var(--sp-6); background: var(--color-layer-2); }
  .pn-head h3 { margin: 0; font-size: var(--fs-body); font-weight: 600; }
  .pn-head .dim { margin-left: var(--sp-2); font-size: var(--fs-xs); }
  .rv-set { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-height: 40px; padding: var(--sp-2) var(--sp-6); }
  .rv-set > span:first-child { flex: none; white-space: nowrap; }
  .rv-set :global(.select.rv-select) { flex: 0 0 148px; width: 148px; }
  .rv-outdir { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-3); min-width: 0; }
  .rv-hint { margin: 0; padding: 0 var(--sp-6) var(--sp-3); font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); }
  .rv-n { margin-left: var(--sp-2); font-size: var(--fs-xs); }

  /* Fichiers : lignes de la file (image, nom, deuxième ligne), réglages à droite. */
  .rv-table { display: flex; flex-direction: column; min-width: 0; border-top: 1px solid var(--color-border); }
  .rv-row {
    --rthumb-h: 56px;
    display: grid; grid-template-columns: 100px minmax(0, 1fr) 180px 172px 92px 72px; align-items: center; column-gap: var(--sp-5);
    min-height: 57px; border-bottom: 1px solid var(--color-border);
    background-image: linear-gradient(var(--hit-tint), var(--hit-tint)); /* « Montrer » : la ligne s'éclaire (rowFlash) */
  }
  /* Hauteur des lignes non montées, au-dessus et en dessous. */
  .rv-pad { flex: none; }
  .rv-row:hover:not(.rv-row--head) { background: var(--row-hover); }
  /* Fichier affiché dans l'inspecteur : même marque que la sélection de la file. */
  .rv-row.rv-row--focus, .rv-row.rv-row--focus:hover { background: var(--row-selected); }
  .rv-row--focus .c-img::after { content: ""; position: absolute; inset: 0 auto 0 0; width: 3px; background: var(--color-accent); }
  .rv-row--head {
    position: sticky; top: 0; z-index: 1; min-height: 32px;
    background: var(--color-layer-0); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .rv-row--out .name, .rv-row--out .c-size { color: var(--color-subtext); }
  .rv-row--out .c-img :global(.rthumb) { opacity: 0.55; }

  .c-img { position: relative; align-self: stretch; overflow: hidden; }
  .c-img input { position: absolute; top: var(--sp-3); left: var(--sp-4); box-shadow: var(--sh-badge); }
  .c-img input:not(:checked) { background: var(--color-layer-3); }
  .dur {
    position: absolute; right: var(--sp-2); bottom: var(--sp-2); padding: var(--sp-1) var(--sp-2);
    border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg); font-size: var(--fs-2xs); line-height: 1;
  }
  .c-name { display: flex; flex-direction: column; min-width: 0; }
  .line { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; height: 20px; }
  .line:has(:global(.ctl-input)) { height: auto; }
  .line :global(.ctl-input) { flex: 1 1 auto; min-width: 0; }
  .line > :global(svg) { flex: none; color: var(--color-subtext); }
  .sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Le titre garde la moitié de la place, l'épisode et la suite le reste (ou plus si l'autre est court) ; extension entière. */
  .name { display: flex; min-width: 0; white-space: pre; font-weight: 500; }
  .name-head, .name-tail { flex: 1 1 50%; min-width: 0; max-width: max-content; overflow: hidden; text-overflow: ellipsis; }
  .name-head:only-of-type { flex: 0 1 auto; }
  .name-ext { flex: none; font-weight: 400; color: var(--color-subtext); }
  .dest { min-width: 0; }
  .rv :global(.rv-path) { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sub-preset { display: none; flex: none; white-space: nowrap; }

  .rv :global(.btn.mv) { flex: none; width: var(--ctl-h-sm); padding: 0; background-color: transparent; }
  /* Commandes discrètes : au survol de la ligne, sur la ligne montrée dans l'inspecteur ou au clavier. */
  .rv-row :global(.btn.row-hint:not(:focus-visible)) { opacity: 0; }
  .line :global(.btn.row-hint:not(:focus-visible)) { width: 0; min-width: 0; border-width: 0; overflow: hidden; }
  .rv-row:hover .line :global(.btn.row-hint:not(:disabled)) { width: var(--ctl-h-sm); }
  .rv-row:hover :global(.btn.row-hint:not(:disabled)), .rv-row--focus :global(.btn.mv-order:not(:disabled)) { opacity: 1; }

  .c-tracks, .c-preset { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .c-tracks :global(.btn.rv-tracks) { flex: 1 1 auto; justify-content: space-between; min-width: 0; font-weight: 400; }
  .c-tracks :global(.btn.rv-tracks:not(:disabled)) { color: var(--color-text); }
  .c-tracks :global(.btn.rv-tracks.rv-tracks--err:not(:disabled)) { color: var(--color-danger); }
  .c-preset :global(.select.rv-preset) { flex: 1 1 auto; min-width: 0; }
  .rv :global(.select.rv-preset--warn .select-value) { color: var(--color-warning); }
  .rv :global(.select.rv-src--trash .select-value) { color: var(--color-warning); }
  .c-size { display: flex; flex-direction: column; text-align: right; white-space: nowrap; }
  .c-size .dim { font-size: var(--fs-xs); }
  .c-act { display: flex; justify-content: flex-end; }
  .rv-foot { margin: var(--sp-5) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Place comptée : le préréglage passe sous le nom, l'ordre dans « ⋯ ». */
  @container rvmain (max-width: 859px) {
    .rv-row { grid-template-columns: 100px minmax(0, 1fr) 180px 92px 28px; }
    .c-preset, .rv-row :global(.btn.mv-order) { display: none; }
    .sub-preset { display: inline; }
    .pt--keys .pt-detail { visibility: hidden; }
  }
  /* Panneau pleine largeur : ses deux parties côte à côte. */
  @container rvmain (min-width: 640px) {
    .pn { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; }
  }
  /* Très étroit : les pistes passent sous le nom. */
  @container rvmain (max-width: 639px) {
    .card { grid-template-columns: 128px minmax(0, 1fr); }
    .rv-row:not(.rv-row--head) { grid-template-columns: 100px minmax(0, 1fr) 92px 28px; padding-bottom: 0; }
    .rv-row--head { grid-template-columns: 100px minmax(0, 1fr) 92px 28px; }
    .rv-row--head .c-tracks { display: none; }
    .rv-row:not(.rv-row--head) .c-tracks { grid-area: 2 / 2 / 3 / 4; padding-bottom: var(--sp-3); }
    .rv-row:not(.rv-row--head) .c-img { grid-row: 1 / 3; }
    .c-name { padding-top: var(--sp-3); }
    .pt { flex-wrap: wrap; }
    .pt--keys .pt-detail { flex-basis: 0; }
  }
</style>
