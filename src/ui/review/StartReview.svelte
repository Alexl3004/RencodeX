<!--
  StartReview — revue avant encodage, affichée À LA PLACE de la file (colonne centrale) pendant que le lot attend
  sa confirmation ; l'inspecteur reste à droite. Remplace l'ancienne fenêtre « Récapitulatif avant encodage ».
    · bandeau : chiffres du lot, « Annuler le lot », « Lancer N fichiers » ;
    · réglages : vérification, score qualité, garde-fou taille, « si la sortie existe » (réglages ENREGISTRÉS : les
      changer ici les change partout, et ils sont reportés sur les jobs de ce lot) ; sort des sources, synthèse et
      notifications (CE lot seulement) ;
    · points d'attention et contrôles avant encodage ;
    · le lot, fichier par fichier : inclure / retirer, ordre, destination, pistes, préréglage, sort de la source.
  Ce composant ne calcule rien d'autre que l'état d'écran : il rend `startRecapUi` et lui rend la décision.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, FolderLink, Menu, MenuItem, MenuSeparator, Select, Switch, type SelectOption } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { commonValue, tailPath, trackLines } from "#lib/review/reviewView";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { revealPath } from "#lib/revealPath";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { shortcutsStore, bindingEquals, eventKey } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import {
    allSame, chosenAction, forcesVerification, isInert, lacksAudio, plural, sourceCounts, totalSourceMb,
    tracksAtRisk, type BatchNotifyChoice, type BatchSettings,
  } from "#lib/stores/encoding/startRecap";
  import { moveDirLabel } from "#lib/stores/encoding/sourceAction";
  import { formatSize } from "#lib/utils";
  import type { OutputExistsPolicy, QualityMetric, SizeGuardMode, SourceAction } from "#lib/stores/types";
  import { CircleAlert, TriangleAlert, Info, ArrowUp, ArrowDown, FolderCheck, FolderPlus } from "@lucide/svelte";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";

  const recap = $derived(startRecapUi.current);
  // Pistes en direct : modifiées dans l'inspecteur pendant la revue, la colonne et les alertes suivent.
  const liveTracks = $derived(recap?.liveTracks?.() ?? null);
  // Paramètres d'encodage en direct (fenêtre ouverte d'ici ou de l'inspecteur) : nom, détail et préréglage de la ligne.
  const liveEncode = $derived(recap?.liveEncode?.() ?? null);
  const allRows = $derived.by(() => {
    const base = recap?.rows ?? [];
    return base.map((r) => {
      const t = liveTracks?.get(r.key);
      const e = liveEncode?.get(r.key);
      return { ...r, ...(t ? { tracks: t } : {}), ...(e ? { detail: e.detail, outputName: e.outputName, preset: e.preset ?? r.preset } : {}) };
    });
  });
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
    void encodeSig; // autres paramètres d'encodage = autre taille de sortie
    if (!r?.diskFor) return;
    if (diskSeeded !== r) { diskSeeded = r; return; }
    let stale = false;
    const timer = setTimeout(() => {
      void r.diskFor!({ libraryKept: kept, excluded: out, outputDir: dir })
        .then((items) => { if (!stale && items && startRecapUi.current === r) startRecapUi.setDiskItems(items); })
        .catch(() => { /* contrôle impossible : le constat affiché reste */ });
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  });

  // ── Paramètres d'encodage modifiés pendant la revue : contrôles (noms, dossiers) et estimation refaits de la même façon ──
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
  const atRisk = $derived(rows.filter((r) => tracksAtRisk(r, choices)).length);
  const presetGaps = $derived(rows.filter((r) => r.preset?.mismatch).length);
  const counts = $derived(sourceCounts(rows, choices));
  const libEditable = $derived(rows.filter((r) => r.library?.selectable && r.libraryEditable));
  /** Fichiers inclus et rangés (un fichier retiré du lot ne compte pas). */
  const libKept = $derived(libEditable.filter((r) => libChecked.has(r.key)).length);
  const libOn = $derived(rows.filter((r) => r.library && r.library.state === "ready" && (!r.libraryEditable || libChecked.has(r.key))).length);
  const hasLibrary = $derived(listed.some((r) => r.library));
  /** Fichiers listés qui seront rangés en bibliothèque après l'encodage (pour eux, le dossier de sortie est une étape). */
  const libLater = $derived(listed.filter((r) => r.library && r.library.state === "ready" && (!r.libraryEditable || libChecked.has(r.key))).length);

  const estimates = $derived(new Map(encoder.files.map((f) => [f.path, fileEstimates.forFile(f)] as const)));
  function sizeCell(r: (typeof listed)[number]): string {
    const src = r.sizeMb > 0 ? formatSize(r.sizeMb) : "—";
    const e = estimates.get(r.key);
    return e?.kind === "encode" ? `${src} → ≈ ${formatSize(e.expectedMb)}` : src;
  }
  const presetLabel = (r: (typeof listed)[number]) => (r.preset ? `${r.preset.label}${r.preset.origin === "auto" ? " (auto)" : ""}` : "—");
  const tracksKey = (r: (typeof listed)[number]) => { const t = trackLines(r.tracks); return `${t.kept}|${t.dropped ?? ""}`; };
  // Colonnes communes à tout le lot : sorties du tableau et montrées une fois au-dessus (le tableau ne garde que ce qui
  // diffère). Un lot avec un fichier marqué (sans audio, préréglage hors règles, tri bloqué) garde la colonne.
  // Mise en page FIGÉE à l'ouverture (tout le lot, choix « Ranger » initiaux) : inclure / retirer un fichier, le ranger
  // ou non, changer le sort d'une source ne modifie que sa ligne, jamais les colonnes des autres.
  const commonDest = $derived(listed.some((r) => r.library?.state === "blocked") ? null : commonValue(listed, initialDest));
  const commonTracks = $derived(listed.some((r) => lacksAudio(r.tracks)) ? null : commonValue(listed, tracksKey));
  const commonPreset = $derived(listed.some((r) => r.preset?.mismatch) ? null : commonValue(listed, presetLabel));
  /** Destination commune mais tri modifiable fichier par fichier : la colonne ne garde que la case « Ranger ». */
  const destAsLib = $derived(commonDest !== null && hasLibrary && listed.some((r) => r.library?.selectable && r.libraryEditable));
  const gridCols = $derived(
    [
      "48px", "minmax(200px, 2fr)",
      commonDest === null ? "minmax(160px, 1.4fr)" : destAsLib ? "56px" : null,
      commonTracks === null ? "minmax(110px, 0.9fr)" : null,
      commonPreset === null ? "minmax(90px, 0.8fr)" : null,
      "minmax(150px, 0.8fr)", "140px", "56px",
    ].filter(Boolean).join(" "),
  );

  /** Destination prévue à l'ouverture de la revue (choix « Ranger » d'origine) : base de la mise en page figée. */
  function initialDest(r: (typeof listed)[number]): string {
    if (r.library && hasLibrary && r.library.state !== "blocked" && (!r.libraryEditable || !r.library.selectable || r.library.checked)) {
      return r.library.to;
    }
    return outDir ?? r.outputDir;
  }

  // ── Dossier de destination : celui où la sortie arrivera (bibliothèque si rangée, sinon dossier de sortie) ──
  function destOf(r: (typeof listed)[number]): string {
    if (r.library && hasLibrary && r.library.state !== "blocked" && (!r.libraryEditable || !r.library.selectable || libChecked.has(r.key))) {
      return r.library.to;
    }
    return outDir ?? r.outputDir;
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
    document.querySelector(`[data-rv-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "nearest" });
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
    if (rows.length === 0) return;
    // Comme les autres choix de « Ce lot seulement » : appliqué au lancement seulement (« Annuler le lot » ne change rien).
    if (endChoice !== undefined && endChoice !== endAction.action) {
      void endAction.set(endChoice).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
    }
    recap?.settle({
      libraryKept: new Set(libChecked), sources: new Map(choices), order: [...order], excluded: new Set(excluded),
      settings: { ...settings }, notify: { ...notify }, summary, outputDir: outDir,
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
    const found = document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"], [aria-modal="true"], [data-surface="palette"]');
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
    const def = shortcutsStore.shortcuts.find((x) => x.id === "start-encoding");
    if (def && bindingEquals(def.binding, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) })) {
      e.preventDefault();
      e.stopPropagation();
      confirm();
    }
  }
  $effect(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
</script>

{#snippet alert(id: string, severity: "error" | "warn" | "info", keys: readonly string[], title: string, detail: string, tip?: string)}
  <li class="rv-alert rv-alert--{severity}" title={tip}>
    {@render alertBody(severity, title, detail)}
    {#if keys.length > 0}
      <Button size="sm" variant="ghost" class="rv-show" title={alertTitle(keys.length)} onclick={() => showAlert(id, keys)}>Montrer</Button>
    {/if}
  </li>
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

  <div class="rv-scroll">
    <div class="rv-settings">
      <div class="rv-group" role="group" aria-labelledby="rv-g1">
        <span class="rv-group-title" id="rv-g1" title="Ces réglages sont enregistrés : les changer ici les change aussi pour les prochains lots.">Réglages</span>
        <label class="rv-set"><span>Vérification</span><Switch checked={verifyNow} onchange={setVerify} label="Vérification des sorties" /></label>
        <div class="rv-set"><span>Score qualité</span><Select size="md" class="rv-select" options={QUALITY} value={settings.quality ?? encoder.qualityMetric} onchange={setQuality} aria-label="Score qualité" /></div>
        <div class="rv-set"><span>Garde-fou taille</span><Select size="md" class="rv-select" options={GUARD} value={settings.sizeGuard ?? encoder.sizeGuardMode} onchange={setGuard} aria-label="Garde-fou taille" /></div>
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
            <Button size="sm" onclick={pickOutDir} title="Choisir un autre dossier de sortie pour tous les fichiers de ce lot (les fichiers rangés en bibliothèque gardent leur destination)">Changer…</Button>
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
          <span>Sources si OK</span>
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

    {#if lackAudio > 0 || atRisk > 0 || presetGaps > 0 || counts.inert > 0 || (recap.preflight && recap.preflight.items.length > 0)}
      <ul class="rv-alerts" aria-label="Points d'attention du lot">
        {#if lackAudio > 0}
          {@render alert("audio", "error", alertKeys.audio, `${lackAudio} ${plural(lackAudio, "fichier")} sans piste audio en sortie`, "vérifiez les langues cochées ou le panneau Pistes.")}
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

    {#if commonDest !== null || commonTracks !== null || commonPreset !== null}
      {@const t0 = rows[0] ? trackLines(rows[0].tracks) : null}
      <dl class="rv-common" aria-label="Commun à tout le lot">
        <span class="rv-common-title">Commun aux {rows.length} fichiers</span>
        {#if commonDest !== null}
          {@const known = dirExists.get(commonDest)}
          <div class="rv-common-item"><dt>Destination</dt>
            <dd class="rv-dest" role="presentation" ondblclick={() => void openDest(commonDest)}>
              {#if known === false}<span class="dir dir--new" title="Le dossier n'existe pas encore : il sera créé au lancement"><FolderPlus class="ico-sm" aria-hidden="true" />nouveau</span>{/if}
              <FolderLink class="rv-path" path={commonDest} title={`${commonDest} — double-clic pour ouvrir le dossier`}>{commonDest}</FolderLink>
            </dd></div>
        {/if}
        {#if commonTracks !== null && t0}
          <div class="rv-common-item" title={rows[0].tracks.dropped.length ? `Retirées : ${rows[0].tracks.dropped.join(", ")}` : undefined}>
            <dt>Pistes</dt><dd>{t0.kept}{#if t0.dropped}<span class="drop" class:meta--warn={atRisk > 0}> · {t0.dropped}</span>{/if}</dd></div>
        {/if}
        {#if commonPreset !== null}
          <div class="rv-common-item"><dt>Préréglage</dt><dd>{commonPreset}</dd></div>
        {/if}
      </dl>
    {/if}

    <div class="rv-table" role="table" aria-label="Fichiers du lot" style:--rv-cols={gridCols} oncontextmenu={onTableCtx}>
      <div class="rv-row rv-row--head" role="row">
        <span role="columnheader" class="c-q"><span class="sr-only">Inclure et ordre</span></span>
        <span role="columnheader" class="c-name">Fichier</span>
        {#if commonDest === null}<span role="columnheader" class="c-dest">Destination</span>
        {:else if destAsLib}<span role="columnheader" class="c-dest c-dest--lib" title="Ranger en bibliothèque">Ranger</span>{/if}
        {#if commonTracks === null}<span role="columnheader" class="c-tracks">Pistes</span>{/if}
        {#if commonPreset === null}<span role="columnheader" class="c-preset">Préréglage</span>{/if}
        <span role="columnheader" class="c-size">Taille estimée</span>
        <span role="columnheader" class="c-src">Source si OK</span>
        <span role="columnheader" class="c-mv"><span class="sr-only">Ordre</span></span>
      </div>
      {#each listed as r, i (r.key)}
        {@const action = chosenAction(r, choices)}
        {@const out = excluded.has(r.key)}
        {@const tl = trackLines(r.tracks)}
        <div class="rv-row" class:rv-row--out={out} class:rv-row--focus={inspector.focusedPath === r.key} data-rv-key={r.key} role="row">
          <span class="c-q" role="cell">
            <input type="checkbox" checked={!out} onchange={() => toggleIncluded(r.key)} aria-label={`Inclure ${r.outputName} dans ce lot`} title="Inclure dans ce lot" />
            <span class="q-n" aria-hidden="true">{i + 1}</span>
          </span>
          <span class="c-name" role="cell">
            <span class="name" title={r.sourceName}>{r.outputName}</span>
            <span class="meta">{r.detail}</span>
            {#if !out && commonDest !== null && destOf(r) !== commonDest}
              <span class="meta" title={destOf(r)}>Destination : {tailPath(destOf(r))}</span>
            {/if}
            {#if out}<span class="meta">Exclu de ce lot</span>
            {:else if lacksAudio(r.tracks)}<span class="meta meta--warn">Aucune piste audio en sortie</span>
            {:else if tracksAtRisk(r, choices)}<span class="meta meta--warn" title={r.tracks.dropped.join(", ")}>Pistes retirées : {r.tracks.dropped.join(", ")} · source {action === "trash" ? "à la corbeille" : "déplacée"}</span>{/if}
            {#if !out && forcesVerification(r, choices)}<span class="meta">Vérification activée pour ce fichier</span>
            {:else if !out && isInert(r, choices)}<span class="meta meta--warn">Vérification désactivée : source non traitée</span>{/if}
          </span>
          {#if destAsLib}
            <span class="c-dest c-dest--lib" role="cell">
              {#if r.library?.selectable && r.libraryEditable}
                <input type="checkbox" checked={libChecked.has(r.key)} onchange={() => toggleLib(r.key)} aria-label={`Ranger ${r.outputName} en bibliothèque`} title="Ranger en bibliothèque" />
              {/if}
            </span>
          {:else if commonDest === null}
          <span class="c-dest" role="cell">
            {#if r.library && hasLibrary && r.library.state === "blocked"}
              <span class="meta meta--warn" title={r.library.note}>Non trié — {r.library.note}</span>
            {:else}
              {@const dest = destOf(r)}
              {@const known = dirExists.get(dest)}
              <span class="lib">
                {#if r.library && hasLibrary && r.libraryEditable && r.library.selectable}
                  <input type="checkbox" checked={libChecked.has(r.key)} onchange={() => toggleLib(r.key)} aria-label={`Ranger ${r.outputName} en bibliothèque`} title="Ranger en bibliothèque" />
                {/if}
                {#if known === true}
                  <span class="dir dir--ok" role="img" aria-label="Dossier existant" title="Le dossier existe déjà"><FolderCheck class="ico" /></span>
                {:else if known === false}
                  <span class="dir dir--new" title="Le dossier n'existe pas encore : il sera créé au lancement"><FolderPlus class="ico" aria-hidden="true" /><span>nouveau</span></span>
                {/if}
                <span class="rv-dest" role="presentation" ondblclick={() => void openDest(dest)}>
                  <FolderLink class="rv-path" path={dest} title={known === false ? `${dest}
Sera créé au lancement — double-clic pour le créer maintenant et l'ouvrir` : `${dest}
Double-clic pour ouvrir le dossier`}>{dest ? tailPath(dest) : "dossier de sortie"}</FolderLink>
                </span>
              </span>
            {/if}
          </span>
          {/if}
          {#if commonTracks === null}
          <span class="c-tracks meta" role="cell" class:meta--err={lacksAudio(r.tracks)}
            title={r.tracks.dropped.length ? `Retirées : ${r.tracks.dropped.join(", ")}` : "Toutes les pistes sont conservées"}>
            <span class="line">{tl.kept}</span>
            {#if tl.dropped}<span class="line drop" class:meta--warn={tracksAtRisk(r, choices)}>{tl.dropped}</span>{/if}
          </span>
          {/if}
          {#if commonPreset === null}
          <span class="c-preset meta" role="cell" class:meta--warn={r.preset?.mismatch}
            title={r.preset?.mismatch ? `Les règles automatiques donneraient « ${r.preset.expectedLabel ?? "aucun préréglage"} »` : undefined}>
            {presetLabel(r)}
          </span>
          {/if}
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
    <MenuItem reserve="check" disabled={!!settingsReason} note={settingsReason} onclick={() => act(openSettings)}>Paramètres d'encodage…</MenuItem>
    <MenuItem reserve="check" onclick={() => act(toggleIncluded)}>{isOut ? "Réinclure dans ce lot" : "Retirer de ce lot"}</MenuItem>
    <MenuItem reserve="check" disabled={ctxIndex <= 0} onclick={() => act((k) => move(k, -1))}>Monter</MenuItem>
    <MenuItem reserve="check" disabled={ctxIndex < 0 || ctxIndex >= listed.length - 1} onclick={() => act((k) => move(k, 1))}>Descendre</MenuItem>
    <MenuSeparator />
    <MenuItem reserve="check" disabled={!dest} onclick={() => act(() => void openDest(dest))}>{dirExists.get(dest) === false ? "Créer et ouvrir la destination" : "Ouvrir la destination"}</MenuItem>
    {#if row.library && hasLibrary && row.libraryEditable && row.library.selectable}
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

  .rv-scroll { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }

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
  .rv-alert :global(.btn.rv-show) { flex: none; margin-left: auto; font-weight: 400; font-size: var(--fs-xs); color: var(--color-text); }

  /* Le lot : grille de colonnes, en-tête comme celui du tableau, filets entre les lignes. */
  .rv-table { display: flex; flex-direction: column; min-width: 760px; margin: 0 var(--sp-7) var(--sp-6); }
  .rv-row {
    display: grid; grid-template-columns: var(--rv-cols);
    align-items: center; gap: var(--sp-5); min-height: 44px; padding: var(--sp-2) var(--sp-4); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs);
  }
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
  .c-mv :global(.btn.mv) { width: var(--ctl-h-sm); padding: 0; background-color: transparent; }
  .c-size { color: var(--color-text); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .c-name { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  /* Nom de sortie en titre (texte courant, plus de monospace gras) ; épisode et détail dessous. */
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); font-weight: 400; color: var(--color-text); }
  .meta { color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta--warn { color: var(--color-warning); }
  .meta--err { color: var(--color-danger); }
  .c-dest { min-width: 0; }
  /* Pistes : audio sur la 1re ligne, sous-titres (et retraits) sur la 2e. */
  .c-tracks { display: flex; flex-direction: column; gap: 1px; white-space: normal; }
  .c-tracks .line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lib { display: flex; align-items: flex-start; gap: var(--sp-3); min-width: 0; }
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
  .c-dest--lib { display: flex; justify-content: center; }
  /* Pistes retirées : neutres (c'est un choix) ; avertissement seulement si la source partira. */
  .drop { color: var(--color-subtext); }
  .drop.meta--warn { color: var(--color-warning); }

  /* Commun à tout le lot : une rangée de paires, sous les points d'attention, avant le tableau. */
  .rv-common {
    display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-2) var(--sp-7); margin: 0;
    padding: var(--sp-6) var(--sp-7) var(--sp-4); font-size: var(--fs-xs);
  }
  .rv-common-title { font-weight: 600; color: var(--color-text); margin-right: var(--sp-5); }
  .rv-common-item { display: flex; align-items: baseline; gap: var(--sp-3); min-width: 0; max-width: 100%; }
  .rv-common dt { flex: none; color: var(--color-subtext); }
  .rv-common dd { display: flex; align-items: baseline; gap: var(--sp-2); min-width: 0; margin: 0; color: var(--color-text); }
  .rv-common :global(.rv-path) { color: var(--color-text); }
  .rv-unknown { font-weight: 400; color: var(--color-subtext); }
  .c-src { justify-self: stretch; min-width: 0; }
  /* Sort de la source : liste compacte ; « Déplacer » en accent, « Corbeille » en avertissement, « Conserver » neutre. */
  .c-src :global(.select.rv-src) { width: 100%; }
  .rv :global(.select.rv-src--move .select-value) { color: var(--color-accent); }
  .rv :global(.select.rv-src--trash .select-value) { color: var(--color-warning); }
  .rv-dest { display: block; min-width: 0; }
  .rv-foot { margin: 0; padding: 0 var(--sp-7) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
