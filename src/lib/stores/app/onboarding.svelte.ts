// ─────────────────────────────────────────────────────────────────────────────
// onboarding.svelte.ts — assistant de premier lancement : FFmpeg, dossier de sortie, préréglage.
//
// Réutilise les briques existantes (aucune commande backend nouvelle) :
//  - FFmpeg          → store `ffmpegSetup` (détection, téléchargement SHA-256, localisation) ;
//  - dossier sortie  → `encoder.setDefaultOutputDir` ;
//  - préréglage      → `prefs.setDefaultPreset` + `encoder.applyPreset`.
//
// Il s'ouvre une seule fois, sur une installation vierge. Un utilisateur existant (préréglage
// ou dossier de sortie déjà choisis) ne le voit jamais ; il reste rouvrable depuis
// Paramètres › FFmpeg.
// ─────────────────────────────────────────────────────────────────────────────

import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { encoder } from "$lib/stores/encoder.svelte";
import { prefs } from "$lib/stores/prefs/prefs.store.svelte";
import { ffmpegSetup } from "./ffmpegSetup.svelte";

const DONE_KEY = "rencodeX:onboardingDone";
const LEGACY_KEYS = ["rencodeX:activePresetId", "rencodeX:defaultEncodePresetId"];

export type OnboardingStep = 0 | 1 | 2; // FFmpeg · dossier · préréglage
export const ONBOARDING_STEPS = ["FFmpeg", "Dossier de sortie", "Préréglage"] as const;

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* stockage indisponible */ }
}

function createOnboarding() {
  let visible  = $state(false);
  let step     = $state<OnboardingStep>(0);
  let presetId = $state<string>("");
  let dirError = $state<string | null>(null);

  function begin() {
    step = 0;
    dirError = null;
    presetId = prefs.defaultPresetId;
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

  /** Réouverture manuelle (Paramètres). */
  async function reopen(): Promise<void> {
    await ffmpegSetup.refresh();
    begin();
  }

  function finish(applyChoices: boolean) {
    if (applyChoices && presetId) {
      prefs.setDefaultPreset(presetId);
      encoder.applyPreset(presetId);
    }
    write(DONE_KEY, "1");
    visible = false;
  }

  /** « Passer » : ferme sans rien appliquer et ne se rouvre plus tout seul. */
  function skip() { finish(false); }

  function next() { if (step < 2) step = (step + 1) as OnboardingStep; else finish(true); }
  function back() { if (step > 0) step = (step - 1) as OnboardingStep; }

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

  return {
    get visible()  { return visible; },
    get step()     { return step; },
    get presetId() { return presetId; },
    set presetId(v: string) { presetId = v; },
    get dirError() { return dirError; },
    maybeStart,
    reopen,
    skip,
    next,
    back,
    chooseOutputDir,
    keepDownloads,
  };
}

export const onboarding = createOnboarding();
