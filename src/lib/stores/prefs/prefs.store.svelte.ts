// prefs.store.svelte.ts — store des préférences (encodage, nommage, langues, vérification…).
//
// Ce fichier n'assemble plus que les morceaux :
//   - builtinPresets.ts   constantes et préréglages intégrés ;
//   - persistence.ts      lecture / écriture localStorage et assainissement ;
//   - prefsState.svelte.ts  l'état réactif (un seul objet `$state`) ;
//   - serialization.ts    instantané envoyé au backend et application des valeurs lues ;
//   - encodePresets.ts / audioPresets.ts / setters.ts / reset.ts  groupes de méthodes qui
//     reçoivent l'état en paramètre.

import { invoke } from "@tauri-apps/api/core";
import { appLog, appLogFail } from "#lib/stores/app/appLog";
import { createPrefsState } from "./prefsState.svelte";
import { createEncodePresetMethods } from "./encodePresets";
import { createAudioPresetMethods } from "./audioPresets";
import { createSetters } from "./setters";
import { createResetMethods } from "./reset";
import { needsSizeGuardUpgrade } from "../encoding/sizeGuard";
import { applyLoadedPrefs, snapshotPrefs, type LoadedPrefs } from "./serialization.svelte";
import {
  readLegacyAudioPresets,
  removeLegacyAudioPresets,
  removeLegacyRenamingKey,
  sanitizeAudioPresets,
} from "./persistence";

// Constantes et préréglages intégrés : réexportés ici pour que les imports existants
// (`from "…/prefs.store.svelte"`) continuent de fonctionner.
export {
  FACTORY_DEFAULT_PRESET_ID,
  DEFAULT_SUB_NONE,
  AUDIO_RULES_COPY_ALL,
  AUDIO_RULES_SMART,
  AUDIO_RULES_REENCODE_ALL,
  BUILTIN_PRESETS,
  BUILTIN_AUDIO_PRESETS,
} from "./builtinPresets";

