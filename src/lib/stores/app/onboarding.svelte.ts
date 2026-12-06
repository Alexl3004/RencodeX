// ─────────────────────────────────────────────────────────────────────────────
// onboarding.svelte.ts — assistant de premier lancement en 7 étapes :
//   Bienvenue · FFmpeg · Dossier de sortie · Préréglage · Langues · Apparence · Terminé.
//
// Réutilise les briques existantes (aucune commande backend nouvelle) :
//  - FFmpeg          → store `ffmpegSetup` (détection, téléchargement SHA-256, localisation) ;
//  - dossier sortie  → `encoder.setDefaultOutputDir` ;
//  - préréglage      → `prefs.setDefaultPreset` + `encoder.applyPreset` ;
//  - langues         → `prefs.setDefaultAudioLangs` / `prefs.setDefaultSubLangs` ;
//  - apparence       → `theme.applyCombo` (aperçu en direct, annulé par « Passer »).
//
// Il s'ouvre une seule fois, sur une installation vierge. Un utilisateur existant (préréglage
// ou dossier de sortie déjà choisis) ne le voit jamais ; il reste rouvrable depuis
// Paramètres › FFmpeg. « Terminer » propose la visite guidée (`tour.svelte.ts`) par un message. La logique pure (étapes, langues, récapitulatif) est dans
// `onboardingModel.ts`.
// ─────────────────────────────────────────────────────────────────────────────

import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { encoder } from "#lib/stores/encoder.svelte";
import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
import { theme, DARK_COMBOS, type ThemeCombo } from "#lib/stores/appearance/theme.svelte";
import { langName } from "#lib/stores/naming";
import { ffmpegSetup } from "./ffmpegSetup.svelte";
import { tour } from "./tour.svelte";
import { notice } from "./notice.svelte";
import {
  ONBOARDING_STEP_COUNT, clampStep, isLastStep, progressPercent, stepId,
  toggleLang, moveLang, sanitizeLangs, summarize, LANG_PRESETS,
  DEFAULT_AUDIO_LANGS, DEFAULT_SUB_LANGS,
  type OnboardingStepId, type SummaryRow,
} from "./onboardingModel";

const DONE_KEY = "rencodeX:onboardingDone";
const LEGACY_KEYS = ["rencodeX:activePresetId", "rencodeX:defaultEncodePresetId"];


function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* stockage indisponible */ }
}

/** Palette correspondant aux couleurs courantes (sinon `""` : thème personnalisé). */
function currentComboId(): string {
  const all = [...DARK_COMBOS];
  const hit = all.find(
    (c) => c.dark === theme.dark
      && c.bg.toLowerCase() === theme.backgroundColor.toLowerCase()
      && c.accent.toLowerCase() === theme.accent.toLowerCase(),
  );
  return hit?.id ?? "";
}

