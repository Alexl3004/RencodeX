// presetTransfer.ts — export / import d'UN SEUL preset d'encodage : format du fichier, détection des conflits de nom,
// plan d'import. Logique pure (aucune dépendance Svelte / Tauri / DOM) → testable seule (cf. tests/presetTransfer.test.ts).
//
// Format du fichier (schema_version 1) :
//   { format: "rencodex-preset", schema_version, kind: "encode", exported_at, preset: EncodePreset }
// `kind` laisse la place aux préréglages audio sans changer le schéma. L'identité locale du préréglage (`modifiedAt`) n'est pas
// exportée. Un préréglage intégré (modifié) s'exporte comme les autres et s'importe toujours comme un préréglage PERSONNEL.
//
// Conflits : un préréglage du fichier entre en conflit avec un préréglage existant (intégrés compris, car deux préréglages de même
// nom dans le menu seraient indiscernables) s'il porte le même identifiant ou le même nom (casse et espaces ignorés).
// Deux stratégies, calquées sur l'import de configuration :
//   - « rename »    : on garde les deux, le préréglage importé prend un nom libre « Nom (2) » (et un id libre) ;
//   - « overwrite » : le préréglage importé remplace l'existant EN GARDANT SON ID (preset actif / par défaut / fichiers qui
//                     l'utilisent restent valides). Impossible sur un préréglage intégré : repli sur « rename ».
// `planPresetImport` est la source unique de vérité : l'aperçu de la modale et l'import réel appellent la même fonction,
// ce qui est montré avant est exactement ce qui est écrit après.

import type { EncodePreset } from "../types";
import { BUILTIN_PRESETS } from "./builtinPresets";
import { sanitizeEncodePresets, uid } from "./persistence";

export const PRESET_FILE_FORMAT = "rencodex-preset";
export const PRESET_FILE_VERSION = 1;
/** Longueur maximale d'un nom de preset (alignée sur `sanitizeEncodePresets`). */
export const PRESET_LABEL_MAX = 40;

// ── Fichier ─────────────────────────────────────────────────────────────────

export interface PresetFile {
  format: typeof PRESET_FILE_FORMAT;
  schema_version: number;
  kind: "encode";
  exported_at: string;
  preset: Omit<EncodePreset, "modifiedAt">;
}

/** Contenu du fichier d'export d'un préréglage (sans `modifiedAt`, propre à cet ordinateur). */
export function buildPresetFile(preset: EncodePreset, now: Date = new Date()): PresetFile {
  const { modifiedAt: _local, ...rest } = preset;
  return {
    format: PRESET_FILE_FORMAT,
    schema_version: PRESET_FILE_VERSION,
    kind: "encode",
    exported_at: now.toISOString(),
    preset: JSON.parse(JSON.stringify(rest)),
  };
}

const NON_ALNUM = /[^a-z0-9]+/g;

/** Nom de fichier proposé : « rencodex-preset-<nom>.json » (sans accents ni caractères interdits sous Windows). */
export function presetFileName(label: string): string {
  const slug = label
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(NON_ALNUM, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40).replace(/-+$/g, "");
  return `rencodex-preset-${slug || "preset"}.json`;
}

export type PresetFileCheck =
  | { ok: true; preset: EncodePreset; exportedAt: string | null; version: number }
  | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

const BUILTIN_IDS: ReadonlySet<string> = new Set(BUILTIN_PRESETS.map((b) => b.id));

/**
 * Valide un fichier de preset et en tire un `EncodePreset` normalisé (mêmes règles que le stockage local : valeurs
 * hors plage ramenées, champs inconnus ignorés). Un id vide, réservé ou intégré est remplacé par un id libre fourni par `makeId`.
 */
export function readPresetFile(raw: unknown, makeId: () => string = () => `enc_custom_${uid()}`): PresetFileCheck {
  if (!isObj(raw)) return { ok: false, error: "Fichier invalide — ce n'est pas un préréglage RencodeX." };

  if (raw.format !== PRESET_FILE_FORMAT) {
    // Un export complet de configuration ressemble à un fichier valide mais n'est pas un préréglage seul : on l'explique.
    const looksLikeConfig = isObj(raw.app_config) && isObj(raw.encoding_prefs);
    return {
      ok: false,
      error: looksLikeConfig
        ? "Ce fichier est une configuration complète, pas un préréglage seul — utilisez Paramètres › Sauvegardes et réinitialisation › Autre PC."
        : "Fichier invalide — ce n'est pas un préréglage RencodeX.",
    };
  }

  const v = raw.schema_version;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) {
    return { ok: false, error: `Version de schéma invalide : ${String(v)}.` };
  }
  if (v > PRESET_FILE_VERSION) {
    return {
      ok: false,
      error: `Fichier créé par une version plus récente de RencodeX (schéma ${v}, supporté : ${PRESET_FILE_VERSION}). Mettez l'application à jour.`,
    };
  }
  if (raw.kind !== "encode") {
    return { ok: false, error: `Ce fichier contient un préréglage d'un autre type (« ${String(raw.kind)} ») : seuls les préréglages d'encodage sont importables ici.` };
  }
  if (!isObj(raw.preset)) return { ok: false, error: "Préréglage illisible : réglages absents du fichier." };

  const p: Record<string, unknown> = { ...raw.preset };
  if (typeof p.id !== "string" || !p.id.trim() || p.id === "custom" || BUILTIN_IDS.has(p.id)) p.id = makeId();

  const [preset] = sanitizeEncodePresets([p]);
  if (!preset) return { ok: false, error: "Préréglage illisible : nom ou réglages manquants ou invalides." };

  return { ok: true, preset, exportedAt: typeof raw.exported_at === "string" ? raw.exported_at : null, version: v };
}

