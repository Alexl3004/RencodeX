// ─────────────────────────────────────────────────────────────────────────────
// onboarding.svelte.ts — assistant de premier lancement, en 6 étapes (5 pour des vidéos personnelles) :
//   Votre PC · Vos vidéos · Qualité · Langues · Apparence · C'est prêt.
//
// Réutilise les briques existantes (aucune commande backend nouvelle) :
//  - FFmpeg            → store `ffmpegSetup` (détection, téléchargement SHA-256, localisation) ;
//  - carte graphique   → `encoderTest` (le test de Paramètres › Matériel) ;
//  - nom et format     → `nameModels.pick` et `encoder.setContainer` ;
//  - préréglage        → `prefs.setDefaultPreset` + `encoder.applyPreset` ;
//  - langues           → `prefs.setDefaultAudioLangs` / `prefs.setDefaultSubLangs` ;
//  - apparence         → `theme` (aperçu en direct).
//
// Première ouverture : quitter en cours de route garde les étapes déjà faites (« Terminer maintenant »). Rouvert depuis
// Aide : rien n'est enregistré avant la fin, sauf l'installation de FFmpeg (action explicite).
// Il s'ouvre une seule fois, sur une installation vierge ; il se rouvre depuis Aide › Assistant de configuration.
// La logique pure est dans `onboardingModel.ts`.
// ─────────────────────────────────────────────────────────────────────────────

import { COMPATIBLE_PRESET_ID } from "../prefs/builtinPresets";
import { personalDefault } from "../files/personalDefault.svelte";
import { spoilerGuard } from "./spoilerGuard.svelte";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { encoder } from "#lib/stores/encoder.svelte";
import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
import { theme, DARK_COMBOS, type ThemeCombo, type ThemeMode } from "#lib/stores/appearance/theme.svelte";
import { failureCause } from "#lib/stores/encoding/nvencPreflight";
import { langName } from "#lib/stores/naming";
import { encoderTest } from "./encoderTest.svelte";
import { ffmpegSetup } from "./ffmpegSetup.svelte";
import { nameModels } from "./nameModels.svelte";
import { notice } from "./notice.svelte";
import { tips } from "./tips.svelte";
import { tour } from "./tour.svelte";
import {
  DEFAULT_AUDIO_LANGS, DEFAULT_SUB_LANGS, KIND_SETTINGS, STEP_LABELS,
  detectKind, folderTitle, furthest, gpuView, isReached, keptChoices, langsToSave, neighbour, readLangs, stepsFor, summarize, toggleLang,
  type GpuCodecState, type GpuView, type LangMode, type OnboardingStepId, type SummaryRow, type VideoKind,
} from "./onboardingModel";

const DONE_KEY = "rencodeX:onboardingDone";
const LEGACY_KEYS = ["rencodeX:activePresetId", "rencodeX:defaultEncodePresetId"];

/** Libellés du mode d'affichage dans l'assistant. */
export const MODE_OPTIONS: readonly { id: ThemeMode; label: string }[] = [
  { id: "dark", label: "Sombre" },
  { id: "light", label: "Clair" },
  { id: "system", label: "Comme Windows" },
];

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* stockage indisponible */ }
}
const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));

/** Palette correspondant aux couleurs courantes (sinon `""` : thème personnalisé). */
function currentComboId(): string {
  const hit = DARK_COMBOS.find(
    (c) => c.bg.toLowerCase() === theme.backgroundColor.toLowerCase() && c.accent.toLowerCase() === theme.accent.toLowerCase(),
  );
  return hit?.id ?? "";
}

