<script lang="ts">
  import ShortcutKbd from "$components/ShortcutKbd.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import type { AppFile, MediaKind } from "$lib/stores/types";
  import {
    detectContentKind, detectContentKindAuto, scoreAnime, ANIME_THRESHOLD,
    scoreAnimation, ANIMATION_THRESHOLD,
  } from "$lib/stores/files/mediaKind";
  import { detectProfileKey, PROFILE_LABELS } from "$lib/stores/encoding/contentProfiles";
  import { MEDIA_KIND_LABELS } from "$lib/stores/encoding/defaultAudio";
  import { summarizeFfmpegError } from "$lib/stores/encoding/errorExplain";
  import { toasts } from "$lib/stores/app/toasts.svelte";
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

  // Ref sur l'élément DOM du menu (pour le repositionnement)
  let menuEl = $state<HTMLDivElement | null>(null);

  // Position brute du clic, sauvegardée pour le recalcul après rendu
  let rawX = 0;
  let rawY = 0;

  // ── Navigation clavier ────────────────────────────────────────────────────
  // Menu principal : ↑/↓/Début/Fin (boucle) ; → ou Entrée sur une entrée à sous-menu
  // l'ouvre et place le focus dedans ; Échap ferme le sous-menu puis le menu.
  // Sous-menu : ↑/↓/Début/Fin/Tab parcourent ses contrôles ; ← ou Échap revient à
  // l'entrée parente. Les listes déroulantes gardent leurs touches natives (↑/↓).

  let flyEl = $state<HTMLDivElement | null>(null);
  let flyFocusPending = false;

  let flyLabel = $derived(submenu ? FLY_LABELS[submenu] : "");

  function getMenuItems(): HTMLElement[] {
    if (!menuEl) return [];
    return Array.from(
      menuEl.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])'),
    );
  }

  function getFlyControls(): HTMLElement[] {
    if (!flyEl) return [];
    return Array.from(flyEl.querySelectorAll<HTMLElement>("button:not([disabled]), select:not([disabled])"));
  }

  /** Déplace le focus de `delta` dans la liste (boucle) ; depuis nulle part : premier / dernier. */
  function step(list: HTMLElement[], delta: number) {
    if (list.length === 0) return;
    const cur = list.indexOf(document.activeElement as HTMLElement);
    let next = cur === -1 ? (delta > 0 ? 0 : list.length - 1) : cur + delta;
    if (next < 0) next = list.length - 1;
    if (next >= list.length) next = 0;
    list[next].focus();
  }

  function triggerOf(sub: SubName): HTMLElement | null {
    return menuEl?.querySelector<HTMLElement>(`[data-sub="${sub}"]`) ?? null;
  }

  function toggleFly(sub: SubName) {
    submenu = submenu === sub ? null : sub;
  }

  /** Ouvre le sous-menu (ou y entre s'il est déjà ouvert) et y place le focus. */
  function enterSub(sub: SubName) {
    if (submenu === sub) { getFlyControls()[0]?.focus(); return; }
    flyFocusPending = true;
    submenu = sub;
  }

  function closeSub() {
    const t = submenu ? triggerOf(submenu) : null;
    submenu = null;
    t?.focus();
  }

  function swallow(e: KeyboardEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  function handleMenuKeydown(e: KeyboardEvent) {
    if (!menu) return;
    const items = getMenuItems();
    const active = document.activeElement as HTMLElement | null;
    const sub = active?.dataset?.sub as SubName | undefined;

    if (e.key === "ArrowDown")      { swallow(e); step(items, 1); }
    else if (e.key === "ArrowUp")   { swallow(e); step(items, -1); }
    else if (e.key === "Home")      { swallow(e); items[0]?.focus(); }
    else if (e.key === "End")       { swallow(e); items[items.length - 1]?.focus(); }
    else if (e.key === "ArrowRight" && sub) { swallow(e); enterSub(sub); }
    else if (e.key === "Escape") {
      swallow(e);
      if (submenu) submenu = null; else onclose();
    } else if (e.key === "Enter" || e.key === " ") {
      swallow(e);
      if (!active || !items.includes(active)) return;
      if (sub) { if (submenu === sub) submenu = null; else enterSub(sub); }
      else active.click();
    } else if (e.key === "Tab") {
      e.preventDefault();
    } else if (!e.ctrlKey && !e.metaKey) {
      // Menu ouvert : une frappe simple (Suppr, Retour arrière…) n'agit pas sur la liste derrière.
      e.stopPropagation();
    }
  }

  function handleFlyKeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const isSelect = target instanceof HTMLSelectElement;
    const controls = getFlyControls();

    if (e.key === "Escape" || (e.key === "ArrowLeft" && !isSelect)) { swallow(e); closeSub(); return; }
    if (e.key === "Tab") { swallow(e); step(controls, e.shiftKey ? -1 : 1); return; }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
    if (isSelect) return; // ↑/↓ changent la valeur, Entrée / Espace ouvrent la liste

    if (e.key === "ArrowDown")      { swallow(e); step(controls, 1); }
    else if (e.key === "ArrowUp")   { swallow(e); step(controls, -1); }
    else if (e.key === "Home")      { swallow(e); controls[0]?.focus(); }
    else if (e.key === "End")       { swallow(e); controls[controls.length - 1]?.focus(); }
    else if ((e.key === "Enter" || e.key === " ") && target instanceof HTMLButtonElement) {
      swallow(e);
      target.click();
    }
  }

  // Quand le menu s'ouvre, focaliser la 1re entrée (après rendu)
  $effect(() => {
    if (!menu) return;
    requestAnimationFrame(() => getMenuItems()[0]?.focus());
  });

  // ── Réinitialisation à chaque ouverture ──────────────────────────────────
  // Quand `menu` change (nouveau fichier cliqué), on pré-remplit l'état
  // avec les sélections courantes du fichier.

  $effect(() => {
    if (!menu) {
      submenu = null;
      return;
    }
    submenu = null;
    rawX = menu.x;
    rawY = menu.y;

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

  // ── Repositionnement ─────────────────────────────────────────────────────
  // Recalculé à l'ouverture, à chaque ouverture/fermeture de sous-menu et à chaque
  // changement de taille (animation d'ouverture des panneaux, contenu dynamique).
  // On mesure avec offsetWidth/offsetHeight : getBoundingClientRect() inclut le
  // `transform: scale()` de l'animation d'ouverture et sous-estimerait la taille.

  function reposition() {
    if (!menu || !menuEl) return;
    const margin = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = menuEl.offsetWidth;
    const h = menuEl.offsetHeight; // déjà plafonné par max-height (CSS)
    let x = rawX;
    let y = rawY;
    if (x + w + margin > vw) x = vw - w - margin;
    if (y + h + margin > vh) y = vh - h - margin;
    x = Math.max(margin, x);
    y = Math.max(margin, y);
    menuEl.style.left = `${x}px`;
    menuEl.style.top  = `${y}px`;
    positionFly();
  }

  // Sous-menu latéral : à droite du menu (à gauche s'il n'y a pas la place), aligné sur
  // son entrée, toujours dans l'écran (défile de lui-même si trop haut).
  function positionFly() {
    if (!menu || !menuEl || !flyEl || !submenu) return;
    const trigger = triggerOf(submenu);
    if (!trigger) return;
    const margin = 6, gap = 2;
    const vw = window.innerWidth, vh = window.innerHeight;
    const mLeft = parseFloat(menuEl.style.left) || 0;
    const mW = menuEl.offsetWidth;
    const fw = flyEl.offsetWidth, fh = flyEl.offsetHeight;
    const t = trigger.getBoundingClientRect();

    let x: number;
    let origin = "top left";
    if (mLeft + mW + gap + fw + margin <= vw)  x = mLeft + mW + gap;
    else if (mLeft - gap - fw >= margin)      { x = mLeft - gap - fw; origin = "top right"; }
    else                                       x = Math.max(margin, vw - fw - margin); // fenêtre étroite : recouvre

    let y = t.top - 4;
    if (y + fh + margin > vh) y = vh - fh - margin;
    y = Math.max(margin, y);

    flyEl.style.left = `${x}px`;
    flyEl.style.top = `${y}px`;
    flyEl.style.transformOrigin = origin;
    flyEl.style.visibility = "";
  }

  $effect(() => {
    if (!menu || !menuEl) return;
    reposition();
    const ro = new ResizeObserver(() => reposition());
    ro.observe(menuEl);
    const onResize = () => reposition();
    window.addEventListener("resize", onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
    };
  });

  // Sous-menu : repositionné à l'ouverture, au changement de contenu / de taille et quand le
  // menu principal défile (son entrée parente bouge).
  $effect(() => {
    const m = menuEl, f = flyEl;
    if (!menu || !m || !f || !submenu) return;
    positionFly();
    if (flyFocusPending) { flyFocusPending = false; getFlyControls()[0]?.focus(); }
    const ro = new ResizeObserver(positionFly);
    ro.observe(f);
    m.addEventListener("scroll", positionFly, { passive: true });
    return () => { ro.disconnect(); m.removeEventListener("scroll", positionFly); };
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
      toasts.success("Chemin copié");
    } catch {
      toasts.warn("Impossible d'accéder au presse-papiers");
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
      toasts.warn("Aucun message d'erreur à copier");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toasts.success("Erreur copiée");
    } catch {
      toasts.warn("Impossible d'accéder au presse-papiers");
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
  <!-- Backdrop invisible -->
  <div
    class="fixed inset-0 z-(--z-ctx-backdrop)"
    role="presentation"
    onclick={onclose}
    oncontextmenu={(e) => { e.preventDefault(); onclose(); }}
  ></div>

  <!-- Menu -->
  <div
    bind:this={menuEl}
    class="ctx-menu fixed z-(--z-ctx) flex flex-col"
    data-surface="menu"
    style="left:{menu.x}px; top:{menu.y}px;"
    role="menu"
    aria-label="Menu contextuel"
    tabindex="-1"
    onkeydown={handleMenuKeydown}
    oncontextmenu={(e) => e.preventDefault()}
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
      <div class="ctx-sep"></div>
      {#each stateActions as a (a.id)}
        {@const Icon = STATE_ICONS[a.id]}
        <button
          type="button"
          class="ctx-item"
          class:ctx-item--danger={a.danger}
          role="menuitem"
          tabindex="-1"
          disabled={!!a.disabled}
          title={a.disabled ?? a.hint}
          onclick={() => runStateAction(a)}
        >
          <Icon class="w-3.5 h-3.5 shrink-0" />
          {a.label}
          {#if STATE_ACTION_SHORTCUT[a.id]}
            <ShortcutKbd id={STATE_ACTION_SHORTCUT[a.id]!} />
          {/if}
        </button>
      {/each}
    {/if}

    <div class="ctx-sep"></div>

    <!-- Infos -->
    <button
      type="button"
      class="ctx-item"
      role="menuitem"
      tabindex="-1"
      onclick={() => { oninfo(menu!.file, menu!.x, menu!.y + 8); onclose(); }}
    >
      <Tag class="w-3.5 h-3.5 shrink-0" />
      Infos
      <ShortcutKbd id="file-info" />
    </button>

    <!-- Aperçu thumbnail -->
    <button
      type="button"
      class="ctx-item"
      role="menuitem"
      tabindex="-1"
      onclick={() => { onthumbnail(menu!.file, menu!.x, menu!.y + 8); onclose(); }}
    >
      <ScanEye class="w-3.5 h-3.5 shrink-0" />
      Aperçu
      <ShortcutKbd id="file-thumbnail" />
    </button>

    <div class="ctx-sep"></div>

    <!-- ── Changer les pistes ── -->
    <button
      type="button"
      class="ctx-item ctx-item--section"
      role="menuitem"
      tabindex="-1"
      aria-expanded={submenu === "lang"}
      data-sub="lang"
      onclick={() => toggleFly("lang")}
    >
      <Captions class="w-3.5 h-3.5 shrink-0" />
      Changer les pistes
      {#if menu.file.external_subs?.length > 0}
        <span class="ctx-ext-sub-count" title="Sous-titres externes ajoutés">{menu.file.external_subs.length}</span>
      {/if}
      <ChevronRight class="w-3 h-3 shrink-0 {menu.file.external_subs?.length > 0 ? 'ml-1' : 'ml-auto'}" />
    </button>

    <!-- ── Assigner une langue aux pistes UND ── -->
    {#if hasUnd}
      <button
        type="button"
        class="ctx-item ctx-item--section"
        role="menuitem"
        tabindex="-1"
        aria-expanded={submenu === "und"}
        data-sub="und"
        onclick={() => toggleFly("und")}
      >
        <Languages class="w-3.5 h-3.5 shrink-0" />
        Assigner une langue
        {#if undOverrideCount > 0}
          <span class="ctx-und-count">{undOverrideCount}</span>
        {/if}
        <ChevronRight class="w-3 h-3 shrink-0 ml-auto" />
      </button>

    {/if}

    <div class="ctx-sep"></div>

    <!-- ── Préréglage d'encodage (propre au fichier / à la sélection) ── -->
    <button
      type="button"
      class="ctx-item ctx-item--section"
      role="menuitem"
      tabindex="-1"
      disabled={!canChoosePreset}
      title={encoder.encoding
        ? "Indisponible pendant un encodage"
        : "Choisir un préréglage d'encodage différent des réglages globaux"}
      aria-expanded={submenu === "preset"}
      data-sub="preset"
      onclick={() => toggleFly("preset")}
    >
      <SlidersHorizontal class="w-3.5 h-3.5 shrink-0" />
      Préréglage{isBatchMode ? ` (${presetEligible.length})` : ""}
      <span class="ctx-preset-current {sharedPresetId ? 'ctx-preset-current--own' : ''}">{currentPresetText}</span>
      <ChevronRight class="w-3 h-3 shrink-0" />
    </button>

    <!-- ── Type de contenu : corrige la détection film / série / animé ── -->
    <button
      type="button"
      class="ctx-item ctx-item--section"
      role="menuitem"
      tabindex="-1"
      disabled={!canChooseKind}
      title={encoder.encoding
        ? "Indisponible pendant un encodage"
        : kindEligible.length === 0
          ? "Disponible une fois le fichier analysé (et avant sa mise en file)"
          : "Corriger le type détecté (film / série / animé) : influence le préréglage automatique, le nommage et l'audio par défaut"}
      aria-expanded={submenu === "kind"}
      data-sub="kind"
      onclick={() => toggleFly("kind")}
    >
      <Clapperboard class="w-3.5 h-3.5 shrink-0" />
      Type de contenu{isBatchMode ? ` (${kindEligible.length})` : ""}
      <span class="ctx-preset-current {sharedForcedKind ? 'ctx-preset-current--own' : ''}">{currentKindText}</span>
      <ChevronRight class="w-3 h-3 shrink-0" />
    </button>

    <!-- ── Recopier les corrections de ce fichier sur ceux de même structure (saison d'épisodes) ── -->
    {#if similarState.visible}
      <button
        type="button"
        class="ctx-item ctx-item--wrap"
        role="menuitem"
        tabindex="-1"
        disabled={!similarState.canApply}
        title={similarState.title}
        onclick={() => similarState.open(onclose, onsimilar)}
      >
        <CopyCheck class="w-3.5 h-3.5 shrink-0" />
        <span class="ctx-item-label">Appliquer ces corrections aux fichiers de même structure…</span>
        <span class="ctx-ext-sub-count">{similarState.count}</span>
      </button>
    {/if}

    <div class="ctx-sep"></div>

    <!-- Renommer -->
    <button
      type="button"
      class="ctx-item"
      role="menuitem"
      tabindex="-1"
      onclick={() => { onrename(menu!.file, menu!.x, menu!.y + 8); onclose(); }}
    >
      <Pencil class="w-3.5 h-3.5 shrink-0" />
      Renommer
      <ShortcutKbd id="file-rename" />
    </button>


    <!-- ── Actions plus rares, regroupées dans un sous-menu ── -->
    <button
      type="button"
      class="ctx-item ctx-item--section"
      role="menuitem"
      tabindex="-1"
      aria-expanded={submenu === "more"}
      data-sub="more"
      onclick={() => toggleFly("more")}
    >
      <Ellipsis class="w-3.5 h-3.5 shrink-0" />
      Plus d'actions
      <ChevronRight class="w-3 h-3 shrink-0 ml-auto" />
    </button>

    <div class="ctx-sep"></div>

    <!-- ── Supprimer ── -->
    <button
      type="button"
      class="ctx-item ctx-item--danger"
      role="menuitem"
      tabindex="-1"
      disabled={encoder.encoding || encoder.extractingSubs}
      onclick={() => { encoder.removeFile(menu!.file.path); onclose(); }}
    >
      <Trash2 class="w-3.5 h-3.5 shrink-0" />
      Supprimer
      <ShortcutKbd id="delete-selected" />
    </button>
  </div>

  <!-- Sous-menu latéral : hors du menu principal (qui défile / rogne), ancré à son entrée -->
  {#if submenu}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={flyEl}
      class="ctx-fly"
      class:ctx-fly--list={submenu === "preset" || submenu === "kind" || submenu === "more"}
      data-surface="menu"
      style="left:0; top:0; visibility:hidden;"
      role="group"
      aria-label={flyLabel}
      tabindex="-1"
      onkeydown={handleFlyKeydown}
      oncontextmenu={(e) => e.preventDefault()}
    >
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
    </div>
  {/if}
{/if}
