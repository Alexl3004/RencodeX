<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { confirmCancelEncoding } from "#lib/actions/cancelEncoding";
  import ShortcutKbd from "#components/ShortcutKbd.svelte";
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { presetMenuValue } from "#lib/stores/encoding/filePreset";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import type { AppFile, MediaKind } from "#lib/stores/types";
  import { resolveDetection } from "#lib/stores/files/resolveDetection";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { openSubtitlesSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { subtitleSearch } from "#lib/subtitles/searchStore.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    detectLabel, detectionSummaryLine, refreshLabel, refreshableFiles,
  } from "#lib/inspector/detectionView";
  import { detectNow, refreshMetadata } from "#lib/inspector/detectionActions";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { MEDIA_KIND_LABELS } from "#lib/stores/encoding/defaultAudio";
  import { summarizeFfmpegError } from "#lib/stores/encoding/errorExplain";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { renameOnly } from "#lib/stores/app/renameOnly.svelte";
  import { revealPath } from "#lib/revealPath";
  import {
    fileStateActions, batchOf, outsideSelectionEncode, STATE_ACTION_SHORTCUT, type StateAction, type StateActionId,
  } from "#lib/fileTable/contextActions";
  import { runStateAction as runBatchable, isRunnable } from "#lib/fileTable/stateRunner";
  import {
    Pencil, RotateCcw, Trash2, CircleX, Copy, ArrowUpToLine,
    ArrowDownToLine, ShieldCheck, Play, Pause, SkipForward, OctagonX, FolderOpen, FilePlus2,
    FileDown, RefreshCw, Captions, Clapperboard, Volume2, Scissors, ListVideo, Undo2, ListChecks, SlidersHorizontal, Settings2,
    Eye, Maximize2, SquareTerminal, PencilLine,
  } from "@lucide/svelte";
  import { quickLook } from "#lib/stores/app/quickLook.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { formatSize } from "#lib/utils";
  import { syncEntries } from "#lib/inspector/syncEntries";
  import { openStudio, studioUnavailableReason } from "#lib/sync/openStudio";
  import type { StudioTab } from "#lib/sync/studioModel";
  import { langName } from "#lib/stores/naming";

  import "./fileContext/fileContextMenu.css";
  import { extractSE } from "./fileContext/contextHelpers";
  import { createBatchTargets } from "./fileContext/batchTargets.svelte";

  // ── Props ─────────────────────────────────────────────────────────────────

  type Props = {
    /** Fichier cible + coordonnées du clic — null = fermé */
    menu: { x: number; y: number; file: AppFile } | null;
    /** Appelé pour fermer le menu */
    onclose: () => void;
    /** Appelé pour ouvrir la FileModal */
    /** Appelé pour ouvrir la FileRenameModal */
    onrename: (file: AppFile, x: number, y: number) => void;
    /** Appelé pour ouvrir la FileFfmpegModal (aperçu de la commande FFmpeg) */
    onffmpeg: (file: AppFile, x: number, y: number) => void;
    /** Appelé pour ouvrir la FileErrorModal (stderr FFmpeg complet d'un échec) */
    onerror: (file: AppFile, x: number, y: number) => void;
    /** Appel pour ouvrir le rapport de vérification détaillé (fichier encodé avec rapport). */
    onverify: (file: AppFile) => void;
    /** « Appliquer ces corrections aux fichiers de même structure » : ouvre l'aperçu (SimilarApplyModal). */
    onsimilar: (file: AppFile, x: number, y: number) => void;
    /** « Mettre en premier » / « en dernier » : déplace le fichier dans la file. */
    onmovefirst: (file: AppFile) => void;
    onmovelast: (file: AppFile) => void;
    /** Indique si le déplacement est possible (non, si déjà à cette place, fichier non déplaçable ou tri actif). */
    canMoveFirst: (file: AppFile) => boolean;
    canMoveLast: (file: AppFile) => boolean;
    /** Préréglage : liste proposée, id commun des fichiers (`""` = par défaut, `null` = mixte), libellé du global. */
    presets: readonly { id: string; label: string }[];
    currentPreset: (files: readonly AppFile[]) => string | null;
    globalLabel: string;
    /** Applique un préréglage (les fichiers non modifiables sont ignorés par FileTable). */
    onpreset: (files: readonly AppFile[], id: string | null) => void;
    /** Retire plusieurs fichiers (sélection), annulable avec Ctrl+Z. */
    ondelete: (paths: string[]) => void;
  };

  let {
    menu, onclose, onrename, onffmpeg, onerror, onverify, onsimilar,
    onmovefirst, onmovelast, canMoveFirst, canMoveLast, presets, currentPreset, globalLabel, onpreset, ondelete,
  }: Props = $props();

  // ── Sélection multiple : le fichier cliqué fait partie d'une sélection de 2 fichiers ou plus (prêts ou non) ──
  // Le menu porte alors sur la sélection : en-tête « N fichiers sélectionnés », actions de lot, et les actions
  // qui n'ont de sens que pour un fichier (renommer, ajouter un sous-titre, synchroniser, déplacer) sont masquées.
  const selection = $derived.by<AppFile[]>(() => {
    if (!menu) return [];
    const paths = new Set([...encoder.selectedForEncoding, ...encoder.selectedForState]);
    return paths.size > 1 && paths.has(menu.file.path) ? encoder.files.filter((f) => paths.has(f.path)) : [];
  });
  const multi = $derived(selection.length > 1);
  /** Fichiers visés par Préréglage, Copier et Supprimer. */
  const scope = $derived(multi ? selection : menu ? [menu.file] : []);
  const scopeSizeMb = $derived(scope.reduce((n, f) => n + (f.size_mb || 0), 0));
  const presetEditable = $derived(scope.filter((f) => encoder.canSetFilePreset(f)).length);
  const presetCurrent = $derived(menu ? currentPreset(scope) : null);
  const settingsReason = $derived(menu ? fileSettingsUi.blockedReason(scope) : undefined);
  const presetReason = $derived(
    encoder.encoding ? "Indisponible pendant un encodage" : presetEditable === 0 ? "Non modifiable : en file, en cours ou terminé" : undefined,
  );
  /** Renommage seul : fichiers analysés, hors file (pas en attente, en cours ni terminés). */
  const renameTargets = $derived(scope.filter((f) => f.status === "ready"));
  function openRenameOnly() {
    const paths = renameTargets.map((f) => f.path);
    onclose();
    renameOnly.open(paths);
  }

  async function copyPaths() {
    const text = scope.map((f) => f.path).join("\n");
    onclose();
    try {
      await navigator.clipboard.writeText(text);
      notice.show(scope.length > 1 ? `${scope.length} chemins copiés` : "Chemin copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }

  // ── Actions propres à l'état du fichier ───────────────────────────────────
  // La liste vient de `fileStateActions` (pure, testée) ; ici : icônes et exécution.

  // Sélection multiple (fichiers prêts + non prêts cochés) dont le fichier cliqué fait partie :
  // « Encoder / Réessayer / Ouvrir la destination » portent alors sur tout le lot, avec le compteur.
  let stateBatch = $derived(
    menu ? batchOf(menu.file, encoder.files, encoder.selectedForEncoding, encoder.selectedForState) : [],
  );

  // Fichier cliqué hors de la sélection : « Encoder la sélection (N) » reste proposé en tête.
  let selectionEncode = $derived(
    menu ? outsideSelectionEncode(menu.file, encoder.files, { encoding: encoder.encoding }, encoder.selectedForEncoding, encoder.selectedForState) : null,
  );

  let stateActions = $derived(
    menu
      ? fileStateActions(menu.file, {
          encoding: encoder.encoding,
          paused: encoder.paused,
          canMoveFirst: canMoveFirst(menu.file),
          batch: stateBatch,
        }).filter((a) => a.id !== "move-first") // doublon de « Mettre en premier » (bloc 3)
      : [],
  );

  const STATE_ICONS: Record<StateActionId, typeof Play> = {
    encode: Play,
    retry: RotateCcw,
    "retry-analysis": RotateCcw,
    "move-first": ArrowUpToLine,
    pause: Pause,
    resume: Play,
    "skip-current": SkipForward,
    "cancel-all": OctagonX,
    "open-output": FolderOpen,
    "copy-output-path": Copy,
    report: ShieldCheck,
    reencode: RotateCcw,
    "reencode-same": RotateCcw,
    "error-view": CircleX,
    "error-copy": Copy,
  };

  async function copyOutputPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      appLog(`Chemin copié : ${path}`, "info");
      notice.show("Chemin copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }

  function runStateAction(action: StateAction) {
    if (!menu) return;
    const file = menu.file;
    const { x, y } = menu;
    const id = action.id;
    onclose();
    // Encoder / Réessayer / Ouvrir la destination : même exécution que les raccourcis clavier,
    // sur le lot (`action.paths`) ou sur le fichier seul.
    if (isRunnable(id)) { runBatchable(id, action.paths ?? [file.path]); return; }
    switch (id) {
      case "move-first":   onmovefirst(file); break;
      case "pause":        void encoder.pauseEncoding(); break;
      case "resume":       void encoder.resumeEncoding(); break;
      case "skip-current": void encoder.skipEncoding(); break;
      case "cancel-all":   void confirmCancelEncoding(); break;
      case "report":
      case "reencode":     onverify(file); break;
      case "reencode-same": void encoder.reencodeFile(file.path, {}); break;
      case "error-view":   onerror(file, x, y + 8); break;
      case "error-copy":   void copyError(file); break;
      case "copy-output-path": if (file.result?.path) void copyOutputPath(file.result.path); break;
    }
  }

  async function copyError(file: AppFile) {
    const raw = (file.error_msg ?? "").replace(/\r\n?/g, "\n").trim();
    const text = raw || summarizeFfmpegError(raw);
    if (!text) {
      appLog("Aucun message d'erreur à copier", "warn");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      appLog(`Message d'erreur copié : ${file.filename}`, "info");
      notice.show("Message d'erreur copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }

  // ── Dérivées ──────────────────────────────────────────────────────────────

  let fileSE = $derived(menu ? extractSE(menu.file.path) : "");

  // Type de média détecté (même détection que le nommage et l'audio par défaut) : tout passe par `resolveDetection`.
  // Masqué tant que le fichier n'est pas analysé : sans pistes, tout passerait pour un film.
  let mediaInfo = $derived.by(() => {
    if (!menu) return null;
    const f = menu.file;
    if (f.status === "pending" || f.status === "analysing") return null;
    const d = resolveDetection(f);
    const kind: MediaKind = d.kind;
    const forced = !!f.content_kind_override;
    const animForced = typeof f.animation_override === "boolean";
    const profile = detectProfileKey(f);
    const auto = resolveDetection({ ...f, content_kind_override: null, animation_override: null });
    const tip = [
      forced
        ? `${MEDIA_KIND_LABELS[kind]} — type corrigé manuellement (détection automatique : ${MEDIA_KIND_LABELS[auto.kind]})`
        : MEDIA_KIND_LABELS[kind],
      ...d.reasons,
      ...(animForced ? [`Animation : ${f.animation_override ? "forcée" : "écartée"} manuellement`] : []),
      `Profil de préréglage : ${PROFILE_LABELS[profile]}`,
    ].join("\n");
    return {
      kind,
      label: PROFILE_LABELS[profile],
      tip,
      forced: forced || animForced,
      // « Détecté : Animé · base TMDB » / « … · heuristique » / « override manuel » / « Détection : indisponible ».
      summary: detectionSummaryLine(f, detectionSettings.active),
    };
  });
  let hasOverride = $derived(
    menu
      ? encoder.fileSelAudio.has(menu.file.path) || encoder.fileSelSubs.has(menu.file.path)
      : false
  );

  let undOverrideSaved = $derived(
    menu
      ? Object.keys(encoder.audioOverrides[menu.file.path] ?? {}).length > 0 ||
        Object.keys(encoder.subOverrides[menu.file.path] ?? {}).length > 0
      : false
  );

  // Réglages propres à ce fichier (écartés des réglages globaux) : un seul badge « modifié »
  // dans l'en-tête, le détail est dans son infobulle.
  let modifiedReasons = $derived.by<string[]>(() => {
    if (!menu) return [];
    const reasons: string[] = [];
    if (hasOverride) reasons.push("Pistes audio / sous-titres choisies pour ce fichier");
    if (undOverrideSaved) reasons.push("Langue assignée à des pistes indéterminées");
    if (encoder.trackEdits[menu.file.path]) reasons.push("Ordre, titres ou drapeaux des pistes corrigés");
    if (mediaInfo?.forced) reasons.push("Type de contenu corrigé manuellement");
    return reasons;
  });

  // ── Fichiers visés (sélection multiple) ──

  const batch = createBatchTargets(() => menu);

  // ── Recherche de sous-titres (OpenSubtitles) ──
  const subSearchReason = $derived(openSubtitlesSettings.active ? null : "Activez OpenSubtitles dans les paramètres");
  const subSearchTargets = $derived(batch.targets.filter((f) => f.status !== "pending" && f.status !== "analysing"));
  const subSearchLabel = $derived(
    subSearchTargets.length > 1 ? `Rechercher des sous-titres (${subSearchTargets.length})…` : "Rechercher des sous-titres…",
  );

  /** Ouvre l'onglet Sous-titres puis lance une recherche par fichier (en séquence). Un seul fichier : il devient la cible de l'inspecteur. */
  function searchSubs() {
    const targets = subSearchTargets;
    if (targets.length === 0 || !openSubtitlesSettings.active) return;
    if (targets.length === 1) inspector.focusSingle(targets[0].path);
    inspector.setActiveTab("soustitres");
    void subtitleSearch.startSearches(targets);
    onclose();
  }
  let isBatchMode = $derived(batch.isBatchMode);

  // « Rendre aux règles » : fichiers (sélection comprise) dont le préréglage a été choisi à la main, encore modifiables.
  // Hors mode règles, l'action ramène simplement au préréglage global.
  const releasable = $derived(batch.targets.filter((f) => !!f.preset_id && !f.preset_auto && encoder.canSetFilePreset(f)));
  const releaseLabel = $derived(encoder.assignMode === "rules" ? "Rendre aux règles" : "Revenir au préréglage global");
  function releasePresets() {
    const n = encoder.releaseFilePresets(releasable.map((f) => f.path));
    rowFlash.mark(releasable.map((f) => f.path));
    encoder.log(`${releaseLabel} : ${n} fichier${n > 1 ? "s" : ""}`, "success");
    onclose();
  }

  // « Actualiser les métadonnées » : fichiers visés (sélection multiple si le fichier cliqué en fait partie)
  // dont le type peut encore être recalculé (hors file / encodage / terminés) et qui ne sont pas déjà en cours.
  let refreshTargets = $derived.by<AppFile[]>(() =>
    refreshableFiles(batch.targets, encoder.canSetContentKind).filter((f) => !encoder.isKindRefreshing(f.path)),
  );
  // Détection automatique coupée : l'entrée devient « Détecter ce fichier » (détection forcée, ces fichiers seulement,
  // comme le bouton de l'onglet Détection) au lieu d'être grisée.
  let forcedDetect = $derived(!detectionSettings.active);
  let refreshDisabledReason = $derived.by<string | undefined>(() => {
    if (encoder.encoding) return "Indisponible pendant un encodage";
    if (refreshTargets.length === 0) return "Aucun fichier actualisable (en file, terminé, ou déjà en cours)";
    return undefined;
  });

  // ── Ouvrir le Studio (sous-menu) : caler l'audio, caler les sous-titres, ajouter un sous-titre — en place ──
  let sub = $state<string | null>(null);
  // Nouveau menu (autre fichier, autre clic) : sous-menu refermé.
  $effect(() => { void menu; sub = null; });
  const syncList = $derived(menu ? syncEntries(menu.file, encoder.trackEdits[menu.file.path], langName) : []);
  const studioReason = $derived.by<string | null>(() => {
    if (!menu) return null;
    if (isBatchMode) return "Un seul fichier à la fois";
    return studioUnavailableReason(menu.file, encoder.encoding);
  });
  function openStudioOn(tab: StudioTab) {
    const f = menu?.file;
    onclose();
    if (f) openStudio(f, tab);
  }
  let deleteReason = $derived.by<string | undefined>(() => {
    if (encoder.encoding) return "Indisponible pendant un encodage";
    if (encoder.extractingSubs) return "Indisponible pendant une extraction";
    return undefined;
  });

  function runRefresh() {
    const paths = refreshTargets.map((f) => f.path);
    onclose();
    if (paths.length > 0) void (forcedDetect ? detectNow(paths) : refreshMetadata(paths));
  }


  /**
   * Fichiers visés par l'extraction : la sélection multiple (mode extraction, sinon
   * sélection d'encodage) si le fichier cliqué en fait partie, sinon lui seul.
   * Seuls les fichiers avec des sous-titres intégrés sont retenus.
   */
  let extractTargets = $derived.by<AppFile[]>(() => {
    if (!menu) return [];
    const path = menu.file.path;
    const ext = encoder.selectedForExtraction;
    const enc = encoder.selectedForEncoding;
    let paths: Set<string> | null = null;
    if (ext.size > 1 && ext.has(path)) paths = ext;
    else if (enc.size > 1 && enc.has(path)) paths = enc;
    const list = paths ? encoder.files.filter((f) => paths!.has(f.path)) : [menu.file];
    return list.filter((f) => f.sub_langs.length > 0);
  });

  function extractSubs() {
    const paths = extractTargets.map((f) => f.path);
    if (paths.length === 0) return;
    onclose();
    // Ouvre le drawer d'extraction pour ces fichiers (plan + options) ;
    // si une extraction tourne déjà, le drawer s'ouvre simplement sur sa progression.
    void extraction.openFor(paths);
  }

  // ── Chemin du fichier source ──

  function revealSource(path: string) {
    onclose();
    void revealPath(path);
  }
</script>

<!-- Entrées partagées entre les sous-menus et la sélection multiple (à plat). -->
  {#snippet renameSourceItem()}
    <MenuItem disabled={encoder.encoding || renameTargets.length === 0}
      note={encoder.encoding ? "Indisponible pendant un encodage" : renameTargets.length === 0 ? "Fichier pas prêt" : undefined}
      title="Donne à la source son nom de sortie, sur place : aucune copie, aucun encodage (aperçu avant de renommer)"
      onclick={openRenameOnly}>
      <PencilLine class="ico-sm shrink-0" />
      {renameTargets.length > 1 ? `Renommer les sources sans encoder (${renameTargets.length})…` : "Renommer la source sans encoder…"}
    </MenuItem>
  {/snippet}
  {#snippet extractItem()}
    <MenuItem disabled={menu!.file.sub_langs.length === 0 || encoder.encoding}
      note={menu!.file.sub_langs.length === 0 ? "Aucun sous-titre interne" : encoder.encoding ? "Indisponible pendant un encodage" : undefined}
      onclick={extractSubs}>
      {#if encoder.extractingSubs}
        <Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} />
      {:else}
        <FileDown class="ico-sm shrink-0" />
      {/if}
      {encoder.extractingSubs
        ? "Extraction en cours…"
        : extractTargets.length > 1
          ? `Extraire les sous-titres (${extractTargets.length})…`
          : `Extraire les sous-titres (${encoder.subExtractFormat.toUpperCase()})…`}
      <ShortcutKbd id="extract-subs" />
    </MenuItem>
  {/snippet}

{#if menu}
  <Menu
    x={menu.x}
    y={menu.y}
    {onclose}
    class={multi ? "ctx-menu ctx-menu--wide" : "ctx-menu"}
    bind:sub
    flyLabel={sub === "preset" ? "Préréglage" : sub === "rename" ? "Renommer" : sub === "subs" ? "Sous-titres" : "Ouvrir le Studio"}
  >
    <!-- En-tête : nom du fichier (+ « modifié »), puis une sous-ligne « S/E · type · source de détection ».
         Sélection multiple : « N fichiers sélectionnés », puis le poids total. -->
    {#if multi}
      <div class="ctx-filename"><span class="truncate">{selection.length} fichiers sélectionnés</span></div>
      <div class="ctx-detect-info">{formatSize(scopeSizeMb)}</div>
    {:else}
    <div class="ctx-filename">
      <span class="truncate" title={menu.file.filename}>{menu.file.filename}</span>
      {#if modifiedReasons.length > 0}
        <span class="ctx-badge" title={modifiedReasons.join("\n")}>modifié</span>
      {/if}
    </div>
    {/if}
    {#if mediaInfo && !multi}
      <div class="ctx-detect-info" title={mediaInfo.tip}>
        {[fileSE, mediaInfo.label, mediaInfo.summary].filter(Boolean).join(" · ")}
      </div>
    {/if}

    <MenuSeparator />

    <!-- Maquette L1-12 : aperçu rapide et fiche détaillée en tête (un fichier ; le double-clic ouvre aussi l'aperçu). -->
    {#if !multi}
      <MenuItem onclick={() => { const p = menu!.file.path; onclose(); quickLook.show(p); }}>
        <Eye class="ico-sm shrink-0" />
        Aperçu rapide
        <span class="ctx-hint">Double-clic</span>
      </MenuItem>
      <MenuItem onclick={() => { const p = menu!.file.path; onclose(); ficheView.open(p, "resume"); }}>
        <Maximize2 class="ico-sm shrink-0" />
        Fiche détaillée
      </MenuItem>
      <MenuSeparator />
    {/if}

    <!-- Bloc 1 : actions propres à l'état du fichier (terminé, annulé, en cours, en échec…).
         Omis, séparateur compris, si aucune n'est disponible. -->
    {#if stateActions.length > 0 || selectionEncode}
      {#if selectionEncode}
        {@const sel = selectionEncode}
        <MenuItem disabled={!!sel.disabled} note={sel.disabled} title={sel.disabled ?? sel.hint} onclick={() => runStateAction(sel)}>
          <ListChecks class="ico-sm shrink-0" />
          {sel.label}
        </MenuItem>
      {/if}
      {#each stateActions as a (a.id)}
        {@const Icon = STATE_ICONS[a.id]}
        <MenuItem danger={a.danger} disabled={!!a.disabled} note={a.disabled} title={a.disabled ?? a.hint} onclick={() => runStateAction(a)}>
          <Icon class="ico-sm shrink-0" />
          {a.label}
          {#if STATE_ACTION_SHORTCUT[a.id]}
            <ShortcutKbd id={STATE_ACTION_SHORTCUT[a.id]!} />
          {/if}
        </MenuItem>
      {/each}
    {/if}


    <MenuItem sub="preset" expanded={sub === "preset"} disabled={!!presetReason} note={presetReason}
      value={presetMenuValue(presetCurrent, presets)}
      onclick={() => (sub = "preset")}>
      <SlidersHorizontal class="ico-sm shrink-0" />
      {multi && presetEditable < scope.length ? `Préréglage (${presetEditable})` : "Préréglage"}
    </MenuItem>
    <MenuItem disabled={!!settingsReason} note={settingsReason} title="Régler l'encodage de ce fichier sans créer de préréglage"
      onclick={() => { const f = scope; onclose(); fileSettingsUi.open(f); }}>
      <Settings2 class="ico-sm shrink-0" /> Paramètres d'encodage…
    </MenuItem>

    {#if releasable.length > 0 && !encoder.encoding}
      <MenuItem
        title="Le préréglage de ce fichier a été choisi à la main : il repasse sous l'attribution automatique."
        onclick={releasePresets}
      >
        <Undo2 class="ico-sm shrink-0" />
        {releaseLabel}{releasable.length > 1 ? ` (${releasable.length})` : ""}
      </MenuItem>
    {/if}

    <!-- Un fichier : « Renommer ▸ » (sortie, source) et « Sous-titres ▸ » (extraire, rechercher) regroupent les actions
         voisines, sur le modèle de « Ouvrir le Studio ▸ ». Sélection multiple : les seules actions possibles restent à plat. -->
    {#if !multi}
      <MenuItem sub="rename" expanded={sub === "rename"} onclick={() => (sub = "rename")}>
        <Pencil class="ico-sm shrink-0" />
        Renommer
      </MenuItem>
      <MenuItem sub="subs" expanded={sub === "subs"} onclick={() => (sub = "subs")}>
        <Captions class="ico-sm shrink-0" />
        Sous-titres
      </MenuItem>
    {:else}
      {@render renameSourceItem()}
      {#if menu.file.sub_langs.length > 0 && !encoder.encoding}{@render extractItem()}{/if}
    {/if}

    {#if !multi}

    <MenuItem
      sub="studio"
      expanded={sub === "studio"}
      disabled={!!studioReason}
      note={studioReason ?? undefined}
      title={studioReason ?? "Caler l'audio et les sous-titres, ajouter un sous-titre : tout au même endroit"}
      onclick={() => (sub = "studio")}
    >
      <Clapperboard class="ico-sm shrink-0" />
      Ouvrir le Studio
      {#if menu.file.external_subs?.length > 0}
        <span class="ctx-ext-sub-count" title="Sous-titres externes ajoutés">{menu.file.external_subs.length}</span>
      {/if}
    </MenuItem>
    {/if}

    {#if mediaInfo}
      <MenuItem disabled={!!refreshDisabledReason} note={refreshDisabledReason}
        title={refreshDisabledReason ?? (forcedDetect ? "Interroger TMDB pour ce fichier seulement, même si la détection automatique est désactivée" : "Relancer la recherche sur TMDB (ignore le cache)")}
        onclick={runRefresh}>
        <RefreshCw class="ico-sm shrink-0" />
        {forcedDetect ? detectLabel(refreshTargets.length) : refreshLabel(refreshTargets.length)}
      </MenuItem>
    {/if}

    <MenuSeparator />

    <!-- Bloc 3 : ordre de la file (omis si le fichier ne peut pas bouger) -->
    {#if !multi && (canMoveFirst(menu.file) || canMoveLast(menu.file))}
      {#if canMoveFirst(menu.file)}
        <MenuItem title="Mettre ce fichier en premier dans la file" onclick={() => { onmovefirst(menu!.file); onclose(); }}>
          <ArrowUpToLine class="ico-sm shrink-0" />
          Mettre en premier
        </MenuItem>
      {/if}
      {#if canMoveLast(menu.file)}
        <MenuItem title="Mettre ce fichier en dernier dans la file" onclick={() => { onmovelast(menu!.file); onclose(); }}>
          <ArrowDownToLine class="ico-sm shrink-0" />
          Mettre en dernier
        </MenuItem>
      {/if}

      <MenuSeparator />
    {/if}

    <!-- Bloc 4 (maquette L1-12) : dossier source, chemin, infos et commande FFmpeg. -->
    <MenuItem onclick={() => revealSource(menu!.file.path)}>
      <FolderOpen class="ico-sm shrink-0" />
      Ouvrir le dossier source
    </MenuItem>
    <MenuItem onclick={() => void copyPaths()}>
      <Copy class="ico-sm shrink-0" />
      {multi ? `Copier les chemins des sources (${scope.length})` : "Copier le chemin de la source"}
    </MenuItem>
    {#if !multi}
      <MenuItem disabled={menu.file.status === "pending" || menu.file.status === "analysing"}
        onclick={() => { onffmpeg(menu!.file, menu!.x, menu!.y + 8); onclose(); }}>
        <SquareTerminal class="ico-sm shrink-0" />
        Commande FFmpeg…
      </MenuItem>
    {/if}

    <MenuSeparator />

    <!-- Bloc 5 : supprimer -->
    <MenuItem danger disabled={!!deleteReason} note={deleteReason}
      onclick={() => { if (multi) ondelete(selection.map((f) => f.path)); else encoder.removeFile(menu!.file.path); onclose(); }}>
      <Trash2 class="ico-sm shrink-0" />
      {multi ? `Retirer de la file (${selection.length})` : "Retirer de la file"}
      <ShortcutKbd id="delete-selected" />
    </MenuItem>

    {#snippet fly()}
      {#if sub === "rename"}
        <MenuItem onclick={() => { onrename(menu!.file, menu!.x, menu!.y + 8); onclose(); }}>
          <Pencil class="ico-sm shrink-0" />
          Renommer la sortie…
          <ShortcutKbd id="file-rename" />
        </MenuItem>
        {@render renameSourceItem()}
      {:else if sub === "subs"}
        {@render extractItem()}
        <MenuItem
          disabled={!!subSearchReason || subSearchTargets.length === 0}
          note={subSearchReason ?? undefined}
          title={subSearchReason ?? "Chercher des sous-titres sur OpenSubtitles"}
          onclick={searchSubs}
        >
          <Captions class="ico-sm shrink-0" />
          {subSearchLabel}
        </MenuItem>
      {:else if sub === "preset"}
        <MenuItem checked={presetCurrent === ""} onclick={() => { const f = scope; onclose(); onpreset(f, null); }}>Par défaut ({globalLabel})</MenuItem>
        <MenuSeparator />
        {#each presets as p (p.id)}
          <MenuItem checked={presetCurrent === p.id} onclick={() => { const f = scope; onclose(); onpreset(f, p.id); }}>{p.label}</MenuItem>
        {/each}
      {:else}
        {@const nAudio = syncList.filter((e) => e.kind === "audio").length}
        {@const nSub = syncList.filter((e) => e.kind === "subtitle").length}
        {@const nCuts = menu?.file.cuts?.length ?? 0}
        {@const nChap = menu ? (menu.file.custom_chapters ?? menu.file.chapters ?? []).length : 0}
        <MenuItem disabled={nAudio === 0} note={nAudio === 0 ? "Aucune piste audio" : undefined} value={nAudio > 1 ? `${nAudio} pistes` : undefined}
          onclick={() => openStudioOn("audio")}><Volume2 class="ico-sm shrink-0" /> Caler l'audio</MenuItem>
        <MenuItem disabled={nSub === 0} note={nSub === 0 ? "Aucun sous-titre" : undefined} value={nSub > 1 ? `${nSub} pistes` : undefined}
          onclick={() => openStudioOn("subtitle")}><Captions class="ico-sm shrink-0" /> Caler les sous-titres</MenuItem>
        <MenuItem value={nChap > 0 ? `${nChap} chapitre${nChap > 1 ? "s" : ""}` : undefined}
          onclick={() => openStudioOn("chapters")}><ListVideo class="ico-sm shrink-0" /> Éditer les chapitres</MenuItem>
        <MenuItem value={nCuts > 0 ? `${nCuts} passage${nCuts > 1 ? "s" : ""}` : undefined}
          onclick={() => openStudioOn("cut")}><Scissors class="ico-sm shrink-0" /> Couper des passages</MenuItem>
        <MenuSeparator />
        <MenuItem onclick={() => openStudioOn("add")}><FilePlus2 class="ico-sm shrink-0" /> Ajouter un sous-titre ou un audio</MenuItem>
      {/if}
    {/snippet}
  </Menu>
{/if}
