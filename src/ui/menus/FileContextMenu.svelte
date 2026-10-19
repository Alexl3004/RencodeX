<script lang="ts">
  import ShortcutKbd from "$components/ShortcutKbd.svelte";
  import { Menu, MenuItem, MenuSeparator } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import type { AppFile, MediaKind } from "$lib/stores/types";
  import {
    detectContentKind, detectContentKindAuto, scoreAnime, ANIME_THRESHOLD,
    scoreAnimation, ANIMATION_THRESHOLD,
  } from "$lib/stores/files/mediaKind";
  import { detectProfileKey, PROFILE_LABELS } from "$lib/stores/encoding/contentProfiles";
  import { MEDIA_KIND_LABELS } from "$lib/stores/encoding/defaultAudio";
  import { summarizeFfmpegError } from "$lib/stores/encoding/errorExplain";
  import { appLog } from "$lib/stores/app/appLog";
  import {
    fileStateActions, batchOf, STATE_ACTION_SHORTCUT, type StateAction, type StateActionId,
  } from "$lib/fileTable/contextActions";
  import { runStateAction as runBatchable, isRunnable } from "$lib/fileTable/stateRunner";
  import {
    Tag, Pencil, Captions, Languages, ChevronRight, RotateCcw, Trash2, ScanEye, CircleX, Copy,
    Sparkles, Tv, Clapperboard, ArrowUpToLine, SlidersHorizontal, ShieldCheck, Play, Pause,
    SkipForward, OctagonX, FolderOpen, Ellipsis, CopyCheck,
  } from "@lucide/svelte";

  import "./fileContext/fileContextMenu.css";
  import { FLY_LABELS, effectiveLangs, extractSE, type SubName } from "./fileContext/contextHelpers";
  import { createBatchTargets } from "./fileContext/batchTargets.svelte";
  import { createPresetState } from "./fileContext/presetState.svelte";
  import { createKindState } from "./fileContext/kindState.svelte";
  import { createSimilarState } from "./fileContext/similarState.svelte";
  import MoreSubmenu from "./fileContext/MoreSubmenu.svelte";
  import PresetSubmenu from "./fileContext/PresetSubmenu.svelte";
  import KindSubmenu from "./fileContext/KindSubmenu.svelte";
  import LangSubmenu from "./fileContext/LangSubmenu.svelte";
  import UndSubmenu from "./fileContext/UndSubmenu.svelte";

  // ── Props ─────────────────────────────────────────────────────────────────

  type Props = {
    /** Fichier cible + coordonnées du clic — null = fermé */
    menu: { x: number; y: number; file: AppFile } | null;
    /** Appelé pour fermer le menu */
    onclose: () => void;
    /** Appelé pour ouvrir la FileModal */
    oninfo: (file: AppFile, x: number, y: number) => void;
    /** Appelé pour ouvrir la FileRenameModal */
    onrename: (file: AppFile, x: number, y: number) => void;
    /** Appelé pour ouvrir la ThumbnailModal */
    onthumbnail: (file: AppFile, x: number, y: number) => void;
    /** Appelé pour ouvrir la FileFfmpegModal (aperçu de la commande FFmpeg) */
    onffmpeg: (file: AppFile, x: number, y: number) => void;
    /** Appelé pour ouvrir la FileErrorModal (stderr FFmpeg complet d'un échec) */
    onerror: (file: AppFile, x: number, y: number) => void;
    /** Appel pour ouvrir le rapport de vérification détaillé (fichier encodé avec rapport). */
    onverify: (file: AppFile) => void;
    /** « Appliquer ces corrections aux fichiers de même structure » : ouvre l'aperçu (SimilarApplyModal). */
    onsimilar: (file: AppFile, x: number, y: number) => void;
    /** Un fichier .srt / .ass vient d'être choisi : ouvre la fenêtre de vérification (langue, titre, décalage). */
    onaddsub: (file: AppFile, subPath: string) => void;
    /** « Mettre en premier » / « en dernier » : déplace le fichier dans la file. */
    onmovefirst: (file: AppFile) => void;
    onmovelast: (file: AppFile) => void;
    /** Indique si le déplacement est possible (non, si déjà à cette place, fichier non déplaçable ou tri actif). */
    canMoveFirst: (file: AppFile) => boolean;
    canMoveLast: (file: AppFile) => boolean;
  };

  let {
    menu, onclose, oninfo, onrename, onthumbnail, onffmpeg, onerror, onverify, onsimilar, onaddsub,
    onmovefirst, onmovelast, canMoveFirst, canMoveLast,
  }: Props = $props();

  // ── État interne ──────────────────────────────────────────────────────────

  let submenu = $state<"lang" | "und" | "preset" | "kind" | "more" | null>(null);
  let ctxAudio = $state<Set<string>>(new Set());
  let ctxSubs  = $state<Set<string>>(new Set());
  let ctxUndAudioOverrides = $state<Record<number, string>>({});
  let ctxUndSubOverrides   = $state<Record<number, string>>({});

  let flyLabel = $derived(submenu ? FLY_LABELS[submenu] : "");

  function toggleFly(sub: SubName) {
    submenu = submenu === sub ? null : sub;
  }

  // ── Réinitialisation à chaque ouverture ──────────────────────────────────
  // Quand `menu` change (nouveau fichier cliqué), on pré-remplit l'état
  // avec les sélections courantes du fichier.

  $effect(() => {
    if (!menu) {
      submenu = null;
      return;
    }
    submenu = null;

    const file = menu.file;
    const effAudio = effectiveLangs(file, "audio");
    const effSubs  = effectiveLangs(file, "subtitle");

    ctxAudio = encoder.fileSelAudio.has(file.path)
      ? new Set(encoder.fileSelAudio.get(file.path))
      : new Set([...encoder.selAudio].filter(l => effAudio.includes(l)));

    ctxSubs = encoder.fileSelSubs.has(file.path)
      ? new Set(encoder.fileSelSubs.get(file.path))
      : new Set([...encoder.selSubs].filter(l => effSubs.includes(l)));

    const exAudio = encoder.audioOverrides[file.path] ?? {};
    const exSub   = encoder.subOverrides[file.path]   ?? {};
    ctxUndAudioOverrides = {};
    ctxUndSubOverrides   = {};
    for (const s of file.streams) {
      if (s.codec_type === "audio"    && s.language === "und" && exAudio[s.index])
        ctxUndAudioOverrides[s.index] = exAudio[s.index];
      if (s.codec_type === "subtitle" && s.language === "und" && exSub[s.index])
        ctxUndSubOverrides[s.index]   = exSub[s.index];
    }
  });

  // ── Actions ───────────────────────────────────────────────────────────────

  function applyLang() {
    if (!menu) return;
    const newAudio = new Set(ctxAudio);
    const newSubs  = new Set(ctxSubs);
    for (const [idx, lang] of Object.entries(ctxUndAudioOverrides)) {
      encoder.setAudioOverride(menu.file.path, Number(idx), lang);
      if (lang) newAudio.add(lang);
    }
    for (const [idx, lang] of Object.entries(ctxUndSubOverrides)) {
      encoder.setSubOverride(menu.file.path, Number(idx), lang);
      if (lang) newSubs.add(lang);
    }

    const isBatch =
      encoder.selectedForEncoding.size > 1 &&
      encoder.selectedForEncoding.has(menu.file.path);

    if (isBatch) {
      const targets = [...encoder.selectedForEncoding];
      encoder.setBatchFileLangSel(targets, newAudio, newSubs);
      encoder.log(`Pistes appliquées à ${targets.length} fichiers`, "info");
    } else {
      encoder.setFileLangSel(menu.file.path, newAudio, newSubs);
    }
    onclose();
  }

  // ── Actions propres à l'état du fichier ───────────────────────────────────
  // La liste vient de `fileStateActions` (pure, testée) ; ici : icônes et exécution.

  // Sélection multiple (fichiers prêts + non prêts cochés) dont le fichier cliqué fait partie :
  // « Encoder / Réessayer / Ouvrir la destination » portent alors sur tout le lot, avec le compteur.
  let stateBatch = $derived(
    menu ? batchOf(menu.file, encoder.files, encoder.selectedForEncoding, encoder.selectedForState) : [],
  );

  let stateActions = $derived(
    menu
      ? fileStateActions(menu.file, {
          encoding: encoder.encoding,
          paused: encoder.paused,
          canMoveFirst: canMoveFirst(menu.file),
          batch: stateBatch,
        })
      : [],
  );

  const STATE_ICONS: Record<StateActionId, typeof Play> = {
    encode: Play,
    retry: RotateCcw,
    "move-first": ArrowUpToLine,
    pause: Pause,
    resume: Play,
    "skip-current": SkipForward,
    "cancel-all": OctagonX,
    "open-output": FolderOpen,
    "copy-output-path": Copy,
    report: ShieldCheck,
    reencode: RotateCcw,
    "error-view": CircleX,
    "error-copy": Copy,
  };

  async function copyOutputPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      appLog(`Chemin copié : ${path}`, "info");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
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
      case "cancel-all":   void encoder.cancelEncoding(); break;
      case "report":
      case "reencode":     onverify(file); break;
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
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
    }
  }

  // ── Dérivées ──────────────────────────────────────────────────────────────

  let fileSE = $derived(menu ? extractSE(menu.file.path) : "");

  // Type de média détecté (même détection que le nommage et l'audio par défaut).
  // Masqué tant que le fichier n'est pas analysé : sans pistes, tout passerait pour un film.
  let mediaInfo = $derived.by(() => {
    if (!menu) return null;
    const f = menu.file;
    if (f.status === "pending" || f.status === "analysing") return null;
    const kind: MediaKind = detectContentKind(f);
    const forced = !!f.content_kind_override;
    const { score, reasons } = scoreAnime(f);
    const profile = detectProfileKey(f);
    const anim = scoreAnimation(f);
    const animForced = typeof f.animation_override === "boolean";
    const tip = [
      forced
        ? `${MEDIA_KIND_LABELS[kind]} — type corrigé manuellement (détection automatique : ${MEDIA_KIND_LABELS[detectContentKindAuto(f)]})`
        : `${MEDIA_KIND_LABELS[kind]} — score animé ${score} (seuil ${ANIME_THRESHOLD})`,
      ...(reasons.length ? reasons : ["aucun indice d'animation"]),
      ...(kind !== "anime"
        ? [
            animForced
              ? `Animation : ${f.animation_override ? "forcée" : "écartée"} manuellement`
              : `Animation (hors animé) : score ${anim.score} (seuil ${ANIMATION_THRESHOLD})`,
            ...anim.reasons,
            `Profil de préréglage : ${PROFILE_LABELS[profile]}`,
          ]
        : []),
    ].join("\n");
    return { kind, label: PROFILE_LABELS[profile], tip, forced: forced || animForced };
  });
  let hasUnd = $derived(
    menu
      ? menu.file.streams.some(
          s => (s.codec_type === "audio" || s.codec_type === "subtitle") && s.language === "und"
        )
      : false
  );
  let undOverrideCount = $derived(
    Object.keys(ctxUndAudioOverrides).length + Object.keys(ctxUndSubOverrides).length
  );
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

  // ── Fichiers visés, préréglage et type de contenu (logique dans ./fileContext/*.svelte.ts) ──

  const batch = createBatchTargets(() => menu);
  const presetState = createPresetState(() => menu, batch);
  const kindState = createKindState(() => menu, batch);
  const similarState = createSimilarState(() => menu, batch);

  let isBatchMode = $derived(batch.isBatchMode);

  // Raccourcis de lecture pour les entrées « Préréglage » et « Type de contenu » du menu principal
  let presetEligible = $derived(presetState.presetEligible);
  let canChoosePreset = $derived(presetState.canChoosePreset);
  let sharedPresetId = $derived(presetState.sharedPresetId);
  let currentPresetText = $derived(presetState.currentPresetText);
  let kindEligible = $derived(kindState.kindEligible);
  let canChooseKind = $derived(kindState.canChooseKind);
  let sharedForcedKind = $derived(kindState.sharedForcedKind);
  let currentKindText = $derived(kindState.currentKindText);
