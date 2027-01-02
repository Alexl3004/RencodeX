// encodePresets.ts — méthodes des préréglages d'encodage (intégrés + créés), de leur
// application, du préréglage par défaut, de l'import/export de config et de
// l'attribution automatique. Reçoit l'état en paramètre (voir prefsState.svelte.ts).

import type { AppFile, EncodePreset, StreamInfo } from "../types";
import { normalizeVideoCodec } from "../types";
import { cloneDefaultAudioRules } from "../encoding/defaultAudio";
import { overlayFileSettings, overlayPreset, type EncodeSettings } from "../encoding/filePreset";
import { hasMetadataSettings } from "../encoding/outputMetadata";
import type { ProfileKey } from "../encoding/contentProfiles";
import { pickAutoPreset } from "../encoding/autoPreset";
import { cloneTrackRulesState, trackRulesForPreset, type TrackRulesState } from "../encoding/autoTracks";
import { cloneDefaultSubRules } from "../encoding/autoDefaultSub";
import { mergePresets, type ConflictStrategy, type MergeResult } from "./configTransfer";
import { planPresetImport, toExisting, type PresetImportPlan, type PresetImportStrategy } from "./presetTransfer";
import { BUILTIN_PRESETS, FACTORY_DEFAULT_PRESET_ID } from "./builtinPresets";
import {
  clearBuiltinCustomization,
  persistActivePresetId,
  persistDefaultPresetId,
  sanitizeEncodePresets,
  sanitizePresetPatch,
  saveBuiltinOverrides,
  saveCustomEncodePresets,
  saveHiddenBuiltinIds,
  uid,
} from "./persistence";
import type { PrefsState } from "./prefsState.svelte";

/** Options additionnelles embarquées dans un préréglage lors de sa création/mise à jour. */
export interface PresetExtraOptions {
  includeContainer?: boolean;
  /** Titre + mention « encodeur » de la sortie (les deux vont ensemble). */
  includeMetadata?:  boolean;
  includeLangs?:     boolean;
  includeNaming?:    boolean;
}

export interface EncodeConfigImport {
  presets?:         unknown;
  hidden?:          unknown;
  overrides?:       unknown;
  defaultPresetId?: unknown;
}

/** Groupes facultatifs d'un préréglage : mémorisés avec lui, ou communs à tous. */
export type PresetGroup = "container" | "metadata" | "tracks";
const VIDEO_KEYS = [
  "crf", "preset", "videoMode", "videoCodec", "audioCodecRules", "audioBitrate", "spatialAq", "temporalAq", "aqStrength",
  "multipass", "preserveDv", "namingTemplates",
] as const satisfies readonly (keyof PrefsState)[];
const GROUP_KEYS = {
  container: ["container", "containerDefault"],
  metadata: ["titleMode", "encoderTag", "trackTitleMode", "chaptersMode", "metadataMode", "attachmentsMode"],
  tracks: ["defaultAudioLangs", "defaultSubLangs", "defaultSubLang", "defaultAudio", "defaultSubRules", "autoTracksEnabled", "autoTrackRules"],
} as const satisfies Record<PresetGroup, readonly (keyof PrefsState)[]>;

