// libraryTypeTransfer.ts — export / import d'UN type de contenu de la bibliothèque : format du fichier et plan d'import.
// Logique pure (aucune dépendance Svelte / Tauri) → testable seule (tests/libraryTypeTransfer.test.ts).
//
// Format (schema_version 1) :
//   { format: "rencodex-library-type", schema_version, exported_at, builtin?: LibraryProfile, type: { name, enabled, root, template, rules } }
// - Type PERSONNALISÉ : l'id n'est pas exporté (identité locale). À l'import, le type est AJOUTÉ avec un nouvel id ; si son
//   nom est déjà pris (casse ignorée, types intégrés compris) il devient « Nom (2) ».
// - Type INTÉGRÉ (`builtin`) : l'import REMPLACE la règle de ce type (activé, racine, modèle). Les types intégrés ne sont ni
//   créés ni renommés.
// Le dossier racine est propre à l'ordinateur d'origine : il est exporté tel quel et reste modifiable après import.

import type { LibraryCustomType, LibraryProfile, LibrarySortConfig, LibraryTypeRef } from "../types";
import {
  LIBRARY_CUSTOM_TYPES_MAX, LIBRARY_PROFILES, LIBRARY_PROFILE_LABELS, LIBRARY_TYPE_NAME_MAX, cloneLibrarySortConfig, libraryTypeNameKey,
  newLibraryCustomTypeId, normalizeLibraryTypeName, sanitizeLibraryCustomType, sanitizeLibraryRule, validateLibraryTypeName,
} from "../encoding/librarySort";

export const LIBRARY_TYPE_FILE_FORMAT = "rencodex-library-type";
export const LIBRARY_TYPE_FILE_VERSION = 1;

export interface LibraryTypeFile {
  format: typeof LIBRARY_TYPE_FILE_FORMAT;
  schema_version: number;
  exported_at: string;
  /** Présent pour un type intégré. */
  builtin?: LibraryProfile;
  type: Omit<LibraryCustomType, "id">;
}

/** Fichier d'export du type `ref` ; `null` si ce type n'existe pas. */
export function buildLibraryTypeFile(c: LibrarySortConfig, ref: LibraryTypeRef, now: Date = new Date()): LibraryTypeFile | null {
  const builtin = LIBRARY_PROFILES.find((p) => p === ref);
  if (builtin) {
    const r = c[builtin];
    return {
      format: LIBRARY_TYPE_FILE_FORMAT, schema_version: LIBRARY_TYPE_FILE_VERSION, exported_at: now.toISOString(), builtin,
      type: { name: LIBRARY_PROFILE_LABELS[builtin], enabled: r.enabled, root: r.root, template: r.template, rules: [] },
    };
  }
  const t = c.custom_types.find((x) => x.id === ref);
  if (!t) return null;
  const { id: _local, ...rest } = t;
  return { format: LIBRARY_TYPE_FILE_FORMAT, schema_version: LIBRARY_TYPE_FILE_VERSION, exported_at: now.toISOString(), type: rest };
}

export function libraryTypeFileName(label: string): string {
  const slug = label
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40).replace(/-+$/g, "");
  return `rencodex-type-${slug || "type"}.json`;
}

export type LibraryTypeFileCheck =
  | { ok: true; file: LibraryTypeFile; version: number; exportedAt: string | null }
  | { ok: false; error: string };