function createOnboarding() {
  let visible    = $state(false);
  let step       = $state(0);
  let presetId   = $state<string>("");
  let dirError   = $state<string | null>(null);
  let audioLangs = $state<string[]>([...DEFAULT_AUDIO_LANGS]);
  let subLangs   = $state<string[]>([...DEFAULT_SUB_LANGS]);
  let comboId    = $state<string>("");

  /** Apparence au moment de l'ouverture — restaurée si l'utilisateur clique « Passer ». */
  let initialTheme: ThemeCombo | null = null;

  function begin() {
    step = 0;
    dirError = null;
    presetId = prefs.defaultPresetId;
    audioLangs = sanitizeLangs(prefs.defaultAudioLangs);
    subLangs = sanitizeLangs(prefs.defaultSubLangs);
    comboId = currentComboId();
    initialTheme = { id: "_initial", label: "", bg: theme.backgroundColor, accent: theme.accent, dark: theme.dark };
    visible = true;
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
    begin();
    return true;
  }

  /** Réouverture manuelle (Aide › Assistant de configuration, Paramètres › À propos). */
  async function reopen(): Promise<void> {
    await ffmpegSetup.refresh();
    begin();
  }

  function finish(applyChoices: boolean) {
    if (applyChoices) {
      if (presetId) {
        prefs.setDefaultPreset(presetId);
        encoder.applyPreset(presetId);
      }
      prefs.setDefaultAudioLangs(sanitizeLangs(audioLangs));
      prefs.setDefaultSubLangs(sanitizeLangs(subLangs));
      // Dossier gardé tel quel (Téléchargements) : enregistré comme « Défaut », pour qu'il apparaisse dans
      // Encodage › Sortie comme le dossier choisi, et non comme un simple repli.
      if (!encoder.defaultOutputDir && encoder.outputDir) void encoder.setDefaultOutputDir(encoder.outputDir);
    } else if (initialTheme) {
      theme.applyCombo(initialTheme); // annule l'aperçu d'apparence
    }
    write(DONE_KEY, "1");
    visible = false;
    // Visite guidée de l'Accueil : PROPOSÉE (pas imposée) une fois, si l'assistant a été terminé et qu'elle n'a jamais
    // été vue. Sans réponse, elle reste dans Aide › Visite guidée.
    if (applyChoices && !tour.seen) {
      notice.show("Réglages enregistrés. Une visite rapide ?", {
        action: { label: "Lancer la visite", run: () => tour.start() },
        ms: 12000,
      });
    }
  }

  /** « Passer » : ferme sans rien appliquer et ne se rouvre plus tout seul. */
  function skip() { finish(false); }

  function next() { if (isLastStep(step)) finish(true); else step = clampStep(step + 1); }
  function back() { step = clampStep(step - 1); }
  /** Saut direct vers une étape déjà visitée (clic sur la pastille de la barre d'étapes). */
  function goTo(i: number) { if (i <= step) step = clampStep(i); }

  async function chooseOutputDir(): Promise<void> {
    dirError = null;
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "Dossier de sortie par défaut",
        defaultPath: encoder.outputDir || undefined,
      });
      if (typeof selected === "string" && selected) {
        await encoder.setDefaultOutputDir(selected);
        encoder.outputDir = selected;
      }
    } catch (e) {
      dirError = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
    }
  }

  async function keepDownloads(): Promise<void> {
    await encoder.setDefaultOutputDir(null);
    await encoder.resetOutputDirToDefault();
  }

  // ── Langues ──
  function toggleAudio(code: string)        { audioLangs = toggleLang(audioLangs, code); }
  function toggleSub(code: string)          { subLangs = toggleLang(subLangs, code); }
  function moveAudio(code: string, d: -1 | 1) { audioLangs = moveLang(audioLangs, code, d); }
  function moveSub(code: string, d: -1 | 1)   { subLangs = moveLang(subLangs, code, d); }
  function applyLangPreset(id: string) {
    const p = LANG_PRESETS.find((x) => x.id === id);
    if (!p) return;
    audioLangs = [...p.audio];
    subLangs = [...p.subs];
  }
  function resetLangs() {
    audioLangs = [...DEFAULT_AUDIO_LANGS];
    subLangs = [...DEFAULT_SUB_LANGS];
  }

  // ── Apparence (aperçu en direct) ──
  function pickCombo(c: ThemeCombo) {
    theme.applyCombo(c);
    comboId = c.id;
  }

  function summary(): SummaryRow[] {
    const d = ffmpegSetup.detection;
    const preset = prefs.allEncodePresets().find((p) => p.id === presetId);
    const combo = [...DARK_COMBOS].find((c) => c.id === comboId);
    return summarize(
      {
        ffmpegReady: !!d?.ready,
        ffmpegVersion: d?.version ?? null,
        outputDir: encoder.outputDir,
        customOutputDir: !!encoder.defaultOutputDir,
        presetLabel: preset?.label ?? null,
        audioLangs,
        subLangs,
        themeLabel: combo?.label ?? "Personnalisé",
        dark: theme.dark,
      },
      langName,
    );
  }

  return {
    get visible()    { return visible; },
    get step()       { return step; },
    get stepId(): OnboardingStepId { return stepId(step); },
    get stepCount()  { return ONBOARDING_STEP_COUNT; },
    get isLast()     { return isLastStep(step); },
    get percent()    { return progressPercent(step); },
    get presetId()   { return presetId; },
    set presetId(v: string) { presetId = v; },
    get dirError()   { return dirError; },
    get audioLangs() { return audioLangs; },
    get subLangs()   { return subLangs; },
    get comboId()    { return comboId; },
    maybeStart,
    reopen,
    skip,
    next,
    back,
    goTo,
    applyLangPreset,
    chooseOutputDir,
    keepDownloads,
    toggleAudio, toggleSub, moveAudio, moveSub, resetLangs,
    pickCombo,
    summary,
  };
}

export const onboarding = createOnboarding();
