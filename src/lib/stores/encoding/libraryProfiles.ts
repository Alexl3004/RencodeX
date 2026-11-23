// libraryProfiles.ts — profils de rangement (helpers purs, sans store ni Tauri ; tests : tests/libraryProfiles.test.ts).
//
// Un profil = une config de rangement complète (`LibrarySortConfig`). Un seul est ACTIF : sa config est
// `encoding_prefs.library_sort`, celle que lisent l'encodage, l'aperçu et le Rust (rien ne change pour eux).
// Les autres sont rangés dans `encoding_prefs.library_profiles` :
//   { active: "lp_…", items: [{ id, name, config }] }   — `config` vaut `null` pour l'actif (il vit dans library_sort).
// Changer de profil = ranger la config active dans son entrée, sortir celle du profil visé.
//
// Migration : `library_profiles` absent (version d'avant) → un seul profil « Principal » dont la config est la config
// actuelle, inchangée. Une config déjà réglée n'a donc jamais à être refaite.

import type { LibrarySortConfig } from "../types";
import { LIBRARY_PROFILES, cloneLibrarySortConfig, defaultLibrarySortConfig, sanitizeLibrarySortConfig } from "./librarySort";

export const LIBRARY_PROFILES_MAX = 12;
export const LIBRARY_PROFILE_NAME_MAX = 40;
export const DEFAULT_LIBRARY_PROFILE_NAME = "Principal";
const DEFAULT_ID = "lp_main";

export interface LibraryProfileItem {
  id: string;
  name: string;
  /** `null` pour le profil actif (sa config est `library_sort`). */
  config: LibrarySortConfig | null;
}

export interface LibraryProfilesState {
  active: string;
  items: LibraryProfileItem[];
}

export function defaultLibraryProfiles(): LibraryProfilesState {
  return { active: DEFAULT_ID, items: [{ id: DEFAULT_ID, name: DEFAULT_LIBRARY_PROFILE_NAME, config: null }] };
}

export function normalizeLibraryProfileName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, LIBRARY_PROFILE_NAME_MAX);
}
const nameKey = (n: string) => normalizeLibraryProfileName(n).toLocaleLowerCase("fr");