/** Valide un fichier lu : format, version, puis assainissement champ par champ (valeurs inconnues écartées). */
export function readLibraryTypeFile(raw: unknown): LibraryTypeFileCheck {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: "fichier invalide — objet attendu." };
  const o = raw as Record<string, unknown>;
  if (o.format !== LIBRARY_TYPE_FILE_FORMAT) return { ok: false, error: "ce fichier n'est pas un type de contenu RencodeX." };
  if (typeof o.schema_version !== "number" || !Number.isInteger(o.schema_version) || o.schema_version < 1) {
    return { ok: false, error: "version du fichier illisible." };
  }
  if (o.schema_version > LIBRARY_TYPE_FILE_VERSION) {
    return { ok: false, error: `fichier créé par une version plus récente de RencodeX (schéma v${o.schema_version}).` };
  }
  const builtin = LIBRARY_PROFILES.find((p) => p === o.builtin);
  const t = sanitizeLibraryCustomType(o.type);
  if (!t) return { ok: false, error: "le type est absent ou sans nom." };
  const { id: _id, ...type } = t;
  return {
    ok: true, version: o.schema_version, exportedAt: typeof o.exported_at === "string" ? o.exported_at : null,
    file: { format: LIBRARY_TYPE_FILE_FORMAT, schema_version: o.schema_version, exported_at: String(o.exported_at ?? ""), ...(builtin ? { builtin } : {}), type },
  };
}

/** Premier nom libre « Nom », « Nom (2) », « Nom (3) »… (le nom de base est raccourci pour tenir dans la limite). */
export function freeLibraryTypeName(c: LibrarySortConfig, wanted: string): string {
  const base = normalizeLibraryTypeName(wanted) || "Type";
  if (validateLibraryTypeName(base, c.custom_types).ok) return base;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` (${n})`;
    const name = base.slice(0, LIBRARY_TYPE_NAME_MAX - suffix.length).trimEnd() + suffix;
    if (validateLibraryTypeName(name, c.custom_types).ok) return name;
  }
  return base;
}

export type LibraryTypeImportPlan =
  | { ok: true; action: "replace"; ref: LibraryProfile; label: string; config: LibrarySortConfig }
  | { ok: true; action: "add"; ref: LibraryTypeRef; label: string; renamedFrom?: string; config: LibrarySortConfig }
  | { ok: false; error: string };

/** Config obtenue après l'import (source unique : aperçu et écriture réelle appellent la même fonction). */
export function planLibraryTypeImport(c: LibrarySortConfig, file: LibraryTypeFile): LibraryTypeImportPlan {
  const next = cloneLibrarySortConfig(c);
  if (file.builtin) {
    const rule = sanitizeLibraryRule({ enabled: file.type.enabled, root: file.type.root, template: file.type.template }, file.builtin);
    next[file.builtin] = rule;
    return { ok: true, action: "replace", ref: file.builtin, label: LIBRARY_PROFILE_LABELS[file.builtin], config: next };
  }
  if (c.custom_types.length >= LIBRARY_CUSTOM_TYPES_MAX) {
    return { ok: false, error: `${LIBRARY_CUSTOM_TYPES_MAX} types personnalisés au plus.` };
  }
  const name = freeLibraryTypeName(c, file.type.name);
  const created: LibraryCustomType = {
    ...file.type, name, id: newLibraryCustomTypeId(new Set(c.custom_types.map((t) => t.id))),
  };
  next.custom_types.push(created);
  const renamed = libraryTypeNameKey(name) !== libraryTypeNameKey(file.type.name);
  return { ok: true, action: "add", ref: created.id, label: name, ...(renamed ? { renamedFrom: file.type.name } : {}), config: next };
}

// ─── Export / import par lot ────────────────────────────────────────────────────────────────────────────
// Plusieurs types dans un fichier : { format: "rencodex-library-types", schema_version: 1, exported_at, types: [{ builtin?, type }] }.
// Un seul type exporté garde le format d'origine (« rencodex-library-type »), lisible par les versions précédentes.
// À l'import, les deux formats sont acceptés ; chaque type suit la règle d'un import unitaire (ajout ou remplacement).

export const LIBRARY_TYPES_FILE_FORMAT = "rencodex-library-types";
export const LIBRARY_TYPES_FILE_VERSION = 1;

export type LibraryTypeEntry = Pick<LibraryTypeFile, "builtin" | "type">;

export interface LibraryTypesFile {
  format: typeof LIBRARY_TYPES_FILE_FORMAT;
  schema_version: number;
  exported_at: string;
  types: LibraryTypeEntry[];
}