</script>

{#if menu}
  <Menu
    x={menu.x}
    y={menu.y}
    {onclose}
    bind:sub={submenu}
    class="ctx-menu"
    padded={false}
    flyPadded={false}
    flyLabel={flyLabel}
    flyClass="ctx-fly {submenu === 'preset' || submenu === 'kind' || submenu === 'more' ? 'ctx-fly--list' : ''}"
  >
    <!-- En-tête : nom du fichier + badges -->
    <div class="ctx-filename">
      <span class="truncate">{menu.file.filename}</span>
      {#if fileSE}
        <span class="se-badge" style="margin-left:4px;flex-shrink:0;">{fileSE}</span>
      {/if}
      {#if modifiedReasons.length > 0}
        <span class="ctx-badge" title={modifiedReasons.join("\n")}>modifié</span>
      {/if}
    </div>

    {#if mediaInfo}
      <div class="ctx-kind-row">
        <span class="kind-pill kind-pill--{mediaInfo.kind}" title={mediaInfo.tip}>
          {#if mediaInfo.kind === "anime"}
            <Sparkles class="w-3 h-3 shrink-0" />
          {:else if mediaInfo.kind === "series"}
            <Tv class="w-3 h-3 shrink-0" />
          {:else}
            <Clapperboard class="w-3 h-3 shrink-0" />
          {/if}
          {mediaInfo.label}
        </span>
      </div>
    {/if}

    <!-- Actions propres à l'état du fichier (terminé, annulé, en cours, en échec…) -->
    {#if stateActions.length > 0}
      <MenuSeparator />
      {#each stateActions as a (a.id)}
        {@const Icon = STATE_ICONS[a.id]}
        <MenuItem danger={a.danger} disabled={!!a.disabled} title={a.disabled ?? a.hint} onclick={() => runStateAction(a)}>
          <Icon class="w-3.5 h-3.5 shrink-0" />
          {a.label}
          {#if STATE_ACTION_SHORTCUT[a.id]}
            <ShortcutKbd id={STATE_ACTION_SHORTCUT[a.id]!} />
          {/if}
        </MenuItem>
      {/each}
    {/if}

    <MenuSeparator />

    <!-- Infos -->
    <MenuItem onclick={() => { oninfo(menu!.file, menu!.x, menu!.y + 8); onclose(); }}>
      <Tag class="w-3.5 h-3.5 shrink-0" />
      Infos
      <ShortcutKbd id="file-info" />
    </MenuItem>

    <!-- Aperçu thumbnail -->
    <MenuItem onclick={() => { onthumbnail(menu!.file, menu!.x, menu!.y + 8); onclose(); }}>
      <ScanEye class="w-3.5 h-3.5 shrink-0" />
      Aperçu
      <ShortcutKbd id="file-thumbnail" />
    </MenuItem>

    <MenuSeparator />

    <!-- ── Changer les pistes ── -->
    <MenuItem section sub="lang" expanded={submenu === "lang"} onclick={() => toggleFly("lang")}>
      <Captions class="w-3.5 h-3.5 shrink-0" />
      Changer les pistes
      {#if menu.file.external_subs?.length > 0}
        <span class="ctx-ext-sub-count" title="Sous-titres externes ajoutés">{menu.file.external_subs.length}</span>
      {/if}
      <ChevronRight class="w-3 h-3 shrink-0 {menu.file.external_subs?.length > 0 ? 'ml-1' : 'ml-auto'}" />
    </MenuItem>

    <!-- ── Assigner une langue aux pistes UND ── -->
    {#if hasUnd}
      <MenuItem section sub="und" expanded={submenu === "und"} onclick={() => toggleFly("und")}>
        <Languages class="w-3.5 h-3.5 shrink-0" />
        Assigner une langue
        {#if undOverrideCount > 0}
          <span class="ctx-und-count">{undOverrideCount}</span>
        {/if}
        <ChevronRight class="w-3 h-3 shrink-0 ml-auto" />
      </MenuItem>
    {/if}

    <MenuSeparator />

    <!-- ── Préréglage d'encodage (propre au fichier / à la sélection) ── -->
    <MenuItem
      section
      sub="preset"
      expanded={submenu === "preset"}
      disabled={!canChoosePreset}
      title={encoder.encoding
        ? "Indisponible pendant un encodage"
        : "Choisir un préréglage d'encodage différent des réglages globaux"}
      onclick={() => toggleFly("preset")}
    >
      <SlidersHorizontal class="w-3.5 h-3.5 shrink-0" />
      Préréglage{isBatchMode ? ` (${presetEligible.length})` : ""}
      <span class="ctx-preset-current {sharedPresetId ? 'ctx-preset-current--own' : ''}">{currentPresetText}</span>
      <ChevronRight class="w-3 h-3 shrink-0" />
    </MenuItem>

    <!-- ── Type de contenu : corrige la détection film / série / animé ── -->
    <MenuItem
      section
      sub="kind"
      expanded={submenu === "kind"}
      disabled={!canChooseKind}
      title={encoder.encoding
        ? "Indisponible pendant un encodage"
        : kindEligible.length === 0
          ? "Disponible une fois le fichier analysé (et avant sa mise en file)"
          : "Corriger le type détecté (film / série / animé) : influence le préréglage automatique, le nommage et l'audio par défaut"}
      onclick={() => toggleFly("kind")}
    >
      <Clapperboard class="w-3.5 h-3.5 shrink-0" />
      Type de contenu{isBatchMode ? ` (${kindEligible.length})` : ""}
      <span class="ctx-preset-current {sharedForcedKind ? 'ctx-preset-current--own' : ''}">{currentKindText}</span>
      <ChevronRight class="w-3 h-3 shrink-0" />
    </MenuItem>

    <!-- ── Recopier les corrections de ce fichier sur ceux de même structure (saison d'épisodes) ── -->
    {#if similarState.visible}
      <MenuItem wrap disabled={!similarState.canApply} title={similarState.title} onclick={() => similarState.open(onclose, onsimilar)}>
        <CopyCheck class="w-3.5 h-3.5 shrink-0" />
        <span class="ctx-item-label">Appliquer ces corrections aux fichiers de même structure…</span>
        <span class="ctx-ext-sub-count">{similarState.count}</span>
      </MenuItem>
    {/if}

    <MenuSeparator />

    <!-- Renommer -->
    <MenuItem onclick={() => { onrename(menu!.file, menu!.x, menu!.y + 8); onclose(); }}>
      <Pencil class="w-3.5 h-3.5 shrink-0" />
      Renommer
      <ShortcutKbd id="file-rename" />
    </MenuItem>

    <!-- ── Actions plus rares, regroupées dans un sous-menu ── -->
    <MenuItem section sub="more" expanded={submenu === "more"} onclick={() => toggleFly("more")}>
      <Ellipsis class="w-3.5 h-3.5 shrink-0" />
      Plus d'actions
      <ChevronRight class="w-3 h-3 shrink-0 ml-auto" />
    </MenuItem>

    <MenuSeparator />

    <!-- ── Supprimer ── -->
    <MenuItem danger disabled={encoder.encoding || encoder.extractingSubs} onclick={() => { encoder.removeFile(menu!.file.path); onclose(); }}>
      <Trash2 class="w-3.5 h-3.5 shrink-0" />
      Supprimer
      <ShortcutKbd id="delete-selected" />
    </MenuItem>

    {#snippet fly()}
      {#if submenu === "more"}
        <MoreSubmenu
          {menu} {isBatchMode} {onclose}
          {onffmpeg} {onaddsub}
          {onmovefirst} {onmovelast} {canMoveFirst} {canMoveLast}
        />
      {:else if submenu === "preset"}
        <PresetSubmenu state={presetState} {isBatchMode} {onclose} />
      {:else if submenu === "kind"}
        <KindSubmenu state={kindState} {isBatchMode} {onclose} />
      {:else if submenu === "lang"}
        <LangSubmenu {menu} {isBatchMode} bind:ctxAudio bind:ctxSubs onapply={applyLang} {onclose} />
      {:else if submenu === "und"}
        <UndSubmenu {menu} bind:ctxUndAudioOverrides bind:ctxUndSubOverrides onapply={applyLang} />
      {/if}
    {/snippet}
  </Menu>
{/if}