export function createEncodePresetMethods(s: PrefsState, io: { schedule: () => void }) {
  // ─── Préréglage actif ─────────────────────────────────────────────────────

  function markCustom() {
    s.activePresetId = null;
    persistActivePresetId("custom");
  }

  /**
   * Photo des réglages globaux, prise à l'ouverture de l'éditeur de préréglage (il travaille dessus en direct). La fonction
   * rendue les remet, sauf les groupes de `keep` : ceux que l'utilisateur a voulu communs à tous les préréglages.
   */
  function snapshotGlobals() {
    const copy = (keys: readonly (keyof PrefsState)[]) =>
      JSON.parse(JSON.stringify(Object.fromEntries(keys.map((k) => [k, s[k]])))) as Partial<PrefsState>;
    const video = copy(VIDEO_KEYS);
    const groups = { container: copy(GROUP_KEYS.container), metadata: copy(GROUP_KEYS.metadata), tracks: copy(GROUP_KEYS.tracks) };
    const activeId = s.activePresetId;
    const put = (v: Partial<PrefsState>) => Object.assign(s, JSON.parse(JSON.stringify(v)));
    return {
      restoreGroup: (g: PresetGroup) => {
        put(groups[g]);
        if (g === "container") s.container = s.containerDefault;
        io.schedule();
      },
      restore: (keep: ReadonlySet<PresetGroup> = new Set()) => {
        put(video);
        for (const g of Object.keys(groups) as PresetGroup[]) if (!keep.has(g)) put(groups[g]);
        // Le préréglage actif a pu être modifié : ses nouvelles valeurs s'appliquent.
        if (activeId && allEncodePresets().some((p) => p.id === activeId)) applyPreset(activeId);
        else markCustom();
        io.schedule();
      },
    };
  }

  /** Préréglages intégrés effectifs : masqués retirés, patchs de modification appliqués. */
  function effectiveBuiltinPresets(): EncodePreset[] {
    return BUILTIN_PRESETS.filter((b) => !s.hiddenBuiltinIds.has(b.id)).map((b) =>
      s.builtinOverrides[b.id] ? { ...b, ...s.builtinOverrides[b.id] } : b,
    );
  }

  /** Tous les préréglages d'encodage (intégrés + créés par l'utilisateur). */
  function allEncodePresets(): EncodePreset[] {
    return [...effectiveBuiltinPresets(), ...s.customPresets];
  }

  /** Premier préréglage disponible, filet de sécurité si le défaut d'origine est masqué. */
  function firstAvailablePresetId(): string {
    const eff = effectiveBuiltinPresets();
    if (eff.length) return eff[0].id;
    if (s.customPresets.length) return s.customPresets[0].id;
    return FACTORY_DEFAULT_PRESET_ID;
  }

  /** Règles de pistes globales (onglet Pistes en cours) : celles d'un fichier sans préréglage ou d'un préréglage qui n'en a pas. */
  function globalTrackRules(): TrackRulesState {
    return { enabled: s.autoTracksEnabled, rules: s.autoTrackRules };
  }

  /** Règles de pistes d'un fichier : celles de son préréglage s'il en embarque, sinon les globales. */
  function trackRulesFor(presetId?: string | null): TrackRulesState {
    const preset = presetId ? allEncodePresets().find((p) => p.id === presetId) : null;
    return trackRulesForPreset(preset, globalTrackRules());
  }

  function extraFields(opts?: PresetExtraOptions) {
    return {
      container:         opts?.includeContainer ? s.container : undefined,
      titleMode:         opts?.includeMetadata ? s.titleMode : undefined,
      encoderTag:        opts?.includeMetadata ? s.encoderTag : undefined,
      trackTitleMode:    opts?.includeMetadata ? s.trackTitleMode : undefined,
      chaptersMode:      opts?.includeMetadata ? s.chaptersMode : undefined,
      metadataMode:      opts?.includeMetadata ? s.metadataMode : undefined,
      attachmentsMode:   opts?.includeMetadata ? s.attachmentsMode : undefined,
      defaultAudioLangs: opts?.includeLangs ? [...s.defaultAudioLangs] : undefined,
      defaultSubLangs:   opts?.includeLangs ? [...s.defaultSubLangs] : undefined,
      defaultSubLang:    opts?.includeLangs ? s.defaultSubLang : undefined,
      defaultAudioRules: opts?.includeLangs ? cloneDefaultAudioRules(s.defaultAudio) : undefined,
      trackRules:        opts?.includeLangs ? cloneTrackRulesState(globalTrackRules()) : undefined,
      defaultSubRules:   opts?.includeLangs ? cloneDefaultSubRules(s.defaultSubRules) : undefined,
      useTemplate:       opts?.includeNaming ? s.useTemplate : undefined,
      namingTemplates:   opts?.includeNaming ? { ...s.namingTemplates } : undefined,
    };
  }

  // ─── Création / modification ──────────────────────────────────────────────

  /** Crée un préréglage à partir des réglages actuels et l'active. */
  function saveEncodePreset(label: string, opts?: PresetExtraOptions): EncodePreset | null {
    const name = label.trim().slice(0, 40);
    if (!name) return null;
    const newPreset: EncodePreset = {
      id:              `enc_custom_${Date.now()}`,
      label:           name,
      crf:             s.crf,
      preset:          s.preset,
      videoMode:       s.videoMode,
      videoCodec:      s.videoCodec,
      audioCodecRules: { ...s.audioCodecRules },
      audioBitrate:    s.audioBitrate,
      spatialAq:       s.spatialAq,
      temporalAq:      s.temporalAq,
      aqStrength:      s.aqStrength,
      multipass:       s.multipass,
      preserveDv:      s.preserveDv,
      modifiedAt:      Date.now(),
      ...extraFields(opts),
    };
    s.customPresets = [...s.customPresets, newPreset];
    saveCustomEncodePresets(s.customPresets);
    s.activePresetId = newPreset.id;
    persistActivePresetId(newPreset.id);
    return newPreset;
  }

  /** Écrase un préréglage (intégré ou créé) avec les réglages actuels. */
  function overwriteEncodePreset(id: string, opts?: PresetExtraOptions) {
    const existing = allEncodePresets().find((p) => p.id === id);
    if (!existing) return;
    const resolvedOpts = opts ?? {
      includeContainer: existing.container !== undefined,
      includeMetadata: hasMetadataSettings(existing),
      includeLangs: existing.defaultAudioLangs !== undefined || existing.defaultSubLangs !== undefined || existing.defaultSubLang !== undefined || existing.defaultAudioRules !== undefined || existing.trackRules !== undefined || existing.defaultSubRules !== undefined,
      includeNaming: existing.useTemplate !== undefined || existing.namingTemplates !== undefined,
    };
    const patch = {
      crf: s.crf, preset: s.preset, videoMode: s.videoMode, videoCodec: s.videoCodec,
      audioCodecRules: { ...s.audioCodecRules },
      audioBitrate: s.audioBitrate, spatialAq: s.spatialAq, temporalAq: s.temporalAq,
      aqStrength: s.aqStrength, multipass: s.multipass, preserveDv: s.preserveDv,
      modifiedAt: Date.now(),
      ...extraFields(resolvedOpts),
    };
    if (s.customPresets.some((p) => p.id === id)) {
      s.customPresets = s.customPresets.map((p) => (p.id === id ? { ...p, ...patch } : p));
      saveCustomEncodePresets(s.customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      s.builtinOverrides = { ...s.builtinOverrides, [id]: { ...(s.builtinOverrides[id] ?? {}), ...patch } };
      saveBuiltinOverrides(s.builtinOverrides);
    } else {
      return;
    }
    s.activePresetId = id;
    persistActivePresetId(id);
  }

  /**
   * Restaure le marqueur « préréglage actif » (import de configuration).
   * `null` ou id inconnu → « personnalisé ». N'applique PAS les valeurs du préréglage :
   * elles viennent des réglages d'encodage importés en parallèle.
   */
  function restoreActivePreset(id: string | null) {
    if (id === null || !allEncodePresets().some((p) => p.id === id)) { markCustom(); return; }
    s.activePresetId = id;
    persistActivePresetId(id);
  }

  /** Renomme un préréglage (intégré ou créé). */
  function renameEncodePreset(id: string, newLabel: string) {
    const name = newLabel.trim().slice(0, 40);
    if (!name) return;
    if (s.customPresets.some((p) => p.id === id)) {
      s.customPresets = s.customPresets.map((p) => (p.id === id ? { ...p, label: name, modifiedAt: Date.now() } : p));
      saveCustomEncodePresets(s.customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      s.builtinOverrides = { ...s.builtinOverrides, [id]: { ...(s.builtinOverrides[id] ?? {}), label: name, modifiedAt: Date.now() } };
      saveBuiltinOverrides(s.builtinOverrides);
    }
  }

  /** Attribue (ou retire, `null`) l'icône d'un préréglage intégré ou créé. */
  function setEncodePresetIcon(id: string, icon: string | null) {
    const value = icon ?? undefined;
    if (s.customPresets.some((p) => p.id === id)) {
      s.customPresets = s.customPresets.map((p) => (p.id === id ? { ...p, icon: value, modifiedAt: Date.now() } : p));
      saveCustomEncodePresets(s.customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      s.builtinOverrides = { ...s.builtinOverrides, [id]: { ...(s.builtinOverrides[id] ?? {}), icon: value, modifiedAt: Date.now() } };
      saveBuiltinOverrides(s.builtinOverrides);
    }
  }

  /**
   * Supprime un préréglage. Un préréglage créé est retiré définitivement ; un
   * préréglage intégré est simplement masqué (récupérable via « Restaurer »).
   * S'il était actif, on garde les valeurs en mode avancé.
   * Retourne de quoi annuler (remise à la même place, même identifiant, actif / par défaut comme avant), ou null.
   */
  function deleteEncodePreset(id: string): (() => void) | null {
    const customIdx = s.customPresets.findIndex((p) => p.id === id);
    const custom = customIdx >= 0 ? s.customPresets[customIdx] : null;
    const override = s.builtinOverrides[id];
    const wasActive = s.activePresetId === id;
    const wasDefault = s.defaultPresetId === id;
    if (s.customPresets.some((p) => p.id === id)) {
      s.customPresets = s.customPresets.filter((p) => p.id !== id);
      saveCustomEncodePresets(s.customPresets);
    } else if (BUILTIN_PRESETS.some((b) => b.id === id)) {
      s.hiddenBuiltinIds = new Set(s.hiddenBuiltinIds).add(id);
      saveHiddenBuiltinIds(s.hiddenBuiltinIds);
      if (s.builtinOverrides[id]) {
        const next = { ...s.builtinOverrides };
        delete next[id];
        s.builtinOverrides = next;
        saveBuiltinOverrides(s.builtinOverrides);
      }
    } else {
      return null;
    }
    if (s.activePresetId === id) markCustom();
    if (s.defaultPresetId === id) resetDefaultPreset();
    return () => {
      if (custom) {
        if (s.customPresets.some((p) => p.id === id)) return;
        const next = [...s.customPresets];
        next.splice(Math.min(customIdx, next.length), 0, custom);
        s.customPresets = next;
        saveCustomEncodePresets(s.customPresets);
      } else {
        const hidden = new Set(s.hiddenBuiltinIds);
        hidden.delete(id);
        s.hiddenBuiltinIds = hidden;
        saveHiddenBuiltinIds(s.hiddenBuiltinIds);
        if (override) {
          s.builtinOverrides = { ...s.builtinOverrides, [id]: override };
          saveBuiltinOverrides(s.builtinOverrides);
        }
      }
      if (wasActive) restoreActivePreset(id);
      if (wasDefault) setDefaultPreset(id);
    };
  }

  /** Duplique un préréglage (intégré ou créé) en un nouveau préréglage personnel indépendant. */
  function duplicateEncodePreset(id: string): EncodePreset | null {
    const src = allEncodePresets().find((p) => p.id === id);
    if (!src) return null;
    const dup: EncodePreset = {
      ...src,
      id:                `enc_custom_${Date.now()}`,
      label:             `${src.label} (copie)`.slice(0, 40),
      modifiedAt:        Date.now(),
      audioCodecRules:   { ...src.audioCodecRules },
      defaultAudioLangs: src.defaultAudioLangs ? [...src.defaultAudioLangs] : undefined,
      defaultSubLangs:   src.defaultSubLangs ? [...src.defaultSubLangs] : undefined,
      defaultAudioRules: src.defaultAudioRules ? cloneDefaultAudioRules(src.defaultAudioRules) : undefined,
      trackRules:        src.trackRules ? cloneTrackRulesState(src.trackRules) : undefined,
      defaultSubRules:   src.defaultSubRules ? cloneDefaultSubRules(src.defaultSubRules) : undefined,
      namingTemplates:   src.namingTemplates ? { ...src.namingTemplates } : undefined,
    };
    s.customPresets = [...s.customPresets, dup];
    saveCustomEncodePresets(s.customPresets);
    return dup;
  }

  /** Rend à UN préréglage intégré sa version d'origine. */
  function restoreBuiltinPreset(id: string) {
    if (!s.builtinOverrides[id]) return;
    const next = { ...s.builtinOverrides };
    delete next[id];
    s.builtinOverrides = next;
    saveBuiltinOverrides(s.builtinOverrides);
    if (s.activePresetId === id) applyPreset(id);
  }

  /** Réaffiche et retire toute modification des préréglages intégrés masqués/modifiés. */
  function restoreBuiltinPresets() {
    s.hiddenBuiltinIds = new Set();
    s.builtinOverrides = {};
    clearBuiltinCustomization();
  }

  /**
   * Supprime les préréglages d'encodage créés, restaure les intégrés (masqués / modifiés)
   * et remet le préréglage par défaut d'usine. Ne touche pas aux valeurs d'encodage courantes.
   */
  function resetEncodePresets() {
    s.customPresets = [];
    saveCustomEncodePresets(s.customPresets);
    restoreBuiltinPresets();
    s.defaultPresetId = FACTORY_DEFAULT_PRESET_ID;
    persistDefaultPresetId(s.defaultPresetId);
    if (s.activePresetId && !allEncodePresets().some((p) => p.id === s.activePresetId)) markCustom();
  }

  // ─── Préréglage d'encodage par défaut ─────────────────────────────────────
  // Utilisé au premier lancement et par « Réinitialiser les paramètres » —
  // distinct du préréglage actif courant.

  /** Change le préréglage utilisé comme point de départ par défaut. */
  function setDefaultPreset(id: string) {
    if (!allEncodePresets().some((p) => p.id === id)) return;
    s.defaultPresetId = id;
    persistDefaultPresetId(s.defaultPresetId);
  }

  /** Supprime la personnalisation et revient au préréglage d'origine ("Équilibré"). */
  function resetDefaultPreset() {
    const target = s.hiddenBuiltinIds.has(FACTORY_DEFAULT_PRESET_ID)
      ? firstAvailablePresetId()
      : FACTORY_DEFAULT_PRESET_ID;
    if (s.defaultPresetId === target) return;
    s.defaultPresetId = target;
    persistDefaultPresetId(s.defaultPresetId);
  }

  // ─── Import / export de configuration ─────────────────────────────────────

  /** Tout ce qui définit les préréglages d'encodage (pour l'export de config). */
  function exportEncodeConfig() {
    return {
      encode_presets:    s.customPresets.map((p) => ({ ...p })),
      builtin_hidden:    [...s.hiddenBuiltinIds],
      builtin_overrides: JSON.parse(JSON.stringify(s.builtinOverrides)) as Record<string, Partial<EncodePreset>>,
      default_preset_id: s.defaultPresetId,
    };
  }

  /**
   * Importe les préréglages d'encodage selon la stratégie de conflit.
   * - presets perso : fusionnés (renommer / écraser) ou remplacés ;
   * - intégrés modifiés/masqués : remplacés en mode « Tout remplacer », sinon
   *   appliqués par-dessus l'existant (modifs importées prioritaires, masqués cumulés).
   */
  function importEncodeConfig(data: EncodeConfigImport, strategy: ConflictStrategy): MergeResult<EncodePreset> {
    const incoming = sanitizeEncodePresets(data.presets);
    // Presets actuels normalisés comme ceux du fichier : un préréglage identique est reconnu (et ignoré) quelle que soit sa forme en mémoire.
    const merged = mergePresets(sanitizeEncodePresets(s.customPresets), incoming, strategy, () => `enc_custom_${uid()}`);
    s.customPresets = sanitizeEncodePresets(merged.result);
    saveCustomEncodePresets(s.customPresets);

    const builtinIds = new Set(BUILTIN_PRESETS.map((b) => b.id));
    if (data.overrides && typeof data.overrides === "object") {
      const imported: Record<string, Partial<EncodePreset>> = {};
      for (const [id, patch] of Object.entries(data.overrides as Record<string, unknown>)) {
        if (builtinIds.has(id)) imported[id] = sanitizePresetPatch(patch);
      }
      s.builtinOverrides = strategy === "replace" ? imported : { ...s.builtinOverrides, ...imported };
      saveBuiltinOverrides(s.builtinOverrides);
    }
    if (Array.isArray(data.hidden)) {
      const imported = (data.hidden as unknown[]).filter(
        (x): x is string => typeof x === "string" && builtinIds.has(x),
      );
      s.hiddenBuiltinIds = new Set(strategy === "replace" ? imported : [...s.hiddenBuiltinIds, ...imported]);
      saveHiddenBuiltinIds(s.hiddenBuiltinIds);
    }

    // Preset par défaut : repris seulement si l'id existe encore et si l'on n'est pas en
    // mode « Conserver les deux » (où un id importé peut désigner un doublon renommé).
    const dpid = data.defaultPresetId;
    if (strategy !== "rename" && typeof dpid === "string" && allEncodePresets().some((p) => p.id === dpid)) {
      s.defaultPresetId = dpid;
      persistDefaultPresetId(s.defaultPresetId);
    } else if (!allEncodePresets().some((p) => p.id === s.defaultPresetId)) {
      resetDefaultPreset();
    }

    if (s.activePresetId && !allEncodePresets().some((p) => p.id === s.activePresetId)) markCustom();
    return merged;
  }

  /**
   * Importe UN preset (fichier de preset seul, déjà validé par `readPresetFile`) selon `strategy`. Le plan vient de
   * `planPresetImport`, la fonction qui nourrit aussi l'aperçu de la modale : l'import fait exactement ce qui a été annoncé.
   * Le préréglage importé n'est jamais appliqué ni activé. S'il remplace le préréglage actif (même id), les réglages globaux ne
   * suivent pas : le marqueur passe à « personnalisé » plutôt que de désigner un préréglage qui ne correspond plus.
   */
  function importEncodePreset(incoming: EncodePreset, strategy: PresetImportStrategy): PresetImportPlan {
    const plan = planPresetImport(toExisting(allEncodePresets()), incoming, strategy, () => `enc_custom_${uid()}`);
    const replacedId = plan.replaces?.id ?? null;
    s.customPresets = replacedId
      ? s.customPresets.map((p) => (p.id === replacedId ? plan.preset : p))
      : [...s.customPresets, plan.preset];
    saveCustomEncodePresets(s.customPresets);
    if (replacedId && s.activePresetId === replacedId) markCustom();
    return plan;
  }

  // ─── Réglages effectifs d'un fichier (préréglage propre au fichier) ───────

  /** Réglages d'encodage globaux (ceux de l'onglet Encodage). */
  function currentSettings(): EncodeSettings {
    return {
      crf: s.crf, preset: s.preset, videoMode: s.videoMode, videoCodec: s.videoCodec,
      audioCodecRules: s.audioCodecRules, audioBitrate: s.audioBitrate,
      spatialAq: s.spatialAq, temporalAq: s.temporalAq, aqStrength: s.aqStrength,
      multipass: s.multipass, preserveDv: s.preserveDv,
      container: s.container, defaultSubLang: s.defaultSubLang, defaultSubRules: s.defaultSubRules,
      defaultAudioRules: s.defaultAudio,
      titleMode: s.titleMode, encoderTag: s.encoderTag, trackTitleMode: s.trackTitleMode,
      chaptersMode: s.chaptersMode, metadataMode: s.metadataMode, attachmentsMode: s.attachmentsMode,
    };
  }

  /**
   * Réglages effectifs d'un fichier : réglages globaux, surchargés par le
   * préréglage `presetId` s'il existe encore. Id vide ou inconnu → globaux.
   * Ne modifie ni les réglages globaux ni le préréglage actif.
   */
  function settingsFor(presetId?: string | null): EncodeSettings {
    const base = currentSettings();
    if (!presetId) return base;
    const p = allEncodePresets().find((p) => p.id === presetId);
    // Le conteneur imposé par le préréglage global ne déborde pas sur un fichier qui a le sien.
    return p ? overlayPreset({ ...base, container: s.containerDefault }, p) : base;
  }

  /** Réglages effectifs d'un fichier : les siens s'il en a, sinon ceux de son préréglage (ou les globaux). */
  function fileSettings(f?: Pick<AppFile, "preset_id" | "encode_settings"> | null): EncodeSettings {
    return overlayFileSettings(settingsFor(f?.preset_id), f?.encode_settings);
  }

  /** Applique un préréglage (intégré ou créé) aux réglages globaux et l'active. */
  function applyPreset(id: string) {
    const p = allEncodePresets().find((p) => p.id === id);
    if (!p) return;

    s.crf             = p.crf;
    s.preset          = p.preset;
    s.videoMode       = p.videoMode;
    s.videoCodec      = normalizeVideoCodec(p.videoCodec);   // préréglage ancien sans le champ → HEVC
    // Appliquer les règles audio du préréglage (copie profonde)
    s.audioCodecRules = { ...p.audioCodecRules };
    s.audioBitrate    = p.audioBitrate;
    s.spatialAq       = p.spatialAq;
    s.temporalAq      = p.temporalAq;
    s.aqStrength      = p.aqStrength;
    s.multipass       = p.multipass;
    if (p.preserveDv !== undefined) s.preserveDv = p.preserveDv;

    // ── Champs optionnels : n'appliqués que si le préréglage les embarque ────
    // Conteneur imposé par ce préréglage, sinon le choix général de l'utilisateur : celui du préréglage précédent ne reste pas.
    s.container = p.container ?? s.containerDefault;
    if (p.titleMode  !== undefined) s.titleMode  = p.titleMode;
    if (p.encoderTag !== undefined) s.encoderTag = p.encoderTag;
    if (p.trackTitleMode !== undefined) s.trackTitleMode = p.trackTitleMode;
    if (p.chaptersMode   !== undefined) s.chaptersMode   = p.chaptersMode;
    if (p.metadataMode    !== undefined) s.metadataMode    = p.metadataMode;
    if (p.attachmentsMode !== undefined) s.attachmentsMode = p.attachmentsMode;
    if (p.defaultAudioLangs !== undefined) s.defaultAudioLangs = [...p.defaultAudioLangs];
    if (p.defaultSubLangs   !== undefined) s.defaultSubLangs   = [...p.defaultSubLangs];
    if (p.defaultSubLang    !== undefined) s.defaultSubLang    = p.defaultSubLang;
    if (p.defaultAudioRules !== undefined) s.defaultAudio      = cloneDefaultAudioRules(p.defaultAudioRules);
    if (p.defaultSubRules !== undefined) s.defaultSubRules = cloneDefaultSubRules(p.defaultSubRules);
    if (p.trackRules !== undefined) {
      const t = cloneTrackRulesState(p.trackRules);
      s.autoTracksEnabled = t.enabled;
      s.autoTrackRules    = t.rules;
    }
    if (p.namingTemplates   !== undefined) s.namingTemplates   = { ...p.namingTemplates };

    s.activePresetId = id;
    persistActivePresetId(id);
    io.schedule();
  }

  /**
   * Préréglage à attribuer automatiquement à un fichier fraîchement analysé,
   * ou null (règles désactivées, aucune règle applicable → réglages globaux).
   */
  function autoPresetFor(
    streams: StreamInfo[],
    contentKind: ProfileKey | null = null,
  ): string | null {
    if (!s.autoPresetEnabled) return null;
    return pickAutoPreset(streams, s.autoPresetRules, allEncodePresets(), contentKind, s.autoFallbackPresetId);
  }

  return {
    markCustom,
    effectiveBuiltinPresets,
    allEncodePresets,
    saveEncodePreset,
    overwriteEncodePreset,
    restoreActivePreset,
    renameEncodePreset,
    setEncodePresetIcon,
    deleteEncodePreset,
    duplicateEncodePreset,
    restoreBuiltinPreset,
    restoreBuiltinPresets,
    resetEncodePresets,
    setDefaultPreset,
    resetDefaultPreset,
    exportEncodeConfig,
    importEncodeConfig,
    importEncodePreset,
    settingsFor,
    fileSettings,
    trackRulesFor,
    applyPreset,
    snapshotGlobals,
    autoPresetFor,
  };
}