/** Fichier d'export de `refs` (dans l'ordre de la liste) : format unitaire pour un seul type, format lot sinon. */
export function buildLibraryTypesFile(c: LibrarySortConfig, refs: readonly LibraryTypeRef[], now: Date = new Date()): LibraryTypeFile | LibraryTypesFile | null {
  const files = refs.map((r) => buildLibraryTypeFile(c, r, now)).filter((f): f is LibraryTypeFile => f !== null);
  if (files.length === 0) return null;
  if (files.length === 1) return files[0];
  return {
    format: LIBRARY_TYPES_FILE_FORMAT, schema_version: LIBRARY_TYPES_FILE_VERSION, exported_at: now.toISOString(),
    types: files.map((f) => (f.builtin ? { builtin: f.builtin, type: f.type } : { type: f.type })),
  };
}

export function libraryTypesFileName(labels: readonly string[]): string {
  return labels.length === 1 ? libraryTypeFileName(labels[0]) : "rencodex-types.json";
}

export type LibraryTypeEntriesCheck = { ok: true; entries: LibraryTypeEntry[] } | { ok: false; error: string };

/** Types d'un fichier lu, au format unitaire ou lot (entrées illisibles écartées). */
export function readLibraryTypeEntries(raw: unknown): LibraryTypeEntriesCheck {
  if (typeof raw === "object" && raw !== null && (raw as Record<string, unknown>).format === LIBRARY_TYPE_FILE_FORMAT) {
    const one = readLibraryTypeFile(raw);
    return one.ok ? { ok: true, entries: [{ ...(one.file.builtin ? { builtin: one.file.builtin } : {}), type: one.file.type }] } : one;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: "fichier invalide — objet attendu." };
  const o = raw as Record<string, unknown>;
  if (o.format !== LIBRARY_TYPES_FILE_FORMAT) return { ok: false, error: "ce fichier n'est pas un type de contenu RencodeX." };
  if (typeof o.schema_version !== "number" || !Number.isInteger(o.schema_version) || o.schema_version < 1) {
    return { ok: false, error: "version du fichier illisible." };
  }
  if (o.schema_version > LIBRARY_TYPES_FILE_VERSION) {
    return { ok: false, error: `fichier créé par une version plus récente de RencodeX (schéma v${o.schema_version}).` };
  }
  const entries: LibraryTypeEntry[] = [];
  for (const e of Array.isArray(o.types) ? o.types : []) {
    if (typeof e !== "object" || e === null) continue;
    const one = readLibraryTypeFile({ ...(e as object), format: LIBRARY_TYPE_FILE_FORMAT, schema_version: LIBRARY_TYPE_FILE_VERSION });
    if (one.ok) entries.push({ ...(one.file.builtin ? { builtin: one.file.builtin } : {}), type: one.file.type });
  }
  return entries.length ? { ok: true, entries } : { ok: false, error: "aucun type lisible dans le fichier." };
}

export interface LibraryTypesImportPlan {
  config: LibrarySortConfig;
  done: { action: "add" | "replace"; ref: LibraryTypeRef; label: string; renamedFrom?: string }[];
  errors: string[];
}

/** Importe les entrées l'une après l'autre (un nom pris par une entrée précédente du même lot est aussi renommé). */
export function planLibraryTypesImport(c: LibrarySortConfig, entries: readonly LibraryTypeEntry[]): LibraryTypesImportPlan {
  let config = c;
  const done: LibraryTypesImportPlan["done"] = [];
  const errors: string[] = [];
  for (const e of entries) {
    const plan = planLibraryTypeImport(config, {
      format: LIBRARY_TYPE_FILE_FORMAT, schema_version: LIBRARY_TYPE_FILE_VERSION, exported_at: "", ...(e.builtin ? { builtin: e.builtin } : {}), type: e.type,
    });
    if (!plan.ok) { errors.push(`« ${e.type.name} » : ${plan.error}`); continue; }
    config = plan.config;
    done.push(plan.action === "add" && plan.renamedFrom
      ? { action: "add", ref: plan.ref, label: plan.label, renamedFrom: plan.renamedFrom }
      : { action: plan.action, ref: plan.ref, label: plan.label });
  }
  return { config, done, errors };
}