// ── Conflits ────────────────────────────────────────────────────────────────

export interface ExistingPreset {
  id: string;
  label: string;
  /** Preset intégré : jamais remplaçable par un import. */
  builtin: boolean;
}

/** Les préréglages de l'application (`encoder.allEncodePresets()`) sous la forme attendue par `planPresetImport`. */
export const toExisting = (presets: readonly Pick<EncodePreset, "id" | "label">[]): ExistingPreset[] =>
  presets.map((p) => ({ id: p.id, label: p.label, builtin: BUILTIN_IDS.has(p.id) }));

export type PresetConflict =
  | { kind: "none" }
  | { kind: "id" | "name"; with: ExistingPreset };

const norm = (s: string) => s.trim().toLocaleLowerCase();

/** Conflit d'un préréglage du fichier avec les préréglages existants : le même id d'abord (même preset), sinon le même nom. */
export function findConflict(existing: readonly ExistingPreset[], incoming: Pick<EncodePreset, "id" | "label">): PresetConflict {
  const byId = existing.find((p) => p.id === incoming.id);
  if (byId) return { kind: "id", with: byId };
  const byName = existing.find((p) => norm(p.label) === norm(incoming.label));
  return byName ? { kind: "name", with: byName } : { kind: "none" };
}

/**
 * « Nom » → « Nom (2) », « Nom (3) »… tant que le libellé est déjà pris (casse ignorée), en rognant le nom de base pour
 * que « (n) » tienne dans `max` caractères (sinon le stockage le couperait et recréerait un doublon).
 */
export function uniqueLabel(label: string, taken: Iterable<string>, max = PRESET_LABEL_MAX): string {
  const set = new Set([...taken].map(norm));
  if (!set.has(norm(label))) return label;
  const base = label.replace(/\s*\(\d+\)\s*$/, "");
  for (let n = 2; n < 10_000; n++) {
    const suffix = ` (${n})`;
    const cand = `${base.slice(0, Math.max(1, max - suffix.length)).trimEnd()}${suffix}`;
    if (!set.has(norm(cand))) return cand;
  }
  return `${base.slice(0, max - 8).trimEnd()} (${Date.now() % 1e6})`;
}

// ── Plan d'import ───────────────────────────────────────────────────────────

export type PresetImportStrategy = "rename" | "overwrite";

export interface PresetImportPlan {
  /** « add » : nouveau préréglage personnel ; « overwrite » : remplace `replaces`. */
  action: "add" | "overwrite";
  /** Preset tel qu'il sera enregistré (id, nom et date finaux). */
  preset: EncodePreset;
  /** Preset remplacé (action « overwrite »), sinon `null`. */
  replaces: ExistingPreset | null;
  /** Conflit détecté (`none` : l'import n'écrase ni ne renomme rien). */
  conflict: PresetConflict;
  /** Nom du fichier avant renommage (« rename » sur un doublon, ou nom déjà pris par un autre preset), sinon `null`. */
  renamedFrom: string | null;
  /** « overwrite » demandé mais impossible (preset intégré) : l'import s'est replié sur « rename ». */
  fellBack: boolean;
}

/**
 * Décide ce que donne l'import de `incoming` dans `existing` selon `strategy`. Pure : `makeId` fournit un id libre
 * si l'id du fichier est déjà pris, `now` date le préréglage enregistré.
 */
export function planPresetImport(
  existing: readonly ExistingPreset[],
  incoming: EncodePreset,
  strategy: PresetImportStrategy,
  makeId: () => string,
  now: number = Date.now(),
): PresetImportPlan {
  const conflict = findConflict(existing, incoming);

  if (conflict.kind === "none") {
    return { action: "add", preset: { ...incoming, modifiedAt: now }, replaces: null, conflict, renamedFrom: null, fellBack: false };
  }

  const target = conflict.with;
  if (strategy === "overwrite" && !target.builtin) {
    // Le nom du fichier peut aussi être celui d'un AUTRE preset (conflit d'id + de nom) : on évite alors le doublon.
    const label = uniqueLabel(incoming.label, existing.filter((p) => p.id !== target.id).map((p) => p.label));
    return {
      action: "overwrite",
      preset: { ...incoming, id: target.id, label, modifiedAt: now },
      replaces: target,
      conflict,
      renamedFrom: label !== incoming.label ? incoming.label : null,
      fellBack: false,
    };
  }

  const label = uniqueLabel(incoming.label, existing.map((p) => p.label));
  let id = incoming.id;
  while (existing.some((p) => p.id === id)) id = makeId();
  return {
    action: "add",
    preset: { ...incoming, id, label, modifiedAt: now },
    replaces: null,
    conflict,
    renamedFrom: label !== incoming.label ? incoming.label : null,
    fellBack: strategy === "overwrite",
  };
}
