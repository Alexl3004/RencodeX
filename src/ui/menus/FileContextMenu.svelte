<script lang="ts">
  import ShortcutKbd from "$components/ShortcutKbd.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { LANG_NAMES, LANG_ORDER, sortedLangs } from "$lib/stores/naming";
  import { secondsToOffsetMs } from "$lib/stores/files/externalSub";
  import type { AppFile, StreamInfo, MediaKind } from "$lib/stores/types";
  import {
    detectContentKind, detectContentKindAuto, scoreAnime, ANIME_THRESHOLD,
    scoreAnimation, detectAnimationAuto, ANIMATION_THRESHOLD,
  } from "$lib/stores/files/mediaKind";
  import { detectProfileKey, PROFILE_LABELS } from "$lib/stores/encoding/contentProfiles";
  import { MEDIA_KIND_LABELS, MEDIA_KINDS } from "$lib/stores/encoding/defaultAudio";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { presetSummary } from "$lib/stores/encoding/filePreset";
  import { presetIconByKey } from "$lib/stores/encoding/presetIcons";
  import { summarizeFfmpegError } from "$lib/stores/encoding/errorExplain";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import {
    fileStateActions, batchOf, STATE_ACTION_SHORTCUT, type StateAction, type StateActionId,
  } from "$lib/fileTable/contextActions";
  import { runStateAction as runBatchable, isRunnable } from "$lib/fileTable/stateRunner";
  import {
    Tag,
    Pencil,
    Captions,
    Languages,
    Headphones,
    MessageSquare,
    ChevronRight,
    CircleCheck,
    RotateCcw,
    FileDown,
    FilePlus2,
    Trash2,
    ScanEye,
    RefreshCw,
    Terminal,
    CircleX,
    Copy,
    Sparkles,
    Tv,
    Clapperboard,
    ArrowUpToLine,
    ArrowDownToLine,
    SlidersHorizontal,
    ListOrdered,
    ShieldCheck,
    Play,
    Pause,
    SkipForward,
    OctagonX,
    FolderOpen,
    Ellipsis,
  } from "@lucide/svelte";
  import { ring2 } from "ldrs";
  ring2.register();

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
    /** Appelé pour ouvrir la FileTracksModal (ordre, titres, drapeaux « défaut » / « forcé ») */
    ontracks: (file: AppFile) => void;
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
    menu, onclose, oninfo, onrename, onthumbnail, onffmpeg, onerror, onverify, ontracks, onaddsub,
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

  type SubName = "lang" | "und" | "preset" | "kind" | "more";

  let flyEl = $state<HTMLDivElement | null>(null);
  let flyFocusPending = false;

  const FLY_LABELS: Record<SubName, string> = {
    preset: "Préréglages d'encodage",
    kind:   "Type de contenu",
    lang:   "Changer les pistes",
    und:    "Assigner une langue",
    more:   "Plus d'actions",
  };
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

  // Langues assignables (sans "und"), triées selon LANG_ORDER
  const ASSIGNABLE_LANGS = Object.entries(LANG_NAMES)
    .filter(([code]) => code !== "und")
    .sort(([a], [b]) => {
      const ai = LANG_ORDER.indexOf(a), bi = LANG_ORDER.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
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

  // ── Helpers ───────────────────────────────────────────────────────────────

  function effectiveLangs(file: AppFile, codecType: "audio" | "subtitle"): string[] {
    const overrides =
      codecType === "audio"
        ? (encoder.audioOverrides[file.path] ?? {})
        : (encoder.subOverrides[file.path]   ?? {});
    const set = new Set<string>();
    for (const s of file.streams) {
      if (s.codec_type !== codecType) continue;
      set.add(overrides[s.index] || s.language);
    }
    if (codecType === "subtitle" && file.external_subs) {
      for (const ext of file.external_subs) {
        if (ext.language) set.add(ext.language);
      }
    }
    return sortedLangs([...set]);
  }

  function undTrackLabel(stream: StreamInfo, allUnd: StreamInfo[]): string {
    if (stream.title) return stream.title;
    const pos = allUnd.findIndex(s => s.index === stream.index) + 1;
    return `Piste ${pos} — ${stream.codec_name.toUpperCase()}`;
  }

  function extractSE(path: string): string {
    const filename = path.split(/[\\/]/).pop() ?? path;
    const mStd = filename.match(/S(\d{1,2})E(\d{2,})(?:-E(\d{2,}))?/i);
    if (mStd) {
      const s = mStd[1].padStart(2, "0");
      return mStd[3] ? `S${s}E${mStd[2]}-E${mStd[3]}` : `S${s}E${mStd[2]}`;
    }
    const mDash = filename.match(/[\s-]+(\d{2,3})[\s([]/);
    if (mDash) return `E${mDash[1]}`;
    // "EP1180", "EP 1180", "EP.1180", "EP-1180" — avant E(\d+) qui ne matche
    // pas ce cas (le E n'est pas immédiatement suivi d'un chiffre).
    const mEp = filename.match(/\bEP[\s._-]?(\d{2,4})\b/i);
    if (mEp) return `E${mEp[1].padStart(2, "0")}`;
    const mE = filename.match(/\bE(\d+)\b/i);
    if (mE) return `E${mE[1].padStart(2, "0")}`;
    return "";
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  function toggleAudio(lang: string) {
    const s = new Set(ctxAudio);
    s.has(lang) ? s.delete(lang) : s.add(lang);
    ctxAudio = s;
  }

  function toggleSub(lang: string) {
    const s = new Set(ctxSubs);
    s.has(lang) ? s.delete(lang) : s.add(lang);
    ctxSubs = s;
  }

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

  async function recomputeNames() {
    if (!menu) return;
    // Multi-sélection : même logique que « Changer les pistes »
    const targets = isBatchMode
      ? [...encoder.selectedForEncoding]
      : [menu.file.path];
    onclose();
    const { total, changed } = await encoder.recomputeNames(targets);
    if (total === 0) {
      encoder.log("Recalcul des noms : aucun fichier éligible", "warn");
    } else {
      encoder.log(
        `Noms recalculés : ${changed} modifié${changed > 1 ? "s" : ""} sur ${total} fichier${total > 1 ? "s" : ""}`,
        changed > 0 ? "success" : "info",
      );
    }
  }

  async function addSub(file: AppFile) {
    onclose();
    const dialog = await import("@tauri-apps/plugin-dialog");
    const selected = await dialog.open({
      filters: [{ name: "Sous-titres", extensions: ["srt", "ass"] }],
      multiple: false,
    });
    // L'ajout lui-même se fait dans la fenêtre de vérification (langue, titre, décalage).
    if (selected && typeof selected === "string") onaddsub(file, selected);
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

  // Réglages propres à ce fichier (écartés des réglages globaux) : un seul badge « modifié »
  // dans l'en-tête, le détail est dans son infobulle.
  let modifiedReasons = $derived.by<string[]>(() => {
    if (!menu) return [];
    const reasons: string[] = [];
    if (hasOverride) reasons.push("Pistes audio / sous-titres choisies pour ce fichier");
    if (encoder.trackEdits[menu.file.path]) reasons.push("Ordre, titres ou drapeaux des pistes corrigés");
    if (mediaInfo?.forced) reasons.push("Type de contenu corrigé manuellement");
    return reasons;
  });

  // Vrai quand le fichier courant fait partie d'une sélection multi-fichiers
  let isBatchMode = $derived(
    menu
      ? encoder.selectedForEncoding.size > 1 &&
        encoder.selectedForEncoding.has(menu.file.path)
      : false
  );

  // ── Préréglage d'encodage par fichier ─────────────────────────────────────

  /** Fichiers visés : la sélection multiple si le fichier cliqué en fait partie, sinon lui seul. */
  let presetTargets = $derived<AppFile[]>(
    !menu
      ? []
      : isBatchMode
        ? encoder.files.filter((f) => encoder.selectedForEncoding.has(f.path))
        : [menu.file],
  );
  let presetEligible = $derived(presetTargets.filter((f) => encoder.canSetFilePreset(f)));
  /** Impossible pendant un encodage (les jobs sont déjà construits) ou si aucun fichier n'est éligible. */
  let canChoosePreset = $derived(!encoder.encoding && presetEligible.length > 0);

  let encodePresets = $derived(encoder.allEncodePresets());
  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");

  /** Préréglage commun aux fichiers visés : id, null (= global) ou undefined (= mixte). */
  let sharedPresetId = $derived.by<string | null | undefined>(() => {
    const ids = new Set(presetTargets.map((f) => f.preset_id ?? null));
    return ids.size === 1 ? [...ids][0] : undefined;
  });

  /** Libellé affiché à droite de l'entrée du menu. */
  let currentPresetText = $derived.by(() => {
    if (sharedPresetId === undefined) return "Mixte";
    if (sharedPresetId === null) return "Global";
    return encodePresets.find((p) => p.id === sharedPresetId)?.label ?? "Global";
  });

  function choosePreset(presetId: string | null) {
    if (!menu || !canChoosePreset) return;
    const paths = presetEligible.map((f) => f.path);
    const changed = encoder.setFilePreset(paths, presetId);
    const label = presetId ? (encodePresets.find((p) => p.id === presetId)?.label ?? presetId) : null;
    const n = paths.length;
    const plural = n > 1 ? "s" : "";
    onclose();
    if (changed === 0) {
      encoder.log(
        label ? `Préréglage « ${label} » déjà appliqué` : "Réglages globaux déjà appliqués",
        "info",
      );
      return;
    }
    encoder.log(
      label
        ? `Préréglage « ${label} » appliqué à ${n} fichier${plural}`
        : `Réglages globaux rétablis sur ${n} fichier${plural}`,
      "success",
    );
  }

  // ── Type de contenu (correction de la détection film / série / animé) ─────

  /** Fichiers dont le type peut être corrigé (analysés, ni en file ni encodés). */
  let kindEligible = $derived(presetTargets.filter((f) => encoder.canSetContentKind(f)));
  let canChooseKind = $derived(!encoder.encoding && kindEligible.length > 0);

  /** Type effectif commun aux fichiers visés, ou undefined (= mixte). */
  let sharedKind = $derived.by<MediaKind | undefined>(() => {
    const kinds = new Set(kindEligible.map((f) => detectContentKind(f)));
    return kinds.size === 1 ? [...kinds][0] : undefined;
  });
  /** Aucun fichier visé n'a de correction manuelle (= tout est en détection automatique). */
  let allAutoKind = $derived(kindEligible.every((f) => !f.content_kind_override));
  /** Type forcé commun à tous les fichiers visés, ou null. */
  let sharedForcedKind = $derived.by<MediaKind | null>(() => {
    if (kindEligible.length === 0) return null;
    const first = kindEligible[0].content_kind_override ?? null;
    return first && kindEligible.every((f) => f.content_kind_override === first) ? first : null;
  });
  let currentKindText = $derived(sharedKind ? MEDIA_KIND_LABELS[sharedKind] : "Mixte");
  /** Détection automatique du fichier cliqué (affichée sur la ligne « Détection automatique »). */
  let autoKindText = $derived(
    !isBatchMode && menu && kindEligible.length === 1
      ? MEDIA_KIND_LABELS[detectContentKindAuto(kindEligible[0])]
      : "",
  );

  /** Animation (hors animé japonais) : même logique que le type, sur les mêmes fichiers. */
  let allAutoAnim = $derived(kindEligible.every((f) => typeof f.animation_override !== "boolean"));
  let sharedForcedAnim = $derived.by<boolean | null>(() => {
    if (kindEligible.length === 0) return null;
    const first = kindEligible[0].animation_override;
    return typeof first === "boolean" && kindEligible.every((f) => f.animation_override === first) ? first : null;
  });
  let autoAnimText = $derived(
    !isBatchMode && menu && kindEligible.length === 1
      ? detectAnimationAuto(kindEligible[0]) ? "Animation" : "Prise de vue réelle"
      : "",
  );

  function chooseAnimation(value: boolean | null) {
    if (!menu || !canChooseKind) return;
    const paths = kindEligible.map((f) => f.path);
    const { changed, presetChanged } = encoder.setAnimation(paths, value);
    const n = paths.length;
    const plural = n > 1 ? "s" : "";
    onclose();
    if (changed === 0) {
      encoder.log("Animation : déjà appliqué", "info");
      return;
    }
    encoder.log(
      value === null
        ? `Détection automatique de l'animation rétablie sur ${n} fichier${plural}`
        : `${value ? "Animation" : "Prise de vue réelle"} appliqué à ${n} fichier${plural}`,
      "success",
    );
    if (presetChanged > 0) {
      encoder.log(
        `  Règles automatiques rejouées : préréglage mis à jour sur ${presetChanged} fichier${presetChanged > 1 ? "s" : ""}`,
        "info",
      );
    }
  }

  function chooseKind(kind: MediaKind | null) {
    if (!menu || !canChooseKind) return;
    const paths = kindEligible.map((f) => f.path);
    const { changed, presetChanged } = encoder.setContentKind(paths, kind);
    const n = paths.length;
    const plural = n > 1 ? "s" : "";
    onclose();
    if (changed === 0) {
      encoder.log(
        kind
          ? `Type « ${MEDIA_KIND_LABELS[kind]} » déjà appliqué`
          : "Déjà en détection automatique",
        "info",
      );
      return;
    }
    encoder.log(
      kind
        ? `Type de contenu « ${MEDIA_KIND_LABELS[kind]} » appliqué à ${n} fichier${plural}`
        : `Détection automatique du type rétablie sur ${n} fichier${plural}`,
      "success",
    );
    if (presetChanged > 0) {
      encoder.log(
        `  Règles automatiques rejouées : préréglage mis à jour sur ${presetChanged} fichier${presetChanged > 1 ? "s" : ""}`,
        "info",
      );
    }
  }
</script>

{#if menu}
  <!-- Backdrop invisible -->
  <div
    class="fixed inset-0 z-[9960]"
    role="presentation"
    onclick={onclose}
    oncontextmenu={(e) => { e.preventDefault(); onclose(); }}
  ></div>

  <!-- Menu -->
  <div
    bind:this={menuEl}
    class="ctx-menu fixed z-[9961] flex flex-col"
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
    <!-- Commande FFmpeg -->
    <button
      type="button"
      class="ctx-item"
      role="menuitem"
      tabindex="-1"
      disabled={["pending", "analysing", "error"].includes(menu.file.status)}
      title="Affiche la commande FFmpeg correspondant aux réglages actuels"
      onclick={() => { onffmpeg(menu!.file, menu!.x, menu!.y + 8); onclose(); }}
    >
      <Terminal class="w-3.5 h-3.5 shrink-0" />
      Commande FFmpeg
      <ShortcutKbd id="file-ffmpeg" />
    </button>

    <!-- Pistes : ordre, titres, drapeaux défaut / forcé (correction manuelle, par fichier).
         Masqué dès que le fichier n'est plus prêt : il n'y a plus rien à y régler. -->
    {#if menu.file.status === "ready" && menu.file.streams?.length}
      <button
        type="button"
        class="ctx-item"
        role="menuitem"
        tabindex="-1"
        title="Réordonner les pistes, corriger les titres, basculer « défaut » et « forcé » pour ce fichier"
        onclick={() => { ontracks(menu!.file); onclose(); }}
      >
        <ListOrdered class="w-3.5 h-3.5 shrink-0" />
        Organiser les pistes…
      </button>
    {/if}


      <div class="ctx-sep"></div>

    <!-- ── Ajouter un sous-titre externe (.srt / .ass) ── -->
    <button
      type="button"
      class="ctx-item"
      role="menuitem"
      tabindex="-1"
      disabled={encoder.encoding || isBatchMode}
      title={encoder.encoding
        ? "Indisponible pendant un encodage"
        : isBatchMode
          ? "Disponible pour un seul fichier à la fois (désélectionnez les autres)"
          : "Ajouter un fichier .srt / .ass à ce fichier"}
      onclick={() => addSub(menu!.file)}
    >
      <FilePlus2 class="w-3.5 h-3.5 shrink-0" />
      Ajouter un sous-titre…
      {#if menu.file.external_subs?.length > 0}
        <span class="ctx-ext-sub-count" title="Sous-titres externes ajoutés">{menu.file.external_subs.length}</span>
      {/if}
    </button>

    <!-- ── Extraire les sous-titres ── -->
    {#if menu.file.sub_langs.length > 0 && !encoder.encoding}
      <button
        type="button"
        class="ctx-item"
        role="menuitem"
        tabindex="-1"
        onclick={extractSubs}
      >
        {#if encoder.extractingSubs}
          <l-ring-2 size="14" stroke="2" color="var(--color-accent)" speed="0.8"></l-ring-2>
        {:else}
          <FileDown class="w-3.5 h-3.5 shrink-0" />
        {/if}
        {encoder.extractingSubs
          ? "Extraction en cours…"
          : extractTargets.length > 1
            ? `Extraire les sous-titres (${extractTargets.length} fichiers)…`
            : "Extraire les sous-titres…"}
        <ShortcutKbd id="extract-subs" />
        <span class="ctx-extract-fmt">{encoder.subExtractFormat.toUpperCase()}</span>
      </button>
    {/if}


      <div class="ctx-sep"></div>

    <!-- Recalculer le nom (re-nettoyage avec les groupes actuels) -->
    <button
      type="button"
      class="ctx-item"
      role="menuitem"
      tabindex="-1"
      disabled={!isBatchMode && !menu.file.cleaned}
      title="Relance le nettoyage du nom d'origine avec les groupes de release actuels"
      onclick={recomputeNames}
    >
      <RefreshCw class="w-3.5 h-3.5 shrink-0" />
      Recalculer {isBatchMode ? `les noms (${encoder.selectedForEncoding.size})` : "le nom"}
    </button>

    <!-- Ordre de la file : les deux actions côte à côte pour gagner une ligne -->
    <div class="ctx-row">
      <button
        type="button"
        class="ctx-item"
        role="menuitem"
        tabindex="-1"
        disabled={!canMoveFirst(menu.file)}
        title="Mettre ce fichier en premier dans la file"
        onclick={() => { onmovefirst(menu!.file); onclose(); }}
      >
        <ArrowUpToLine class="w-3.5 h-3.5 shrink-0" />
        En premier
      </button>
      <button
        type="button"
        class="ctx-item"
        role="menuitem"
        tabindex="-1"
        disabled={!canMoveLast(menu.file)}
        title="Mettre ce fichier en dernier dans la file"
        onclick={() => { onmovelast(menu!.file); onclose(); }}
      >
        <ArrowDownToLine class="w-3.5 h-3.5 shrink-0" />
        En dernier
      </button>
    </div>

    {/if}

    {#if submenu === "preset"}
              {#if isBatchMode}
          <div class="ctx-batch-notice">
            <span>⚠ S'appliquera aux {presetEligible.length} fichiers sélectionnés</span>
          </div>
        {/if}

        <!-- Réglages globaux : retire le préréglage propre au fichier -->
        <button
          type="button"
          class="ctx-preset-row {sharedPresetId === null ? 'ctx-preset-row--on' : ''}"
          role="menuitemradio"
          aria-checked={sharedPresetId === null}
          tabindex="-1"
          onclick={() => choosePreset(null)}
        >
          <span class="ctx-preset-check" aria-hidden="true">
            {#if sharedPresetId === null}<CircleCheck class="w-3 h-3" />{/if}
          </span>
          <span class="ctx-preset-icon" aria-hidden="true"></span>
          <span class="ctx-preset-name">Réglages globaux</span>
          <span class="ctx-preset-meta">{globalPresetLabel}</span>
        </button>

        {#each encodePresets as p (p.id)}
          <button
            type="button"
            class="ctx-preset-row {sharedPresetId === p.id ? 'ctx-preset-row--on' : ''}"
            role="menuitemradio"
            aria-checked={sharedPresetId === p.id}
            tabindex="-1"
            title={p.description ?? ""}
            onclick={() => choosePreset(p.id)}
          >
            <span class="ctx-preset-check" aria-hidden="true">
              {#if sharedPresetId === p.id}<CircleCheck class="w-3 h-3" />{/if}
            </span>
            <span class="ctx-preset-icon" aria-hidden="true">
              {#if presetIconByKey(p.icon)}
                {@const PIcon = presetIconByKey(p.icon)!.component}
                <PIcon class="w-3 h-3" />
              {/if}
            </span>
            <span class="ctx-preset-name">{p.label}</span>
            <span class="ctx-preset-meta">{presetSummary(p)}</span>
          </button>
        {/each}
      
    {/if}

    {#if submenu === "kind"}
      {#if isBatchMode}
        <div class="ctx-batch-notice">
          <span>⚠ S'appliquera aux {kindEligible.length} fichiers sélectionnés</span>
        </div>
      {/if}

      <!-- Détection automatique : retire la correction manuelle -->
      <button
        type="button"
        class="ctx-preset-row {allAutoKind ? 'ctx-preset-row--on' : ''}"
        role="menuitemradio"
        aria-checked={allAutoKind}
        tabindex="-1"
        title="Laisse l'application deviner le type d'après les pistes, le nom et la durée"
        onclick={() => chooseKind(null)}
      >
        <span class="ctx-preset-check" aria-hidden="true">
          {#if allAutoKind}<CircleCheck class="w-3 h-3" />{/if}
        </span>
        <span class="ctx-preset-name">Détection automatique</span>
        <span class="ctx-preset-meta">{autoKindText}</span>
      </button>

      {#each MEDIA_KINDS as k (k)}
        <button
          type="button"
          class="ctx-preset-row {sharedForcedKind === k ? 'ctx-preset-row--on' : ''}"
          role="menuitemradio"
          aria-checked={sharedForcedKind === k}
          tabindex="-1"
          onclick={() => chooseKind(k)}
        >
          <span class="ctx-preset-check" aria-hidden="true">
            {#if sharedForcedKind === k}<CircleCheck class="w-3 h-3" />{/if}
          </span>
          <span class="ctx-preset-name">{MEDIA_KIND_LABELS[k]}</span>
        </button>
      {/each}

      <!-- Animation (hors animé japonais) : choisit le profil « film / série d'animation » -->
      <div class="ctx-sep"></div>
      <span class="ctx-lang-label" title="Animation occidentale ou autre : sert au profil de préréglage, pas au nommage">
        Animation (hors animé)
      </span>

      <button
        type="button"
        class="ctx-preset-row {allAutoAnim ? 'ctx-preset-row--on' : ''}"
        role="menuitemradio"
        aria-checked={allAutoAnim}
        tabindex="-1"
        title="Détecte l'animation d'après le nom du fichier et ses dossiers"
        onclick={() => chooseAnimation(null)}
      >
        <span class="ctx-preset-check" aria-hidden="true">
          {#if allAutoAnim}<CircleCheck class="w-3 h-3" />{/if}
        </span>
        <span class="ctx-preset-name">Détection automatique</span>
        <span class="ctx-preset-meta">{autoAnimText}</span>
      </button>
      <div class="ctx-preset-pair">
        {#each [true, false] as v (v)}
          <button
            type="button"
            class="ctx-preset-row {sharedForcedAnim === v ? 'ctx-preset-row--on' : ''}"
            role="menuitemradio"
            aria-checked={sharedForcedAnim === v}
            tabindex="-1"
            onclick={() => chooseAnimation(v)}
          >
            <span class="ctx-preset-check" aria-hidden="true">
              {#if sharedForcedAnim === v}<CircleCheck class="w-3 h-3" />{/if}
            </span>
            <span class="ctx-preset-name">{v ? "Animation" : "Prise de vue réelle"}</span>
          </button>
        {/each}
      </div>
    {/if}

    {#if submenu === "lang"}
      {@const effAudio = effectiveLangs(menu.file, "audio")}
      {@const effSubs  = effectiveLangs(menu.file, "subtitle")}
      
        {#if isBatchMode}
          <div class="ctx-batch-notice">
            <span>⚠ S'appliquera aux {encoder.selectedForEncoding.size} fichiers sélectionnés</span>
          </div>
        {/if}

        {#if effAudio.length > 0}
          <div class="ctx-lang-group ctx-lang-group--inline">
            <span class="ctx-lang-label" title="Audio" aria-label="Audio">
              <Headphones class="w-3.5 h-3.5 opacity-70" />
            </span>
            <div class="ctx-lang-chips">
              {#each effAudio as lang}
                {@const on = ctxAudio.has(lang)}
                <button
                  type="button"
                  class="ctx-chip {on ? 'ctx-chip--audio-on' : ''}"
                  onclick={() => toggleAudio(lang)}
                  aria-pressed={on}
                  title={lang}
                >
                  {#if on}<CircleCheck class="w-2.5 h-2.5 shrink-0" />{/if}
                  {lang.toUpperCase()}
                </button>
              {/each}
            </div>
          </div>
        {/if}

        {#if effSubs.length > 0}
          <div class="ctx-lang-group ctx-lang-group--inline">
            <span class="ctx-lang-label" title="Sous-titres" aria-label="Sous-titres">
              <MessageSquare class="w-3.5 h-3.5 opacity-70" />
            </span>
            <div class="ctx-lang-chips">
              {#each effSubs as lang}
                {@const on = ctxSubs.has(lang)}
                <button
                  type="button"
                  class="ctx-chip {on ? 'ctx-chip--sub-on' : ''}"
                  onclick={() => toggleSub(lang)}
                  aria-pressed={on}
                  title={lang}
                >
                  {#if on}<CircleCheck class="w-2.5 h-2.5 shrink-0" />{/if}
                  {lang.toUpperCase()}
                </button>
              {/each}
            </div>
          </div>
        {/if}

        {#if effAudio.length === 0 && effSubs.length === 0}
          <p class="ctx-lang-empty">Aucune piste détectée</p>
        {/if}

        <!-- Pistes externes : liste, langue et décalage de synchro (l'ajout se fait depuis le menu principal) -->
        {#if menu.file.external_subs?.length > 0}
          <div class="ctx-lang-group">
            <span class="ctx-lang-label">
              <FilePlus2 class="w-3 h-3 opacity-60" />
              Sous-titres externes ({menu.file.external_subs?.length ?? 0})
            </span>
            <div class="ctx-ext-tracks">
              {#each menu.file.external_subs as ext}
                {@const extSE  = extractSE(ext.path)}
                {@const fileSEclean = menu.file.cleaned?.season_episode ?? ""}
                {@const seMatch = !fileSEclean || extSE.toUpperCase() === fileSEclean.toUpperCase()}
                <div class="ctx-ext-track-row">
                  <span class="ctx-ext-track-codec">{ext.codec === "ass" ? "ASS" : "SRT"}</span>
                  {#if extSE}
                    <span class="se-badge" class:se-badge--mismatch={!seMatch} title={seMatch ? "" : `Épisode vidéo : ${fileSEclean}`}>
                      {extSE}
                    </span>
                  {/if}
                  <span class="ctx-ext-track-name" title={ext.path}>
                    {ext.path.split(/[\\/]/).pop()}
                  </span>
                  <select
                    class="ctx-ext-track-lang"
                    value={ext.language}
                    onchange={async (e) => {
                      const { filesStore } = await import("$lib/stores/files/files.store.svelte");
                      const lang = (e.target as HTMLSelectElement).value;
                      filesStore.updateExternalSubLang(menu!.file.path, ext.path, lang);
                      if (!ext.title || LANG_NAMES[ext.language] === ext.title) {
                        if (typeof filesStore.updateExternalSubTitle === "function") {
                          filesStore.updateExternalSubTitle(menu!.file.path, ext.path, LANG_NAMES[lang] ?? "");
                        }
                      }
                    }}
                  >
                    {#each ASSIGNABLE_LANGS as [code]}
                      <option value={code}>{code.toUpperCase()}</option>
                    {/each}
                  </select>
                  <input
                    type="number"
                    class="ctx-ext-track-offset"
                    step="0.1"
                    min="-600"
                    max="600"
                    placeholder="0"
                    title="Décalage de synchronisation en secondes (positif = sous-titres plus tard, négatif = plus tôt)"
                    aria-label="Décalage en secondes"
                    value={(ext.offset_ms ?? 0) / 1000}
                    onchange={async (e) => {
                      const { filesStore } = await import("$lib/stores/files/files.store.svelte");
                      const input = e.target as HTMLInputElement;
                      // Champ vidé / invalide → 0 ; plage bornée à ±10 min.
                      const ms = secondsToOffsetMs(input.valueAsNumber);
                      filesStore.updateExternalSubOffset(menu!.file.path, ext.path, ms);
                      input.value = String(ms / 1000);
                    }}
                  />
                  <button
                    type="button"
                    class="ctx-ext-track-remove"
                    title="Supprimer cette piste"
                    onclick={async () => {
                      const { filesStore } = await import("$lib/stores/files/files.store.svelte");
                      filesStore.removeExternalSub(menu!.file.path, ext.path);
                    }}
                  >
                    <Trash2 class="w-3 h-3" />
                  </button>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        <!-- Actions -->
        <div class="ctx-lang-actions">
          {#if hasOverride || isBatchMode}
            <button
              type="button"
              class="ctx-action-btn ctx-action-btn--reset"
              title={isBatchMode ? `Reset les ${encoder.selectedForEncoding.size} fichiers sélectionnés` : "Reset ce fichier"}
              onclick={() => {
                if (isBatchMode) {
                  for (const path of encoder.selectedForEncoding) {
                    encoder.clearFileLangSel(path);
                  }
                  encoder.log(`Pistes réinitialisées sur ${encoder.selectedForEncoding.size} fichiers`, "info");
                } else {
                  encoder.clearFileLangSel(menu!.file.path);
                }
                onclose();
              }}
            >
              <RotateCcw class="w-3 h-3" /> Reset{isBatchMode ? ` (${encoder.selectedForEncoding.size})` : ""}
            </button>
          {/if}
          <button
            type="button"
            class="ctx-action-btn ctx-action-btn--apply ml-auto"
            onclick={applyLang}
          >
            <CircleCheck class="w-3 h-3" /> {isBatchMode ? `Appliquer (${encoder.selectedForEncoding.size})` : "Appliquer"}
          </button>
        </div>
      
    {/if}

      {#if submenu === "und"}
        {@const undAudio = menu.file.streams.filter((s: StreamInfo) => s.codec_type === "audio"    && s.language === "und")}
        {@const undSubs  = menu.file.streams.filter((s: StreamInfo) => s.codec_type === "subtitle" && s.language === "und")}
        
          {#if undAudio.length > 0}
            <div class="ctx-lang-group">
              <span class="ctx-lang-label"><Headphones class="w-3 h-3 opacity-60" /> Audio</span>
              {#each undAudio as stream}
                {@const assigned = ctxUndAudioOverrides[stream.index]}
                <div class="ctx-und-row">
                  <span class="ctx-und-name" title={stream.title || ""}>{undTrackLabel(stream, undAudio)}</span>
                  <select
                    class="ctx-und-select {assigned ? 'ctx-und-select--on' : ''}"
                    value={assigned ?? ""}
                    onchange={(e) => {
                      ctxUndAudioOverrides = { ...ctxUndAudioOverrides, [stream.index]: (e.target as HTMLSelectElement).value };
                    }}
                  >
                    <option value="">— non assignée</option>
                    {#each ASSIGNABLE_LANGS as [code, name]}
                      <option value={code}>{name} ({code.toUpperCase()})</option>
                    {/each}
                  </select>
                </div>
              {/each}
            </div>
          {/if}

          {#if undSubs.length > 0}
            <div class="ctx-lang-group">
              <span class="ctx-lang-label"><MessageSquare class="w-3 h-3 opacity-60" /> Sous-titres</span>
              {#each undSubs as stream}
                {@const assigned = ctxUndSubOverrides[stream.index]}
                <div class="ctx-und-row">
                  <span class="ctx-und-name" title={stream.title || ""}>{undTrackLabel(stream, undSubs)}</span>
                  <select
                    class="ctx-und-select {assigned ? 'ctx-und-select--on' : ''}"
                    value={assigned ?? ""}
                    onchange={(e) => {
                      ctxUndSubOverrides = { ...ctxUndSubOverrides, [stream.index]: (e.target as HTMLSelectElement).value };
                    }}
                  >
                    <option value="">— non assignée</option>
                    {#each ASSIGNABLE_LANGS as [code, name]}
                      <option value={code}>{name} ({code.toUpperCase()})</option>
                    {/each}
                  </select>
                </div>
              {/each}
            </div>
          {/if}

          <div class="ctx-lang-actions">
            <button type="button" class="ctx-action-btn ctx-action-btn--apply ml-auto" onclick={applyLang}>
              <CircleCheck class="w-3 h-3" /> Appliquer
            </button>
          </div>
        
      {/if}
    </div>
  {/if}
{/if}

<style>
  /* ── Menu principal ───────────────────────────────────────────────── */
  .ctx-menu {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    min-width: 200px;
    max-width: 290px;
    /* Ne dépasse jamais l'écran : défile si le contenu (sous-menus ouverts) est trop haut. */
    max-height: calc(100vh - 12px);
    max-height: calc(100dvh - 12px);
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
    animation: ctx-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) both;
    transform-origin: top left;
  }
  /* Les enfants ne se compressent pas : c'est le menu qui défile. */
  .ctx-menu > :global(*) { flex-shrink: 0; }
  @keyframes ctx-in {
    from { opacity: 0; transform: scale(0.93) translateY(-4px); }
    to   { opacity: 1; transform: scale(1)    translateY(0); }
  }

  .ctx-filename {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    overflow: hidden;
  }
  .ctx-kind-row { padding: 0 12px 5px; display: flex; align-items: center; gap: 6px; }
  .ctx-kind-row .ctx-badge { margin-left: 0; }
  .kind-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid transparent;
    cursor: help;
  }
  .kind-pill--anime {
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
  .kind-pill--series {
    color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 30%, transparent);
  }
  .kind-pill--movie {
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-warning) 30%, transparent);
  }
  .ctx-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 12px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    background: transparent;
    border: none;
    color: var(--color-text);
    cursor: pointer;
    text-align: left;
    width: 100%;
    transition: background calc(0.08s * var(--motion-scale, 1)), color calc(0.08s * var(--motion-scale, 1));
  }
  .ctx-item:hover:not(:disabled),
  .ctx-item:focus { background: var(--color-panel2); color: var(--color-accent); outline: none; }
  .ctx-item:disabled { opacity: 0.4; cursor: not-allowed; }
  .ctx-item--section { font-weight: 500; }
  .ctx-row { display: flex; }
  .ctx-row .ctx-item { flex: 1 1 0; min-width: 0; width: auto; white-space: nowrap; }
  .ctx-item--danger  { color: var(--color-danger); }
  .ctx-item--danger:hover {
    background: color-mix(in srgb, var(--color-danger) 10%, var(--color-panel2));
    color: var(--color-danger);
  }
  .ctx-item--danger:disabled { opacity: 0.35; cursor: not-allowed; }

  .ctx-sep {
    height: 1px;
    background: var(--color-border);
    margin: 3px 0;
    opacity: 0.6;
  }
  .ctx-badge {
    margin-left: auto;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 1px 5px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    color: var(--color-accent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, var(--color-border));
    flex-shrink: 0;
  }

  /* ── Sous-menu latéral ───────────────────────────────────────────── */
  .ctx-fly {
    position: fixed;
    z-index: 9962;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 264px;
    max-width: calc(100vw - 12px);
    max-height: calc(100vh - 12px);
    max-height: calc(100dvh - 12px);
    padding: 8px 10px;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    outline: none;
    animation: ctx-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) both;
  }
  .ctx-fly > :global(*) { flex-shrink: 0; }
  /* Listes de choix (préréglage, type de contenu) : lignes serrées */
  .ctx-fly--list { gap: 1px; padding: 4px; }
  .ctx-fly--list :global(.ctx-sep) { margin: 3px 0; }
  .ctx-fly--list .ctx-lang-label { padding: 2px 6px 0; }
  .ctx-fly--list .ctx-batch-notice { margin-bottom: 3px; }
  .ctx-preset-pair { display: flex; gap: 1px; }
  .ctx-preset-pair .ctx-preset-row { flex: 1 1 0; min-width: 0; }
  .ctx-fly button:focus-visible,
  .ctx-fly select:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
  /* Entrée parente du sous-menu ouvert */
  .ctx-item--section[aria-expanded="true"] { background: var(--color-panel2); color: var(--color-accent); }
  .ctx-lang-group { display: flex; flex-direction: column; gap: 5px; }
  .ctx-lang-label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .ctx-lang-chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .ctx-lang-group--inline { flex-direction: row; align-items: flex-start; gap: 6px; }
  .ctx-lang-group--inline .ctx-lang-label { flex-shrink: 0; padding-top: 4px; }
  .ctx-lang-group--inline .ctx-lang-chips { flex: 1; min-width: 0; }
  .ctx-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    padding: 3px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    cursor: pointer;
    transition: all calc(0.1s * var(--motion-scale, 1));
    white-space: nowrap;
  }
  .ctx-chip:hover { border-color: var(--color-subtext); color: var(--color-text); }
  .ctx-chip--audio-on {
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
    color: var(--color-accent);
  }
  .ctx-chip--sub-on {
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 40%, transparent);
    color: var(--color-success);
  }
  .ctx-lang-empty {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.5;
    text-align: center;
    padding: 4px 0;
  }
  .ctx-lang-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-top: 4px;
    border-top: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent);
  }
  .ctx-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: all calc(0.1s * var(--motion-scale, 1));
  }
  .ctx-action-btn--reset:hover {
    border-color: var(--color-danger);
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 8%, transparent);
  }
  .ctx-action-btn--apply { background: var(--color-accent); border-color: var(--color-accent); color: var(--color-on-accent); }
  .ctx-action-btn--apply:hover { opacity: 0.85; }

  /* ── Pistes und ──────────────────────────────────────────────────── */
  .ctx-und-count {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    color: var(--color-accent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
  }
  .ctx-und-row { display: flex; align-items: center; gap: 6px; padding: 2px 0; }
  .ctx-und-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    min-width: 0;
  }
  .ctx-und-select {
    width: 124px;
    flex-shrink: 0;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    padding: 4px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    outline: none;
    cursor: pointer;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
    appearance: auto;
  }
  .ctx-und-select:focus, .ctx-und-select:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .ctx-und-select--on {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface));
  }

  /* ── Pistes externes ─────────────────────────────────────────────── */
  .ctx-ext-tracks { display: flex; flex-direction: column; gap: 4px; }
  .ctx-ext-track-row { display: flex; align-items: center; gap: 4px; padding: 3px 0; }
  .ctx-ext-track-codec {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 1px 5px;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 30%, transparent);
    color: var(--color-success);
    flex-shrink: 0;
  }
  .ctx-ext-track-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    min-width: 0;
  }
  .ctx-ext-track-lang {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    padding: 1px 3px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext2);
    cursor: pointer;
    flex-shrink: 0;
    outline: none;
    appearance: auto;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
    max-width: 52px;
  }
  .ctx-ext-track-lang:hover, .ctx-ext-track-lang:focus { border-color: var(--color-accent); color: var(--color-text); }
  .ctx-ext-track-offset {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    width: 46px;
    padding: 1px 3px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext2);
    flex-shrink: 0;
    outline: none;
    text-align: right;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .ctx-ext-track-offset:hover, .ctx-ext-track-offset:focus { border-color: var(--color-accent); color: var(--color-text); }
  .ctx-ext-track-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    flex-shrink: 0;
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
  }
  .ctx-ext-track-remove:hover {
    background: color-mix(in srgb, var(--color-danger) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-danger) 30%, transparent);
    color: var(--color-danger);
  }

  /* ── Badges SE ───────────────────────────────────────────────────── */
  .se-badge {
    display: inline-block;
    margin-left: 5px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 1px 4px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-subtext) 10%, transparent);
    color: var(--color-subtext);
    border: 1px solid color-mix(in srgb, var(--color-subtext) 20%, var(--color-border));
    vertical-align: middle;
    flex-shrink: 0;
    letter-spacing: 0.02em;
  }
  .se-badge--mismatch {
    background: color-mix(in srgb, var(--color-warning) 12%, transparent);
    color: var(--color-warning);
    border-color: color-mix(in srgb, var(--color-warning) 30%, var(--color-border));
  }

  /* ── Badges extraction / sous-titres externes ────────────────────── */
  .ctx-extract-fmt {
    margin-left: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 1px 5px;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 25%, transparent);
    color: var(--color-success);
  }
  .ctx-ext-sub-count {
    margin-left: auto;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 1px 5px;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    color: var(--color-accent);
  }

  /* ── Préréglage d'encodage ───────────────────────────────────────── */
  .ctx-preset-current {
    margin-left: auto;
    max-width: 110px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    color: var(--color-subtext2);
  }
  .ctx-preset-current--own { color: var(--color-accent); }
  .ctx-preset-row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 3px 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    text-align: left;
    cursor: pointer;
    transition: background calc(0.08s * var(--motion-scale, 1)), border-color calc(0.08s * var(--motion-scale, 1));
  }
  .ctx-preset-row:hover,
  .ctx-preset-row:focus {
    background: var(--color-panel2);
    outline: none;
  }
  .ctx-preset-row:focus-visible { border-color: var(--color-accent); }
  .ctx-preset-row--on {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 28%, transparent);
  }
  .ctx-preset-check {
    display: inline-flex;
    width: 12px;
    flex-shrink: 0;
    color: var(--color-accent);
  }
  /* Emplacement fixe : les noms restent alignés que le préréglage ait une icône ou non. */
  .ctx-preset-icon {
    display: inline-flex;
    width: 12px;
    flex-shrink: 0;
    color: var(--color-subtext);
  }
  .ctx-preset-row--on .ctx-preset-icon { color: var(--color-accent); }
  .ctx-preset-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ctx-preset-meta {
    flex-shrink: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }

  /* ── Bandeau sélection batch ─────────────────────────────────────── */
  .ctx-batch-notice {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 8px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 30%, transparent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    color: var(--color-warning);
    line-height: 1.3;
  }
</style>