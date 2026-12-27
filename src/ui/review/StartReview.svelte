<!--
  StartReview — revue avant encodage, affichée À LA PLACE de la file (colonne centrale) pendant que le lot attend
  sa confirmation ; l'inspecteur reste à droite. Remplace l'ancienne fenêtre « Récapitulatif avant encodage ».
    · bandeau : chiffres du lot, « Annuler le lot », « Lancer N fichiers » ;
    · réglages : vérification, score qualité, garde-fou taille, « si la sortie existe » (réglages ENREGISTRÉS : les
      changer ici les change partout, et ils sont reportés sur les jobs de ce lot) ; sort des sources, synthèse et
      notifications (CE lot seulement) ;
    · points d'attention et contrôles avant encodage ;
    · le lot, fichier par fichier : inclure / retirer, ordre, nom, destination, pistes, préréglage, sort de la source.
      Nom, destination et préréglage s'écrivent sur le FICHIER (mêmes réglages que l'inspecteur), pas sur le lot seul.
  Ce composant ne calcule rien d'autre que l'état d'écran : il rend `startRecapUi` et lui rend la décision.
-->
<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Field, Flyout, FolderLink, Menu, MenuItem, MenuSeparator, Select, Switch, type SelectOption } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { commonValue, liveRow, tailPath, trackLines, typedName } from "#lib/review/reviewView";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { computeCopyAlert } from "#lib/stores/files/copyHint";
  import { revealPath } from "#lib/revealPath";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { shortcutsStore, bindingEquals, eventKey } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import {
    allSame, chosenAction, forcesVerification, isInert, lacksAudio, losesSubs, plural, sourceCounts, totalSourceMb,
    tracksAtRisk, type BatchNotifyChoice, type BatchSettings,
  } from "#lib/stores/encoding/startRecap";
  import { moveDirLabel } from "#lib/stores/encoding/sourceAction";
  import { formatSize } from "#lib/utils";
  import type { OutputExistsPolicy, QualityMetric, SizeGuardMode, SourceAction } from "#lib/stores/types";
  import { ChevronDown, CircleAlert, TriangleAlert, Info, ArrowUp, ArrowDown, FolderCheck, FolderPlus, FolderPen, Pencil, Settings2, Undo2 } from "@lucide/svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import ReviewTracks from "./ReviewTracks.svelte";
  import { MeasuredRows } from "#lib/actions/measuredRows.svelte";
  import { CUSTOM_LABEL, CUSTOM_PRESET, presetSelectOptions } from "#lib/stores/encoding/filePreset";
  import { presetLabel as globalPresetLabel } from "#lib/stores/encoding/progressView";
  import { cleanDir } from "#lib/stores/files/outputDir";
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
      void r.diskFor!({ libraryKept: kept, excluded: out, outputDir: dir, ownOutput: own })
        .then((items) => { if (!stale && items && startRecapUi.current === r) startRecapUi.setDiskItems(items); })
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
      void r.recheck!(encoder.onOutputExists)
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
      .then((c) => { discordReady = !!(c.discord_enabled ?? c.discordEnabled); })
      .catch(() => { discordReady = false; });
  });

  // ── Lignes ────────────────────────────────────────────────────────────────
  /** Vérification effective : celle choisie ici, sinon celle de chaque fichier. */
  const verifyNow = $derived(settings.verify ?? encoder.verifyEnabled);
  const listed = $derived.by(() => {
    const byKey = new Map(allRows.map((r) => [r.key, r] as const));
    return order.flatMap((k) => byKey.get(k) ?? []).map((r) => (settings.verify !== undefined ? { ...r, verifyEnabled: settings.verify } : r));
  });
  const rows = $derived(listed.filter((r) => !excluded.has(r.key)));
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
  const allSubsKept = $derived(rows.filter((r) => {
    const f = byPath.get(r.key);
    return f !== undefined && encoder.trackSelFor(f, "subs").unmatched !== undefined;
  }).map((r) => r.key));
  /** Déjà compacts, mais réencodés quand même : même avis que « Copie conseillée » dans la liste (et mêmes réglages d'alerte). */
  const compact = $derived(rows.filter((r) => {
    const f = byPath.get(r.key);
    if (!f) return false;
    const s = encoder.fileSettings(f);
    return s.videoMode !== "copy" && computeCopyAlert(f, appearance.codecAlert, s.videoCodec).suggest;
  }).map((r) => r.key));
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
  function sizeCell(r: (typeof listed)[number]): string {
    const src = r.sizeMb > 0 ? formatSize(r.sizeMb) : "—";
    const e = estimates.get(r.key);
    if (e?.kind === "lowGain") return `${src} · gain faible`;
    return e?.kind === "encode" ? `${src} → ≈ ${formatSize(e.expectedMb)}` : src;
  }
  // Colonnes fixes : tout se modifie sur la ligne, rien n'en sort selon le lot.
  const gridCols = $derived(
    [
      "48px", "minmax(180px, 2fr)", "minmax(170px, 1.4fr)",
      "200px",
      "minmax(170px, 1fr)", "minmax(140px, 0.7fr)", "130px", "56px",
    ].join(" "),
  );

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
    { value: "off", label: "Désactivé" }, { value: "warn", label: "Avertir" }, { value: "discard", label: "Supprimer la sortie" },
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
  const cursor = new Map<string, number>();
  function showAlert(id: string, keys: readonly string[]) {
    const known = keys.filter((k) => listed.some((r) => r.key === k));
    if (known.length === 0) return;
    const i = (cursor.get(id) ?? 0) % known.length;
    cursor.set(id, i + 1);
    const key = known[i];
    inspector.setFocusedPath(key);
    vrows.scrollTo(key, headH);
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

  // ── Lancement ─────────────────────────────────────────────────────────────
  const startLabel = $derived(`Lancer ${rows.length} ${plural(rows.length, "fichier")}`);
  function confirm() {
    commitName();
    if (rows.length === 0) return;
    // Comme les autres choix de « Ce lot seulement » : appliqué au lancement seulement (« Annuler le lot » ne change rien).
    if (endChoice !== undefined && endChoice !== endAction.action) {
      void endAction.set(endChoice).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
    }
    recap?.settle({
      libraryKept: new Set(libChecked), sources: new Map(choices), order: [...order], excluded: new Set(excluded),
      settings: { ...settings }, notify: { ...notify }, summary, outputDir: outDir, ownOutput: new Set(ownOutput),
    });
  }
  function cancel() { recap?.settle(null); }
  // Le bouton « Lancer » vit dans la barre du bas (même place que le clic qui a ouvert la revue).
  $effect(() => {
    startRecapUi.setLauncher(recap ? { label: startLabel, disabled: rows.length === 0, run: confirm } : null);
  });
  $effect(() => () => startRecapUi.setLauncher(null));

  // ── Menu contextuel d'une ligne (clic droit, Maj+F10 / touche Menu) ──────────────────────────────────────────
  let ctx = $state<{ x: number; y: number; key: string } | null>(null);
  function openCtx(e: MouseEvent, key: string) {
    e.preventDefault();
    ctx = { ...menuPoint(e), key };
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

{#snippet alert(id: string, severity: "error" | "warn" | "info", keys: readonly string[], title: string, detail: string, tip?: string, actions?: Snippet)}
  <li class="rv-alert rv-alert--{severity}" title={tip}>
    {@render alertBody(severity, title, detail)}
    {#if actions}{@render actions()}{/if}
    {#if keys.length > 0}
      <Button size="sm" variant="ghost" class="rv-show" title={alertTitle(keys.length)} onclick={() => showAlert(id, keys)}>Montrer</Button>
    {/if}
  </li>
{/snippet}

{#snippet lostSubsActions()}
  <Button size="sm" variant="secondary" class="rv-act" onclick={() => encoder.keepAllSubs(lostSubs)}>Les garder</Button>
  <Button size="sm" variant="ghost" class="rv-act" onclick={() => { showAlert("subs", lostSubs.slice(0, 1)); tracksOpen = lostSubs[0]; }}>Choisir…</Button>
{/snippet}

{#snippet compactActions()}
  <Button size="sm" variant="secondary" class="rv-act" onclick={copyCompact} title="La vidéo garde sa qualité d'origine ; les pistes et le nom suivent toujours vos réglages">Copier sans réencoder</Button>
{/snippet}

{#snippet alertBody(severity: "error" | "warn" | "info", title: string, detail: string)}
  {#if severity === "error"}<CircleAlert class="ico-sm" aria-hidden="true" />{:else if severity === "warn"}<TriangleAlert class="ico-sm" aria-hidden="true" />{:else}<Info class="ico-sm" aria-hidden="true" />{/if}
  <b>{title}</b>{#if detail}<span class="rv-alert-detail">{detail}</span>{/if}
{/snippet}

{#if recap}
<section class="rv" aria-label="Revue avant encodage">
  <header class="rv-head">
    <h2 class="rv-title">Revue avant encodage</h2>
    <dl class="rv-stats">
      <div><dt>Fichiers</dt><dd>{excluded.size > 0 ? `${rows.length} / ${allRows.length}` : rows.length}</dd></div>
      <div><dt>Source</dt><dd>{totalSourceMb(rows) > 0 ? formatSize(totalSourceMb(rows)) : "—"}</dd></div>
      <div title={recap.estimate?.sizeTitle}><dt>Sortie estimée</dt><dd>{recap.estimate?.sizeLabel ?? "—"}</dd></div>
      <div title={recap.estimate?.timeTitle ?? "Durée estimée dès 3 fichiers encodés sur cette machine"}><dt>Durée estimée</dt><dd class:rv-unknown={!recap.estimate?.timeLabel}>{recap.estimate?.timeLabel ?? "inconnue"}</dd></div>
    </dl>
    <span class="rv-gap"></span>
    <Button size="md" onclick={cancel} title="Annuler le lot (Échap) — rien n'a été lancé">Annuler le lot</Button>
  </header>

  <div class="rv-scroll" {@attach vrows.scroller}>
    <div class="rv-settings">
      <div class="rv-group" role="group" aria-labelledby="rv-g1">
        <span class="rv-group-title" id="rv-g1" title="Ces réglages sont enregistrés : les changer ici les change aussi pour les prochains lots.">Réglages</span>
        <label class="rv-set"><span>Vérification</span><Switch checked={verifyNow} onchange={setVerify} label="Vérification des sorties" /></label>
        <div class="rv-set"><span>Score qualité</span><Select size="md" class="rv-select" options={QUALITY} value={settings.quality ?? encoder.qualityMetric} onchange={setQuality} aria-label="Score qualité" /></div>
        <div class="rv-set"><span>Si la sortie est plus lourde</span><Select size="md" class="rv-select" options={GUARD} value={settings.sizeGuard ?? encoder.sizeGuardMode} onchange={setGuard} aria-label="Si la sortie est plus lourde que l'original" /></div>
        <div class="rv-set"><span>Si la sortie existe</span><Select size="md" class="rv-select" options={EXISTS} value={encoder.onOutputExists} onchange={setExists} aria-label="Si la sortie existe" /></div>
      </div>
      <div class="rv-group" role="group" aria-labelledby="rv-g2">
        <span class="rv-group-title" id="rv-g2">Ce lot seulement</span>
        <div class="rv-set rv-set--dir">
          <span>Dossier de sortie</span>
          <span class="rv-outdir">
            {#if outDirShown}
              <FolderLink class="rv-path" path={outDirShown} title={outDir ? `${outDirShown} — choisi pour ce lot` : outDirShown}>{tailPath(outDirShown)}</FolderLink>
            {:else}
              <span class="rv-mixed" title="Les fichiers du lot n'ont pas tous le même dossier de sortie">Mixte</span>
            {/if}
            {#if outDir}
              <Button size="sm" variant="ghost" onclick={() => (outDir = undefined)} title="Revenir au dossier de chaque fichier">Rétablir</Button>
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
        <div class="rv-set" title={`Appliqué seulement si la vérification du fichier est OK — « Déplacer » : vers « ${moveDirLabel(recap.moveDir)} »`}>
          <span>Fichiers d'origine après réussite</span>
          <Select size="md" class={`rv-select rv-src rv-src--${bulkValue || "mixed"}`} options={SOURCE_SELECT} value={bulkValue as SourceAction}
            placeholder="Mixte" onchange={setSourceAll} aria-label="Sort de toutes les sources" title="Appliquer le même sort à toutes les sources du lot" />
        </div>
        {#if libEditable.length > 0}
          <label class="rv-set"><span>Ranger en bibliothèque <span class="rv-n">{libKept}/{libEditable.length}</span></span>
            <Switch checked={libKept === libEditable.length} onchange={setLibAll} label="Ranger tous les fichiers en bibliothèque" /></label>
        {/if}
        <div class="rv-pair">
        <label class="rv-set"><span>Synthèse à la fin</span><Switch checked={summaryOn} onchange={(v) => (summary = v)} label="Synthèse à la fin du lot" /></label>
        <label class="rv-set"><span>Notification Windows</span><Switch checked={nativeOn} onchange={(v) => (notify = { ...notify, native: v })} label="Notification Windows de fin de lot" /></label>
        </div>
        {#if discordReady}
          <label class="rv-set"><span>Messages Discord</span><Switch checked={discordOn} onchange={(v) => (notify = { ...notify, discord: v })} label="Messages Discord pour ce lot" /></label>
        {/if}
        <div class="rv-set"><span>À la fin du lot</span><Select size="md" class="rv-select" options={END_OPTIONS} value={endOn} onchange={(v) => (endChoice = v)} aria-label="Action à la fin du lot" /></div>
      </div>
    </div>

    {#if unreadable.length > 0 || lostSubs.length > 0 || compact.length > 0 || allSubsKept.length > 0 || lackAudio > 0 || atRisk > 0 || presetGaps > 0 || counts.inert > 0 || (recap.preflight && recap.preflight.items.length > 0)}
      <ul class="rv-alerts" aria-label="Points d'attention du lot">
        {#if unreadable.length > 0}
          {@render alert("unreadable", "info", [], unreadableNotice(unreadable.length), unreadable.map((f) => f.filename).join(", "), unreadable.map((f) => f.path).join("\n"))}
        {/if}
        {#if lackAudio > 0}
          {@render alert("audio", "error", alertKeys.audio, `${lackAudio} ${plural(lackAudio, "fichier")} sans piste audio en sortie`, "vérifiez les langues cochées ou le panneau Pistes.")}
        {/if}
        {#if lostSubs.length > 0}
          {@render alert("subs", "warn", lostSubs, `${lostSubs.length} ${plural(lostSubs.length, "fichier")} ${lostSubs.length > 1 ? "perdent" : "perd"} tous ${lostSubs.length > 1 ? "leurs" : "ses"} sous-titres`, "aucun dans les langues choisies.", undefined, lostSubsActions)}
        {/if}
        {#if allSubsKept.length > 0}
          {@render alert("subs-kept", "info", allSubsKept, `${allSubsKept.length} ${plural(allSubsKept.length, "fichier")} ${allSubsKept.length > 1 ? "gardent" : "garde"} tous ${allSubsKept.length > 1 ? "leurs" : "ses"} sous-titres`, "aucun n'est dans les langues choisies.")}
        {/if}
        {#if compact.length > 0}
          {@render alert("compact", "info", compact, `${compact.length} ${plural(compact.length, "vidéo")} déjà ${plural(compact.length, "compacte")}`, `${compact.length > 1 ? "les" : "la"} réencoder ferait perdre un peu de qualité pour un gain faible.`, "Vidéo déjà en H.265 ou AV1 à faible débit : la réencoder ferait perdre un peu de qualité pour un gain faible", compactActions)}
        {/if}
        {#if atRisk > 0}
          {@render alert("risk", "warn", alertKeys.risk, `${atRisk} ${plural(atRisk, "fichier")} : pistes retirées et source traitée`, "elles ne seront plus récupérables.")}
        {/if}
        {#if presetGaps > 0}
          {@render alert("preset", "warn", alertKeys.preset, `${presetGaps} ${plural(presetGaps, "fichier")} sans le préréglage des règles automatiques`, "voir la colonne Préréglage.")}
        {/if}
        {#if counts.inert > 0}
          {@render alert("inert", "warn", alertKeys.inert, `${counts.inert} ${plural(counts.inert, "source")} ne ${counts.inert > 1 ? "seront" : "sera"} pas traitée${counts.inert > 1 ? "s" : ""}`, "vérification désactivée ; choisissez un sort pour l'activer.")}
        {/if}
        {#each recap.preflight?.items ?? [] as item (item.id)}
          {@render alert(`pf-${item.id}`, item.severity, item.paths ?? [], item.title,
            `${item.lines[0] ?? ""}${item.lines.length + item.more > 1 ? ` (+${item.lines.length - 1 + item.more})` : ""}`, item.lines.join("\n"))}
        {/each}
      </ul>
    {/if}

    <div class="rv-table" role="table" aria-label="Fichiers du lot" aria-rowcount={listed.length + 1} style:--rv-cols={gridCols} oncontextmenu={onTableCtx}>
      <div class="rv-row rv-row--head" role="row" aria-rowindex={1} bind:clientHeight={headH}>
        <span role="columnheader" class="c-q"><span class="sr-only">Inclure et ordre</span></span>
        <span role="columnheader" class="c-name">Fichier</span>
        <span role="columnheader" class="c-dest">Destination</span>
        <span role="columnheader" class="c-tracks">Pistes</span>
        <span role="columnheader" class="c-preset">Préréglage</span>
        <span role="columnheader" class="c-size">Taille estimée</span>
        <span role="columnheader" class="c-src" title="Ce que devient le fichier d'origine quand l'encodage a réussi">Fichier d'origine</span>
        <span role="columnheader" class="c-mv"><span class="sr-only">Ordre</span></span>
      </div>
      <div class="rv-pad" role="presentation" style:height="{vrows.win.padTop}px" {@attach vrows.list}></div>
      {#each shown as r, n (r.key)}
        {@const i = vrows.win.start + n}
        {@const action = chosenAction(r, choices)}
        {@const out = excluded.has(r.key)}
        {@const tl = trackLines(r.tracks)}
        {@const preset = presetValue(r.key)}
        {@const file = fileOf(r.key)}
        <div class="rv-row" class:rv-row--out={out} class:rv-row--focus={inspector.focusedPath === r.key} data-rv-key={r.key} role="row" aria-rowindex={i + 2} {@attach vrows.row(r.key)}>
          <span class="c-q" role="cell">
            <input type="checkbox" checked={!out} onchange={() => toggleIncluded(r.key)} aria-label={`Inclure ${r.outputName} dans ce lot`} title="Inclure dans ce lot" />
            <span class="q-n" aria-hidden="true">{i + 1}</span>
          </span>
          <span class="c-name" role="cell">
            {#if nameKey === r.key}
              <span class="name-edit">
                <Field size="sm" bind:el={nameEl} bind:value={nameDraft} onblur={commitName} onkeydown={onNameKey} spellcheck={false} autocomplete="off"
                  aria-label={`Nom de sortie de ${r.sourceName}`} />
                <span class="meta">{extOf(r.key)}</span>
              </span>
            {:else}
              <span class="name-line">
                <span class="name" role="presentation" title={`${r.outputName}\nSource : ${r.sourceName}\nDouble-clic ou F2 : renommer`} ondblclick={() => startName(r.key)}>{r.outputName}</span>
                <Button size="sm" variant="ghost" class="mv row-hint" disabled={out} onclick={() => startName(r.key)} aria-label={`Renommer ${r.outputName}`} title="Renommer la sortie (F2)"><Pencil class="ico-sm" aria-hidden="true" /></Button>
              </span>
            {/if}
            <span class="meta">{r.detail}</span>
            {#if out}<span class="meta">Exclu de ce lot</span>
            {:else if lacksAudio(r.tracks)}<span class="meta meta--warn">Aucune piste audio en sortie</span>
            {:else if tracksAtRisk(r, choices)}<span class="meta meta--warn" title={r.tracks.dropped.join(", ")}>Pistes retirées : {r.tracks.dropped.join(", ")} · source {action === "trash" ? "à la corbeille" : "déplacée"}</span>{/if}
            {#if !out && forcesVerification(r, choices)}<span class="meta">Vérification activée pour ce fichier</span>
            {:else if !out && isInert(r, choices)}<span class="meta meta--warn">Vérification désactivée : source non traitée</span>{/if}
          </span>
          <span class="c-dest" role="cell">
            {#if r.library?.state === "blocked"}
              <span class="meta meta--warn dest-main" title={r.library.note}>Non trié — {r.library.note}</span>
            {:else}
              {@const dest = destOf(r)}
              {@const known = dirExists.get(dest)}
              {#if r.library && r.libraryEditable && r.library.selectable}
                <input type="checkbox" checked={libChecked.has(r.key)} onchange={() => toggleLib(r.key)} aria-label={`Ranger ${r.outputName} en bibliothèque`} title="Ranger en bibliothèque" />
              {/if}
              {#if known === true}
                <span class="dir dir--ok" role="img" aria-label="Dossier existant" title="Le dossier existe déjà"><FolderCheck class="ico" /></span>
              {:else if known === false}
                <span class="dir dir--new" title="Le dossier n'existe pas encore : il sera créé au lancement"><FolderPlus class="ico" aria-hidden="true" /><span>nouveau</span></span>
              {/if}
              <span class="rv-dest dest-main" role="presentation" ondblclick={() => void openDest(dest)}>
                <FolderLink class="rv-path" path={dest} title={known === false ? `${dest}\nSera créé au lancement — double-clic pour le créer maintenant et l'ouvrir` : `${dest}\nDouble-clic pour ouvrir le dossier`}>{dest ? tailPath(dest) : "dossier de sortie"}</FolderLink>
              </span>
            {/if}
            {#if hasOwnDest(r)}
              <Button size="sm" variant="ghost" class="mv" disabled={out} onclick={() => resetDest(r)} aria-label={`Rétablir la destination de ${r.outputName}`} title="Rétablir la destination prévue"><Undo2 class="ico-sm" aria-hidden="true" /></Button>
            {/if}
            <Button size="sm" variant="ghost" class="mv" disabled={out} onclick={() => void pickDest(r)} aria-label={`Changer la destination de ${r.outputName}`} title="Choisir la destination de ce fichier"><FolderPen class="ico-sm" aria-hidden="true" /></Button>
          </span>
          <span class="c-tracks" role="cell">
            <Flyout label={`Pistes de ${r.outputName}`} title={r.tracks.dropped.length ? `Retirées : ${r.tracks.dropped.join(", ")}\nCliquez pour choisir les pistes` : "Choisir les pistes audio et sous-titres"}
              variant="secondary" size="md" width={480} triggerClass={`rv-tracks${lacksAudio(r.tracks) ? " rv-tracks--err" : ""}`} disabled={out || !file}
              bind:open={() => tracksOpen === r.key, (v) => { if (v) tracksOpen = r.key; else if (tracksOpen === r.key) tracksOpen = null; }}>
              {#snippet trigger()}<span class="line">{tl.kept}</span><ChevronDown class="ico-sm" aria-hidden="true" />{/snippet}
              {#if file}<ReviewTracks {file} onmore={() => showTracks(r.key)} />{/if}
            </Flyout>
            {#if tl.dropped}<span class="line meta" class:meta--warn={tracksAtRisk(r, choices)}>{tl.dropped}</span>{/if}
          </span>
          <span class="c-preset" role="cell">
            <Select size="md" class={`rv-preset${r.preset?.mismatch ? " rv-preset--warn" : ""}`} options={presetOptionsFor(r, preset)} value={preset} placeholder={CUSTOM_LABEL}
              onchange={(id) => setPreset(r, id)} disabled={out} aria-label={`Préréglage de ${r.sourceName}`}
              title={r.preset?.mismatch ? `Les règles automatiques donneraient « ${r.preset.expectedLabel ?? "aucun préréglage"} »` : undefined} />
            <Button size="sm" variant="ghost" class="mv" disabled={out} onclick={() => openSettings(r.key)} aria-label={`Paramètres d'encodage de ${r.outputName}`} title="Modifier les paramètres d'encodage sans créer de préréglage"><Settings2 class="ico-sm" aria-hidden="true" /></Button>
          </span>
          <span class="c-size" role="cell" title={estimates.get(r.key)?.kind === "encode" ? "Taille source → taille de sortie estimée" : undefined}>{sizeCell(r)}</span>
          <span class="c-src" role="cell">
            <Select size="md" class={`rv-src rv-src--${action}`} options={SOURCE_SELECT} value={action} onchange={(a) => setSource(r.key, a)} disabled={out}
              aria-label={`Sort de la source de ${r.sourceName}`} title="Ce que devient la source si l'encodage réussit" />
          </span>
          <span class="c-mv" role="cell">
              <Button size="sm" variant="ghost" class="mv" disabled={i === 0} onclick={() => move(r.key, -1)} aria-label={`Monter ${r.outputName}`} title="Monter dans la file"><ArrowUp class="ico-sm" /></Button>
              <Button size="sm" variant="ghost" class="mv" disabled={i === listed.length - 1} onclick={() => move(r.key, 1)} aria-label={`Descendre ${r.outputName}`} title="Descendre dans la file"><ArrowDown class="ico-sm" /></Button>
            </span>
        </div>
      {/each}
      <div class="rv-pad" role="presentation" style:height="{vrows.win.padBottom}px"></div>
    </div>
    {#if libOn > 0 || counts.forcedVerify > 0}
      <p class="rv-foot">
        {#if libOn > 0}{libOn} {plural(libOn, "fichier rangé", "fichiers rangés")} en bibliothèque.{/if}
        {#if counts.forcedVerify > 0} La vérification sera activée pour {counts.forcedVerify} {plural(counts.forcedVerify, "fichier")} afin de pouvoir traiter la source.{/if}
      </p>
    {/if}
  </div>
</section>

{#if ctx && ctxRow}
  {@const row = ctxRow}
  {@const isOut = excluded.has(row.key)}
  {@const dest = destOf(row)}
  {@const action = chosenAction(row, choices)}
  <Menu x={ctx.x} y={ctx.y} label={row.outputName} class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={row.sourceName}>{row.outputName}</span></div>
    <div class="ctx-detect-info">{row.detail}{row.sizeMb > 0 ? ` · ${formatSize(row.sizeMb)}` : ""}</div>
    <MenuSeparator />
    <MenuItem reserve="check" onclick={() => act((k) => inspector.setFocusedPath(k))}>Montrer dans l'inspecteur</MenuItem>
    <MenuItem reserve="check" disabled={isOut} onclick={() => act(startName)}>Renommer la sortie</MenuItem>
    <MenuItem reserve="check" disabled={isOut} onclick={() => act((k) => (tracksOpen = k))}>Pistes…</MenuItem>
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
    <div class="ctx-detect-info">Source si la vérification est OK</div>
    {#each SOURCE_OPTIONS as o (o.id)}
      <MenuItem checked={action === o.id} disabled={isOut} onclick={() => act((k) => setSource(k, o.id))}>{o.label}</MenuItem>
    {/each}
  </Menu>
{/if}
{/if}

<style>
  .rv { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }

  /* Bandeau : même hauteur et même fond que la barre de la file. */
  .rv-head {
    flex: none; display: flex; align-items: center; gap: var(--sp-7); min-height: 64px; padding: var(--sp-4) var(--sp-7);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .rv-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); white-space: nowrap; margin-right: var(--sp-7); }
  .rv-stats { display: flex; gap: var(--sp-7); margin: 0; min-width: 0; overflow: hidden; }
  /* Chiffres clés empilés (libellé au-dessus), comme le bandeau de la fiche détaillée. */
  .rv-stats div { display: flex; flex-direction: column; gap: 1px; min-width: 7rem; white-space: nowrap; }
  .rv-stats dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rv-stats dd { margin: 0; font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rv-gap { flex: 1 1 auto; }

  .rv-scroll { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; container: rv / inline-size; }

  /* Réglages : deux groupes côte à côte, lignes « libellé — contrôle », séparés par un filet. */
  .rv-settings {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: var(--sp-6);
    padding: var(--sp-6) var(--sp-7) 0;
  }
  /* Maquette L3-02 : deux groupes en carte (couche 1, filet, rayon de groupe). */
  .rv-group {
    display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; padding: var(--sp-5) var(--sp-6) var(--sp-6);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .rv-pair { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-7); }
  .rv-group-title { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); padding-bottom: var(--sp-2); }
  .rv-set { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); min-height: var(--ctl-h-md); font-size: var(--fs-body-lg); color: var(--color-text); }
  .rv-set > span:first-child { flex: none; white-space: nowrap; }
  /* Listes : largeur fixe, alignées à droite comme les interrupteurs (le libellé garde sa ligne). */
  .rv-outdir { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-3); min-width: 0; }
  .rv-outdir :global(.rv-path) { min-width: 0; font-size: var(--fs-xs); }
  .rv-mixed { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Note rattachée à « Dossier de sortie » : on reprend une partie de l'écart du groupe pour la coller à sa ligne. */
  .rv-hint { margin: calc(var(--sp-3) * -1) 0 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); }
  .rv-set :global(.select.rv-select) { flex: 0 0 200px; width: 200px; }
  .rv-n { margin-left: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }

  /* Points d'attention : une ligne chacun, icône de couleur sémantique, sans cadre. */
  .rv-alerts { list-style: none; margin: 0; padding: var(--sp-5) var(--sp-7) 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .rv-alert {
    display: flex; align-items: center; gap: var(--sp-4); min-height: 36px; padding: 0 var(--sp-3) 0 var(--sp-5);
    border-radius: var(--r-ctl); background: var(--tint-neutral); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .rv-alert--error { background: var(--tint-danger); }
  .rv-alert--warn { background: var(--tint-warning); }
  .rv-alert b { flex: none; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .rv-alert-detail { flex: 1 1 auto; min-width: 0; margin-left: var(--sp-5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rv-alert > :global(svg) { flex: none; width: 18px; height: 18px; color: var(--color-subtext); }
  .rv-alert--error > :global(svg) { color: var(--color-danger); }
  .rv-alert--warn > :global(svg) { color: var(--color-warning); }
  .rv-alert :global(.btn.rv-act) { flex: none; font-size: var(--fs-xs); }
  .rv-alert :global(.btn.rv-show) { flex: none; margin-left: auto; font-weight: 400; font-size: var(--fs-xs); color: var(--color-text); }

  /* Le lot : grille de colonnes, en-tête comme celui du tableau, filets entre les lignes. */
  .rv-table { display: flex; flex-direction: column; min-width: 0; margin: var(--sp-5) var(--sp-7) var(--sp-6); }
  .rv-row {
    display: grid; grid-template-columns: var(--rv-cols);
    align-items: center; gap: var(--sp-5); min-height: 44px; padding: var(--sp-2) var(--sp-4); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs);
  }
  /* Hauteur des lignes non montées, au-dessus et en dessous. */
  .rv-pad { flex: none; }
  .rv-row:hover:not(.rv-row--head) { background: var(--row-hover); }
  /* Fichier affiché dans l'inspecteur (clic sur un point d'attention) : même marque que la sélection du tableau. */
  .rv-row.rv-row--focus, .rv-row.rv-row--focus:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .rv-row--head {
    position: sticky; top: 0; z-index: 1; min-height: var(--head-h); padding-block: 0;
    background: var(--color-layer-0); font-weight: 400; color: var(--color-subtext);
  }
  .rv-row--out .name, .rv-row--out .meta, .rv-row--out :global(.rv-path) { color: var(--color-subtext2); }
  .c-q { display: flex; align-items: center; gap: var(--sp-2); }
  .q-n { min-width: 16px; text-align: right; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .c-mv { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-1); }
  .rv-row :global(.btn.mv) { flex: none; width: var(--ctl-h-sm); padding: 0; background-color: transparent; }
  .c-size { color: var(--color-text); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .c-name { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  /* Nom de sortie en titre (texte courant, plus de monospace gras) ; épisode et détail dessous. */
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); font-weight: 400; color: var(--color-text); }
  .meta { color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta--warn { color: var(--color-warning); }
  .meta--err { color: var(--color-danger); }
  .name-line, .name-edit { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .name-edit :global(.ctl-input) { flex: 1 1 auto; min-width: 0; }
  /* Crayon discret : montré au survol de la ligne ou au clavier (le double-clic et F2 font la même chose). */
  .rv-row :global(.btn.row-hint:not(:focus-visible)) { opacity: 0; }
  .rv-row:hover :global(.btn.row-hint:not(:disabled)) { opacity: 1; }
  .c-dest, .c-preset { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .dest-main { flex: 1 1 auto; }
  .c-preset :global(.select.rv-preset) { flex: 1 1 auto; min-width: 0; }
  .rv :global(.select.rv-preset--warn .select-value) { color: var(--color-warning); }
  /* Pistes : audio sur la 1re ligne, sous-titres (et retraits) sur la 2e. */
  .c-tracks { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-1); min-width: 0; }
  .c-tracks :global(.btn.rv-tracks:not(:disabled)) { color: var(--color-text); }
  .c-tracks :global(.btn.rv-tracks) { max-width: 100%; min-width: 0; font-weight: 400; }
  .c-tracks :global(.btn.rv-tracks.rv-tracks--err:not(:disabled)) { color: var(--color-danger); }
  .c-tracks .line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Indicateur de dossier : existant (neutre) ou à créer (accent, il sera créé au lancement). */
  .dir { flex: none; display: inline-flex; align-items: center; gap: var(--sp-1); }
  .dir--ok { color: var(--color-subtext2); }
  /* À créer : icône + mot en texte d'accent (pas de pastille : badges en texte brut). */
  .dir--new { color: var(--color-accent); font-size: var(--fs-2xs); font-weight: 600; }
  /* Destination : une ligne, raccourcie par le début (derniers dossiers), chemin complet en infobulle. */
  .rv :global(.rv-path) {
    display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  /* Pistes retirées : neutres (c'est un choix) ; avertissement seulement si la source partira. */
  .drop { color: var(--color-subtext); }
  .drop.meta--warn { color: var(--color-warning); }

  /* Commun à tout le lot : une rangée de paires, sous les points d'attention, avant le tableau. */
  .rv-unknown { font-weight: 400; color: var(--color-subtext); }
  .c-src { justify-self: stretch; min-width: 0; }
  /* Sort de la source : liste compacte ; « Déplacer » en accent, « Corbeille » en avertissement, « Conserver » neutre. */
  .c-src :global(.select.rv-src) { width: 100%; }
  .rv :global(.select.rv-src--move .select-value) { color: var(--color-accent); }
  .rv :global(.select.rv-src--trash .select-value) { color: var(--color-warning); }
  .rv-dest { display: block; min-width: 0; }
  .rv-foot { margin: 0; padding: 0 var(--sp-7) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Place insuffisante pour toutes les colonnes : chaque fichier passe sur plusieurs lignes, rien ne sort de l'écran. */
  @container rv (max-width: 1245px) {
    .rv-row:not(.rv-row--head) {
      grid-template-columns: 48px minmax(0, 1fr) minmax(0, 1fr) 56px; row-gap: var(--sp-1); padding-block: var(--sp-3);
      grid-template-areas: "q name name mv" ". dest preset preset" ". size src src" ". tracks tracks tracks";
    }
    .rv-row--head { grid-template-columns: 48px minmax(0, 1fr); }
    .rv-row--head > :not(.c-q, .c-name) { display: none; }
    .rv-row:not(.rv-row--head) .c-q { grid-area: q; }
    .rv-row:not(.rv-row--head) .c-name { grid-area: name; }
    .rv-row:not(.rv-row--head) .c-mv { grid-area: mv; }
    .rv-row:not(.rv-row--head) .c-dest { grid-area: dest; }
    .rv-row:not(.rv-row--head) .c-preset { grid-area: preset; }
    .rv-row:not(.rv-row--head) .c-size { grid-area: size; }
    .rv-row:not(.rv-row--head) .c-src { grid-area: src; }
    .rv-row:not(.rv-row--head) .c-tracks { grid-area: tracks; }
  }
</style>