function createOnboarding() {
  let visible = $state(false);
  /** Rouvert par l'utilisateur : ses réglages sont repris et présélectionnés. */
  let reopened = $state(false);
  let step = $state<OnboardingStepId>("pc");
  let reached = $state<OnboardingStepId>("pc");

  let kind = $state<VideoKind>("library");
  let initialKind = $state<VideoKind>("library");
  /** Dossier choisi ici : `undefined` = inchangé, `null` = revenir à Téléchargements. */
  let dirChoice = $state<string | null | undefined>(undefined);
  let downloadsDir = $state<string | null>(null);
  let dirError = $state<string | null>(null);
  let presetId = $state("");
  let initialPresetId = "";
  let langMode = $state<LangMode>("mine");
  let audioLangs = $state<string[]>([...DEFAULT_AUDIO_LANGS]);
  let subLangs = $state<string[]>([...DEFAULT_SUB_LANGS]);
  let comboId = $state("");
  /** Apparence à l'ouverture, rétablie si l'on ferme sans terminer. */
  let initialTheme: { combo: ThemeCombo; mode: ThemeMode } | null = null;
  /** FFmpeg avec lequel la carte a été testée (`ffmpegSetup.appliedSeq`) : un autre FFmpeg la fait retester. */
  let testedSeq = -1;

  function begin(manual: boolean) {
    reopened = manual;
    step = reached = "pc";
    kind = initialKind = detectKind(prefs.namingTemplates, prefs.container, prefs.defaultAudioLangs, prefs.defaultSubLangs);
    dirChoice = undefined;
    dirError = null;
    presetId = initialPresetId = prefs.defaultPresetId;
    const l = readLangs(prefs.defaultAudioLangs, prefs.defaultSubLangs);
    // Vidéos personnelles : tout est gardé d'office. Si l'on change de type, l'étape Langues part des valeurs proposées.
    langMode = kind === "personal" ? "mine" : l.mode;
    audioLangs = l.audio;
    subLangs = l.subs;
    comboId = currentComboId();
    initialTheme = { combo: { id: "_initial", label: "", bg: theme.backgroundColor, accent: theme.accent, dark: true }, mode: theme.mode };
    visible = true;
    void invoke<string>("get_default_output_dir").then((d) => { downloadsDir = d || null; }).catch(() => { /* le chemin suffit */ });
  }

  /**
   * Au démarrage : ouvre l'assistant sur une installation vierge. Retourne `true` s'il s'ouvre
   * (l'appelant évite alors d'ouvrir en plus la fenêtre FFmpeg autonome).
   */
  async function maybeStart(): Promise<boolean> {
    if (read(DONE_KEY)) return false;
    const existingUser = LEGACY_KEYS.some((k) => read(k) !== null) || !!encoder.defaultOutputDir;
    if (existingUser) { write(DONE_KEY, "1"); return false; }
    await ffmpegSetup.refresh();
    begin(false);
    return true;
  }

  /** Réouverture manuelle (Aide › Assistant de configuration, Paramètres › À propos). */
  async function reopen(): Promise<void> {
    await ffmpegSetup.refresh();
    begin(true);
  }

  async function saveOutputDir(): Promise<void> {
    if (dirChoice === null) {
      await encoder.setDefaultOutputDir(null);
      await encoder.resetOutputDirToDefault();
    } else if (dirChoice) {
      await encoder.setDefaultOutputDir(dirChoice);
      encoder.outputDir = dirChoice;
    } else if (!reopened && !encoder.defaultOutputDir && encoder.outputDir) {
      // Dossier gardé tel quel (Téléchargements) : enregistré comme « Défaut », pour qu'il apparaisse dans
      // Encodage › Sortie comme le dossier choisi, et non comme un simple repli.
      await encoder.setDefaultOutputDir(encoder.outputDir);
    }
  }

  type Kept = ReturnType<typeof keptChoices>;
  function apply(keep: Kept = { videos: true, preset: true, langs: true, look: true }) {
    // Le préréglage d'abord : s'il embarque un nom, un format ou des langues, les choix faits ici passent après.
    // Rouvert sans en changer : ne pas le réappliquer, il effacerait des réglages modifiés depuis.
    if (keep.preset && presetId && (!reopened || presetId !== initialPresetId)) {
      prefs.setDefaultPreset(presetId);
      encoder.applyPreset(presetId);
    }
    const langs = langsToSave(kind, langMode, audioLangs, subLangs);
    if (keep.langs) {
      prefs.setDefaultAudioLangs(langs.audio);
      prefs.setDefaultSubLangs(langs.subs);
    }
    if (!keep.videos) return;
    if (kind !== "current") {
      nameModels.pick(KIND_SETTINGS[kind].templateId);
      encoder.setContainer(KIND_SETTINGS[kind].container);
      // « Compatible partout » n'a de sens qu'en MP4 : son format passe après celui du type de vidéos.
      if (keep.preset && presetId === COMPATIBLE_PRESET_ID) encoder.applyPreset(presetId);
      const personal = kind === "personal";
      if (personalDefault.on !== personal) {
        personalDefault.set(personal);
        spoilerGuard.setAll(!personal); // rien à cacher dans ses propres vidéos ; l'image floue les faisait croire abîmées
      }
    }
    void saveOutputDir();
  }

  function close(applyChoices: boolean, keep?: Kept) {
    if (applyChoices) apply(keep);
    if ((!applyChoices || keep?.look === false) && initialTheme) {
      theme.applyCombo(initialTheme.combo); // annule l'aperçu d'apparence
      theme.setMode(initialTheme.mode);
    }
    write(DONE_KEY, "1");
    visible = false;
    if (!reopened) tips.arm(); // nouvel utilisateur : les conseils l'attendent sur chaque écran, même s'il passe la visite
  }

  /** Première ouverture, au moins une étape de choix vue : quitter garde ces choix. */
  const keepsChoices = () => !reopened && isReached("videos", reached);
  /**
   * Quitte l'assistant (bouton, croix, Échap) ; il ne se rouvre plus tout seul. « Passer l'assistant » et « Fermer sans
   * rien changer » n'appliquent rien ; « Terminer maintenant » garde les étapes déjà faites.
   */
  function skip() {
    if (!keepsChoices()) { close(false); return; }
    close(true, keptChoices(reached, kind));
    notice.show("Vos choix sont enregistrés. Le reste garde les réglages d'origine.");
  }
  function finish() {
    close(true);
    notice.show("Réglages enregistrés");
  }
  /** Enregistre, puis ouvre le choix des fichiers (même chemin que Ctrl+O). */
  function addVideos() {
    close(true);
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "add-files" }));
  }
  function startTour() {
    close(true);
    tour.start();
  }

  function show(id: OnboardingStepId) {
    step = id;
    reached = furthest(reached, id);
  }
  const next = () => show(neighbour(stepsFor(kind), step, 1));
  const back = () => show(neighbour(stepsFor(kind), step, -1));
  /** Saut direct vers une étape déjà vue (barre d'étapes, « Modifier » du résumé). */
  function goTo(id: OnboardingStepId) { if (isReached(id, reached)) show(id); }
  function installFfmpeg() {
    show("pc");
    void ffmpegSetup.download();
  }

  // ── Carte graphique ──
  async function testGpu(): Promise<void> {
    if (encoder.encoding || encoderTest.testing) return;
    testedSeq = ffmpegSetup.appliedSeq;
    await encoderTest.testAll("");
  }
  /** Teste la carte une fois par FFmpeg ; un résultat déjà obtenu (Paramètres › Matériel) est repris. */
  function ensureGpuTest() {
    if (!ffmpegSetup.detection?.ready || testedSeq === ffmpegSetup.appliedSeq) return;
    if (testedSeq === -1 && encoderTest.results.hevc && encoderTest.results.h264) { testedSeq = ffmpegSetup.appliedSeq; return; }
    void testGpu();
  }
  function codecState(codec: "hevc" | "h264"): GpuCodecState {
    const r = encoderTest.results[codec];
    return { ok: r ? r.ok : null, cause: r ? (r.ok ? null : failureCause(r)) : encoderTest.errors[codec] };
  }
  function gpu(): GpuView {
    return gpuView({
      ffmpegReady: !!ffmpegSetup.detection?.ready, encoding: encoder.encoding, testing: encoderTest.testing !== null,
      hevc: codecState("hevc"), h264: codecState("h264"),
    });
  }

  // ── Dossier ──
  const outputDir = () => (dirChoice === null ? downloadsDir ?? "" : dirChoice ?? encoder.outputDir);
  async function chooseOutputDir(): Promise<void> {
    dirError = null;
    try {
      const selected = await openDialog({
        directory: true, multiple: false, title: "Dossier des vidéos terminées", defaultPath: outputDir() || undefined,
      });
      if (typeof selected === "string" && selected) dirChoice = selected;
    } catch (e) {
      dirError = errText(e);
    }
  }

  // ── Apparence (aperçu en direct) ──
  function pickCombo(c: ThemeCombo) {
    theme.applyCombo(c);
    comboId = c.id;
  }

  function summary(): SummaryRow[] {
    return summarize(
      {
        kind, container: prefs.container, outputDir: outputDir(),
        presetContainer: presetId === COMPATIBLE_PRESET_ID ? "mp4" : undefined,
        presetLabel: prefs.allEncodePresets().find((p) => p.id === presetId)?.label ?? null,
        langMode, audioLangs, subLangs,
        themeLabel: DARK_COMBOS.find((c) => c.id === comboId)?.label ?? "Personnalisé",
        modeLabel: (MODE_OPTIONS.find((m) => m.id === theme.mode)?.label ?? "").toLowerCase().replace("windows", "Windows"),
      },
      langName,
    );
  }

  return {
    get visible()     { return visible; },
    get reopened()    { return reopened; },
    get keepsChoices() { return keepsChoices(); },
    get step()        { return step; },
    get steps()       { return stepsFor(kind).map((id) => ({ id, label: STEP_LABELS[id], reached: isReached(id, reached) })); },
    get kind()        { return kind; },
    set kind(v: VideoKind) { kind = v; },
    /** « Garder mes réglages actuels » n'a de sens que si le nom ou le format en place ne sont ni l'un ni l'autre. */
    get offersCurrent() { return initialKind === "current"; },
    get presetId()    { return presetId; },
    set presetId(v: string) { presetId = v; },
    get outputDir()   { return outputDir(); },
    get outputTitle() { return folderTitle(outputDir(), downloadsDir); },
    get inDownloads() { return folderTitle(outputDir(), downloadsDir) === "Téléchargements"; },
    get dirError()    { return dirError; },
    get langMode()    { return langMode; },
    set langMode(v: LangMode) { langMode = v; },
    get audioLangs()  { return audioLangs; },
    get subLangs()    { return subLangs; },
    get comboId()     { return comboId; },
    get gpu()         { return gpu(); },
    maybeStart, reopen, skip, finish, addVideos, startTour,
    next, back, goTo, installFfmpeg,
    testGpu, ensureGpuTest,
    chooseOutputDir,
    keepDownloads() { dirError = null; dirChoice = null; },
    toggleAudio(code: string) { audioLangs = toggleLang(audioLangs, code); },
    toggleSub(code: string) { subLangs = toggleLang(subLangs, code); },
    resetLangs() { audioLangs = [...DEFAULT_AUDIO_LANGS]; subLangs = [...DEFAULT_SUB_LANGS]; },
    pickCombo,
    summary,
  };
}

export const onboarding = createOnboarding();
