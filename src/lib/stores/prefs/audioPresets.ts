// audioPresets.ts — méthodes des préréglages audio (intégrés + créés par l'utilisateur).
// Reçoit l'état en paramètre (voir prefsState.svelte.ts).

import type { AudioPreset } from "../types";
import { mergePresets, type ConflictStrategy, type MergeResult } from "./configTransfer";
import { BUILTIN_AUDIO_PRESETS } from "./builtinPresets";
import { sanitizeAudioPresets, uid } from "./persistence";
import type { PrefsState } from "./prefsState.svelte";

export function createAudioPresetMethods(
  s: PrefsState,
  io: { schedule: () => void; flush: () => Promise<boolean>; markCustom: () => void },
) {
  /** Retourne tous les préréglages audio (intégrés + custom). */
  function allAudioPresets(): AudioPreset[] {
    return [...BUILTIN_AUDIO_PRESETS, ...s.customAudioPresets];
  }

  /** Applique les règles d'un préréglage audio (intégré ou custom). */
  function applyAudioPreset(id: string) {
    const p = allAudioPresets().find((x) => x.id === id);
    if (!p) return;
    s.audioCodecRules = { ...p.rules };
    io.markCustom();
    io.schedule();
  }

  /** Sauvegarde les règles actuelles sous un nouveau préréglage audio custom. */
  function saveAudioPreset(label: string): AudioPreset {
    const id = `audio_custom_${Date.now()}`;
    const newPreset: AudioPreset = {
      id,
      label: label.trim(),
      builtin: false,
      rules: { ...s.audioCodecRules },
    };
    s.customAudioPresets = [...s.customAudioPresets, newPreset];
    io.schedule();
    return newPreset;
  }

  /** Renomme un préréglage audio custom. */
  function renameAudioPreset(id: string, newLabel: string) {
    s.customAudioPresets = s.customAudioPresets.map((p) =>
      p.id === id ? { ...p, label: newLabel.trim() } : p,
    );
    io.schedule();
  }

  /** Supprime un préréglage audio custom (les intégrés sont protégés). Retourne de quoi annuler, ou null. */
  function deleteAudioPreset(id: string): (() => void) | null {
    const idx = s.customAudioPresets.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    const removed = s.customAudioPresets[idx];
    s.customAudioPresets = s.customAudioPresets.filter((p) => p.id !== id);
    io.schedule();
    return () => {
      if (s.customAudioPresets.some((p) => p.id === id)) return;
      const next = [...s.customAudioPresets];
      next.splice(Math.min(idx, next.length), 0, removed);
      s.customAudioPresets = next;
      io.schedule();
    };
  }

  /** Préréglages audio custom actuels (pour l'export de config). */
  function exportCustomAudioPresets(): AudioPreset[] {
    return s.customAudioPresets.map((p) => ({ ...p, rules: { ...p.rules } }));
  }

  /**
   * Importe des préréglages audio custom (import de config) selon la stratégie
   * choisie en cas de conflit de nom. Persisté immédiatement dans le backend.
   */
  async function importCustomAudioPresets(
    raw: unknown,
    strategy: ConflictStrategy = "replace",
  ): Promise<MergeResult<AudioPreset>> {
    const incoming = sanitizeAudioPresets(raw);
    // Presets actuels normalisés comme ceux du fichier : un préréglage identique est reconnu (et ignoré) quelle que soit sa forme en mémoire.
    const merged = mergePresets(sanitizeAudioPresets(s.customAudioPresets), incoming, strategy, () => `audio_custom_${uid()}`);
    s.customAudioPresets = sanitizeAudioPresets(merged.result);
    s.audioPresetsReady = true;
    await io.flush();
    return merged;
  }

  /** Supprime les préréglages audio créés (persistés via le prochain flush). */
  function resetAudioPresets() {
    s.customAudioPresets = [];
    io.schedule();
  }

  return {
    allAudioPresets,
    applyAudioPreset,
    saveAudioPreset,
    renameAudioPreset,
    deleteAudioPreset,
    exportCustomAudioPresets,
    importCustomAudioPresets,
    resetAudioPresets,
  };
}