function createPrefsStore() {
  const s = createPrefsState();

  // ─── Sauvegarde (debounce) ───────────────────────────────────────────────

  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  /** Écrit les préférences sur disque. Renvoie false en cas d'échec. */
  async function flush(): Promise<boolean> {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    try {
      await invoke("save_encoding_prefs", { prefs: snapshotPrefs(s) });
      return true;
    } catch (e) {
      console.error(`Erreur sauvegarde préférences : ${e}`);
      return false;
    }
  }

  function schedule() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => flush(), 300);
  }

  // ─── Groupes de méthodes ─────────────────────────────────────────────────

  const encodePresets = createEncodePresetMethods(s, { schedule });
  const audioPresets  = createAudioPresetMethods(s, { schedule, flush, markCustom: encodePresets.markCustom });
  const setters       = createSetters(s, { schedule, markCustom: encodePresets.markCustom });
  const resets        = createResetMethods(s, {
    schedule,
    flush,
    allEncodePresets: encodePresets.allEncodePresets,
  });

  // ─── Chargement depuis Tauri ─────────────────────────────────────────────

  async function load() {
    // Migration : purger l'ancienne clé localStorage — source de vérité désormais exclusive : Tauri.
    removeLegacyRenamingKey();

    try {
      const p = await invoke<LoadedPrefs>("load_encoding_prefs");
      applyLoadedPrefs(s, p);

      // Presets audio custom : source de vérité = backend.
      if (Array.isArray(p.audio_presets)) {
        s.customAudioPresets = sanitizeAudioPresets(p.audio_presets);
        s.audioPresetsReady = true;
        removeLegacyAudioPresets(); // reliquat éventuel d'une ancienne version
      } else {
        // Migration unique : le backend ne les connaît pas encore (null/absent).
        // On reprend ceux du localStorage, on les écrit sur disque, et on ne
        // supprime l'ancienne clé qu'une fois l'écriture confirmée.
        s.customAudioPresets = readLegacyAudioPresets();
        s.audioPresetsReady = true;
        if (await flush()) removeLegacyAudioPresets();
      }

      // Nouveau comportement par défaut du garde-fou taille : dit une fois, puis enregistré.
      if (needsSizeGuardUpgrade(p)) {
        appLog("Nouveau : si un encodage donne un fichier plus lourd, la vidéo d'origine est gardée sans perte. Réglable dans Encodage › Vérification des encodages.");
        await flush();
      }
    } catch (e) {
      appLogFail(e, "Préférences d'encodage illisibles, valeurs par défaut utilisées");
    }
  }

  // ─── Exports ─────────────────────────────────────────────────────────────

  return {
    get crf() { return s.crf; },
    get preset() { return s.preset; },
    get activePresetId() { return s.activePresetId; },
    get defaultPresetId() { return s.defaultPresetId; },
    get seasonEpisodeFormat() { return s.seasonEpisodeFormat; },
    get episodeFormat() { return s.episodeFormat; },
    get tagOrder() { return s.tagOrder; },
    get disabledTags() { return s.disabledTags; },
    get resolutionCase() { return s.resolutionCase; },
    get titleCase() { return s.titleCase; },
    get titleSource() { return s.titleSource; },
    get tmdbIdInName() { return s.tmdbIdInName; },
    get tmdbYearFallback() { return s.tmdbYearFallback; },
    get codecFormat() { return s.codecFormat; },
    get sourceCase() { return s.sourceCase; },
    get yearFormat() { return s.yearFormat; },
    get webSourceFormat() { return s.webSourceFormat; },
    get dcpSourceFormat() { return s.dcpSourceFormat; },
    get tagSeparator() { return s.tagSeparator; },
    get providerCase() { return s.providerCase; },
    get team() { return s.team; },
    get keepJapaneseVer() { return s.keepJapaneseVer; },
    get stripAccents() { return s.stripAccents; },
    get bitDepthFormat() { return s.bitDepthFormat; },
    get audioCodecStyle() { return s.audioCodecStyle; },
    get preserveDv() { return s.preserveDv; },
    get onOutputExists() { return s.onOutputExists; },
    get langOrder() { return s.langOrder; },
    get defaultAudioLangs() { return s.defaultAudioLangs; },
    get defaultSubLangs() { return s.defaultSubLangs; },
    get keepUnmatchedSubs() { return s.keepUnmatchedSubs; },
    get defaultSubLang() { return s.defaultSubLang; },
    get defaultAudioRules() { return s.defaultAudio; },
    get langTagMapping() { return s.langTagMapping; },
    get namingTemplates() { return s.namingTemplates; },
    get useTemplate() { return s.useTemplate; },
    get videoMode() { return s.videoMode; },
    get videoCodec() { return s.videoCodec; },
    get audioCodecRules() { return s.audioCodecRules; },
    get subtitleCodecRules() { return s.subtitleCodecRules; },
    get audioBitrate() { return s.audioBitrate; },
    get spatialAq() { return s.spatialAq; },
    get temporalAq() { return s.temporalAq; },
    get aqStrength() { return s.aqStrength; },
    get multipass() { return s.multipass; },
    get container() { return s.container; },
    get containerDefault() { return s.containerDefault; },
    get titleMode() { return s.titleMode; },
    get encoderTag() { return s.encoderTag; },
    get trackTitleMode() { return s.trackTitleMode; },
    get chaptersMode() { return s.chaptersMode; },
    get metadataMode() { return s.metadataMode; },
    get attachmentsMode() { return s.attachmentsMode; },
    get verifyEnabled() { return s.verifyEnabled; },
    get verifyDurationTolSecs() { return s.verifyDurationTolSecs; },
    get verifyDurationTolPct() { return s.verifyDurationTolPct; },
    get verifyCheckOverrides() { return s.verifyCheckOverrides; },
    get sizeGuardMode() { return s.sizeGuardMode; },
    get sourceAction() { return s.sourceAction; },
    get sourceMoveDir() { return s.sourceMoveDir; },
    get librarySort() { return s.librarySort; },
    get libraryProfiles() { return s.libraryProfiles; },
    get qualityMetric() { return s.qualityMetric; },
    get qualityThresholdMode() { return s.qualityThresholdMode; },
    get qualityThreshold() { return s.qualityThreshold; },
    get audioCheckEnabled() { return s.audioCheckEnabled; },
    get subtitleStyle() { return s.subtitleStyle; },
    get subExtractFormat() { return s.subExtractFormat; },
    get subExtractNaming() { return s.subExtractNaming; },
    get subExtractPathMode() { return s.subExtractPathMode; },
    get subExtractCustomPath() { return s.subExtractCustomPath; },
    get showExtractButton() { return s.showExtractButton; },
    get batchSummaryAuto() { return s.batchSummaryAuto; },
    get batchRunAuto() { return s.batchRunAuto; },
    get startRecapAuto() { return s.startRecapAuto; },
    get nativeNotifyFile() { return s.nativeNotifyFile; },
    get nativeNotifyBatch() { return s.nativeNotifyBatch; },
    get autoPresetEnabled() { return s.autoPresetEnabled; },
    get autoPresetRules() { return s.autoPresetRules; },
    get autoFallbackPresetId() { return s.autoFallbackPresetId; },
    get autoTracksEnabled() { return s.autoTracksEnabled; },
    get autoTrackRules() { return s.autoTrackRules; },
    get defaultSubRules() { return s.defaultSubRules; },
    get customAudioPresets() { return s.customAudioPresets; },
    get customPresets() { return s.customPresets; },
    get builtinsCustomized()   { return s.hiddenBuiltinIds.size > 0 || Object.keys(s.builtinOverrides).length > 0; },

    load,
    flush,
    ...encodePresets,
    ...audioPresets,
    ...setters,
    ...resets,
  };
}

export const prefs = createPrefsStore();