function newId(taken: Set<string>): string {
  for (;;) {
    const id = `lp_${Math.random().toString(36).slice(2, 10)}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * Lit le bloc persisté sans jamais échouer. Absent ou illisible → un seul profil (migration). Ids et noms en double
 * écartés, configs assainies, exactement un actif (le premier si celui indiqué n'existe plus) et sans config.
 */
export function sanitizeLibraryProfiles(raw: unknown): LibraryProfilesState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return defaultLibraryProfiles();
  const o = raw as Record<string, unknown>;
  const items: LibraryProfileItem[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const it of Array.isArray(o.items) ? o.items : []) {
    if (items.length >= LIBRARY_PROFILES_MAX) break;
    if (typeof it !== "object" || it === null) continue;
    const r = it as Record<string, unknown>;
    const id = typeof r.id === "string" && /^lp_[a-z0-9_]{1,24}$/.test(r.id) ? r.id : null;
    const name = typeof r.name === "string" ? normalizeLibraryProfileName(r.name) : "";
    if (!id || !name || ids.has(id) || names.has(nameKey(name))) continue;
    ids.add(id);
    names.add(nameKey(name));
    items.push({ id, name, config: r.config == null ? null : sanitizeLibrarySortConfig(r.config) });
  }
  if (items.length === 0) return defaultLibraryProfiles();
  const active = typeof o.active === "string" && ids.has(o.active) ? o.active : items[0].id;
  // L'actif n'a pas de config rangée ; un inactif sans config (fichier abîmé) repart des défauts.
  for (const it of items) {
    if (it.id === active) it.config = null;
    else if (!it.config) it.config = defaultLibrarySortConfig();
  }
  return { active, items };
}

/** Copie profonde (configs comprises) : les fonctions ci-dessous ne modifient jamais leur entrée. */
export function cloneLibraryProfiles(st: LibraryProfilesState): LibraryProfilesState {
  return { active: st.active, items: st.items.map((i) => ({ ...i, config: i.config ? cloneLibrarySortConfig(i.config) : null })) };
}

export const activeLibraryProfile = (st: LibraryProfilesState): LibraryProfileItem =>
  st.items.find((i) => i.id === st.active) ?? st.items[0];

/** Config du profil `id` (`current` = config active, puisqu'elle n'est pas rangée dans la liste). */
export function libraryProfileConfig(st: LibraryProfilesState, current: LibrarySortConfig, id: string): LibrarySortConfig | null {
  if (id === st.active) return cloneLibrarySortConfig(current);
  const it = st.items.find((i) => i.id === id);
  return it?.config ? cloneLibrarySortConfig(it.config) : null;
}

export type NameCheck = { ok: true; name: string } | { ok: false; message: string };

export function validateLibraryProfileName(st: LibraryProfilesState, raw: string, exceptId?: string): NameCheck {
  const name = normalizeLibraryProfileName(raw);
  if (!name) return { ok: false, message: "Nom vide." };
  if (st.items.some((i) => i.id !== exceptId && nameKey(i.name) === nameKey(name))) {
    return { ok: false, message: `Un profil « ${name} » existe déjà.` };
  }
  return { ok: true, name };
}

/** Premier nom libre « Nom », « Nom (2) »… */
export function freeLibraryProfileName(st: LibraryProfilesState, wanted: string): string {
  const base = normalizeLibraryProfileName(wanted) || "Profil";
  if (validateLibraryProfileName(st, base).ok) return base;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` (${n})`;
    const name = base.slice(0, LIBRARY_PROFILE_NAME_MAX - suffix.length).trimEnd() + suffix;
    if (validateLibraryProfileName(st, name).ok) return name;
  }
  return base;
}

/** Résultat d'une opération qui peut changer la config active. */
export interface ProfilesChange {
  profiles: LibraryProfilesState;
  /** Nouvelle config active (`library_sort`). */
  config: LibrarySortConfig;
}

/** Active le profil `id` : la config active est rangée dans son entrée, celle de `id` devient active. */
export function switchLibraryProfile(st: LibraryProfilesState, current: LibrarySortConfig, id: string): ProfilesChange | null {
  if (id === st.active) return null;
  const next = cloneLibraryProfiles(st);
  const target = next.items.find((i) => i.id === id);
  const from = next.items.find((i) => i.id === next.active);
  if (!target?.config || !from) return null;
  const config = target.config;
  from.config = cloneLibrarySortConfig(current);
  target.config = null;
  next.active = id;
  return { profiles: next, config };
}

export type AddResult = { ok: true; profiles: LibraryProfilesState; id: string } | { ok: false; message: string };

/**
 * Ajoute un profil INACTIF. `source` : config de départ (copie d'un profil, réglages par défaut ou fichier importé).
 * Une copie garde les identifiants des types personnalisés : les fichiers de la file qui y sont rattachés le restent.
 */
export function addLibraryProfile(st: LibraryProfilesState, name: string, source: LibrarySortConfig): AddResult {
  if (st.items.length >= LIBRARY_PROFILES_MAX) return { ok: false, message: `${LIBRARY_PROFILES_MAX} profils au plus.` };
  const v = validateLibraryProfileName(st, name);
  if (!v.ok) return v;
  const next = cloneLibraryProfiles(st);
  const id = newId(new Set(next.items.map((i) => i.id)));
  next.items.push({ id, name: v.name, config: cloneLibrarySortConfig(sanitizeLibrarySortConfig(source)) });
  return { ok: true, profiles: next, id };
}

export function renameLibraryProfile(st: LibraryProfilesState, id: string, name: string): { ok: true; profiles: LibraryProfilesState } | { ok: false; message: string } {
  const v = validateLibraryProfileName(st, name, id);
  if (!v.ok) return v;
  const next = cloneLibraryProfiles(st);
  const it = next.items.find((i) => i.id === id);
  if (!it) return { ok: false, message: "Profil introuvable." };
  it.name = v.name;
  return { ok: true, profiles: next };
}

/** Supprime un profil (jamais le dernier). Supprimer l'actif active son voisin (le suivant, sinon le précédent). */
export function removeLibraryProfile(st: LibraryProfilesState, current: LibrarySortConfig, id: string): ProfilesChange | null {
  const idx = st.items.findIndex((i) => i.id === id);
  if (idx < 0 || st.items.length <= 1) return null;
  if (id !== st.active) {
    const next = cloneLibraryProfiles(st);
    next.items.splice(idx, 1);
    return { profiles: next, config: cloneLibrarySortConfig(current) };
  }
  const neighbour = st.items[idx + 1] ?? st.items[idx - 1];
  const switched = switchLibraryProfile(st, current, neighbour.id);
  if (!switched) return null;
  switched.profiles.items = switched.profiles.items.filter((i) => i.id !== id);
  return switched;
}

/** Dossiers racines utilisés par une config : la racine commune et celles propres aux types RANGÉS. */
export function libraryConfigRoots(c: LibrarySortConfig): string[] {
  const roots = new Set<string>();
  const add = (p: string) => { const t = p.trim(); if (t) roots.add(t); };
  add(c.root);
  for (const p of LIBRARY_PROFILES) if (c[p].enabled) add(c[p].root);
  for (const t of c.custom_types) if (t.enabled) add(t.root);
  return [...roots];
}

// ─── Export / import par lot ────────────────────────────────────────────────────────────────────────────
// { format: "rencodex-library-profiles", schema_version: 1, exported_at, profiles: [{ name, config }] }
// Les ids ne sont pas exportés (identité locale) : à l'import, chaque profil est AJOUTÉ (renommé si le nom est pris).
// Les dossiers sont ceux de l'ordinateur d'origine : exportés tels quels, modifiables après import.

export const LIBRARY_PROFILES_FILE_FORMAT = "rencodex-library-profiles";
export const LIBRARY_PROFILES_FILE_VERSION = 1;

export interface LibraryProfilesFile {
  format: typeof LIBRARY_PROFILES_FILE_FORMAT;
  schema_version: number;
  exported_at: string;
  profiles: { name: string; config: LibrarySortConfig }[];
}

export function buildLibraryProfilesFile(
  st: LibraryProfilesState, current: LibrarySortConfig, ids: readonly string[], now: Date = new Date(),
): LibraryProfilesFile {
  const profiles = st.items
    .filter((i) => ids.includes(i.id))
    .map((i) => ({ name: i.name, config: libraryProfileConfig(st, current, i.id)! }));
  return { format: LIBRARY_PROFILES_FILE_FORMAT, schema_version: LIBRARY_PROFILES_FILE_VERSION, exported_at: now.toISOString(), profiles };
}

export function libraryProfilesFileName(names: readonly string[]): string {
  const slug = (names.length === 1 ? names[0] : "profils")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
  return `rencodex-rangement-${slug || "profils"}.json`;
}

export type LibraryProfilesFileCheck = { ok: true; file: LibraryProfilesFile } | { ok: false; error: string };

export function readLibraryProfilesFile(raw: unknown): LibraryProfilesFileCheck {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: "fichier invalide — objet attendu." };
  const o = raw as Record<string, unknown>;
  if (o.format !== LIBRARY_PROFILES_FILE_FORMAT) return { ok: false, error: "ce fichier n'est pas un export de profils de rangement RencodeX." };
  if (typeof o.schema_version !== "number" || !Number.isInteger(o.schema_version) || o.schema_version < 1) {
    return { ok: false, error: "version du fichier illisible." };
  }
  if (o.schema_version > LIBRARY_PROFILES_FILE_VERSION) {
    return { ok: false, error: `fichier créé par une version plus récente de RencodeX (schéma v${o.schema_version}).` };
  }
  const profiles: LibraryProfilesFile["profiles"] = [];
  for (const p of Array.isArray(o.profiles) ? o.profiles : []) {
    if (typeof p !== "object" || p === null) continue;
    const r = p as Record<string, unknown>;
    const name = typeof r.name === "string" ? normalizeLibraryProfileName(r.name) : "";
    if (!name || typeof r.config !== "object" || r.config === null) continue;
    profiles.push({ name, config: sanitizeLibrarySortConfig(r.config) });
  }
  if (profiles.length === 0) return { ok: false, error: "aucun profil lisible dans le fichier." };
  return {
    ok: true,
    file: { format: LIBRARY_PROFILES_FILE_FORMAT, schema_version: o.schema_version, exported_at: String(o.exported_at ?? ""), profiles },
  };
}

export interface ProfilesImportPlan {
  profiles: LibraryProfilesState;
  added: { name: string; renamedFrom?: string }[];
  /** Profils écartés faute de place. */
  skipped: string[];
}

/** Ajoute les profils `picked` (index dans le fichier), chacun sous un nom libre. Aucun profil existant n'est modifié. */
export function planLibraryProfilesImport(st: LibraryProfilesState, file: LibraryProfilesFile, picked: readonly number[]): ProfilesImportPlan {
  let profiles = cloneLibraryProfiles(st);
  const added: ProfilesImportPlan["added"] = [];
  const skipped: string[] = [];
  file.profiles.forEach((p, i) => {
    if (!picked.includes(i)) return;
    const name = freeLibraryProfileName(profiles, p.name);
    const r = addLibraryProfile(profiles, name, p.config);
    if (!r.ok) { skipped.push(p.name); return; }
    profiles = r.profiles;
    added.push(name === p.name ? { name } : { name, renamedFrom: p.name });
  });
  return { profiles, added, skipped };
}
