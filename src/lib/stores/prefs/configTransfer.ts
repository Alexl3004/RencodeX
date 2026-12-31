// configTransfer.ts — logique pure de l'export / import de configuration.
// Aucune dépendance Svelte / Tauri / DOM → testable seul (cf. tests/configTransfer.test.ts).
//
// Format du fichier (schema_version 2) :
//   {
//     schema_version, exported_at,
//     app_config,        // backend (token Discord toujours vide)
//     encoding_prefs,    // backend (contient audio_presets depuis la v2)
//     custom_groups, custom_tech_tags, disabled_tech_tags, custom_providers,
//     disabled_providers, custom_sources, disabled_sources, source_aliases,
//     ui: {              // données de la webview, ajoutées par le frontend
//       encode_presets, builtin_hidden, builtin_overrides, default_preset_id,
//       shortcuts, theme: { dark, accent, bg }, appearance,
//       // optionnels, ajoutés sans changer le schéma (absents des anciens fichiers) :
//       extraction: { existsPolicy, includeTitle, includeUnd, imageMode },
//       sidebar_collapsed,
//       table_view: { sort: { key, dir } }   // tri de la liste
//       NB : `hidden_columns` (et `colWidths`) n'existent plus : l'export ne les écrit plus, l'import des anciens
//       fichiers les ignore sans erreur (les colonnes du tableau ont été remplacées par une liste).
//       active_preset_id   // id du préréglage sélectionné, ou "custom"
//     },
//     exported_sections  // optionnel : sections choisies à l'export (absent = export complet)
//   }
// Les fichiers v1 portaient `audio_presets` / `encode_presets` à la racine : lus ici
// pour rester compatibles.
//
// Types de contenu personnalisés (tri en bibliothèque) : `encoding_prefs.library_sort.custom_types`, champ
// OPTIONNEL ajouté sans changer le schéma (SCHEMA_VERSION reste 2 : une version d'avant lit le fichier et ignore
// simplement ce champ). Sans type personnalisé, la clé n'est PAS écrite : l'export est identique, octet pour octet,
// à celui d'avant la fonctionnalité. Un fichier d'avant (sans la clé) se lit comme « aucun type personnalisé ».

import { sanitizeExtractionOpts, type ExtractionOptions } from "../extraction/extractionModel";
import { sanitizeTablePrefs, type TablePrefs } from "../../fileTable/tablePrefs";
import { sanitizeLibraryCustomTypes } from "../encoding/librarySort";
import type { LibraryCustomType } from "../types";

export const SCHEMA_VERSION = 2;
export const MIN_SCHEMA_VERSION = 1;

// ── Sections ────────────────────────────────────────────────────────────────

/** Sections appliquées par le backend (`import_config`). */
export type BackendSectionId =
  | "paths" | "discord" | "interface" | "naming_encoding" | "languages"
  | "groups" | "tech_tags" | "providers" | "sources";

/** Sections appliquées par l'interface (données de la webview + presets audio). */
export type FrontendSectionId = "audio_presets" | "encode_presets" | "shortcuts" | "appearance" | "workspace";

export type SectionId = BackendSectionId | FrontendSectionId;

export interface SectionDef {
  id: SectionId;
  label: string;
  /** Coché par défaut à l'import. */
  defaultChecked: boolean;
  /** Avertissement affiché sous la ligne (ex. chemins propres à une machine). */
  hint?: string;
}

const BACKEND_IDS: ReadonlySet<string> = new Set<BackendSectionId>([
  "paths", "discord", "interface", "naming_encoding", "languages",
  "groups", "tech_tags", "providers", "sources",
]);

export const isBackendSection = (id: SectionId): id is BackendSectionId => BACKEND_IDS.has(id);

/** Ordre d'affichage dans l'aperçu. */
export const SECTIONS: readonly SectionDef[] = [
  { id: "audio_presets",   label: "Préréglages audio",              defaultChecked: true },
  { id: "encode_presets",  label: "Préréglages d'encodage",         defaultChecked: true },
  { id: "naming_encoding", label: "Réglages d'encodage & nommage", defaultChecked: true },
  { id: "languages",       label: "Langues & tags de langue",   defaultChecked: true },
  { id: "shortcuts",       label: "Raccourcis clavier",         defaultChecked: true },
  { id: "appearance",      label: "Thème & apparence",          defaultChecked: true },
  { id: "workspace",       label: "Extraction & espace de travail", defaultChecked: true },
  { id: "sources",         label: "Sources vidéo",              defaultChecked: true },
  { id: "providers",       label: "Providers",                  defaultChecked: true },
  { id: "tech_tags",       label: "Tags techniques",            defaultChecked: true },
  { id: "groups",          label: "Groupes de release",         defaultChecked: true },
  { id: "discord",         label: "Discord (hors token)",       defaultChecked: true,
    hint: "Le token n'est jamais exporté ni importé : celui de cet ordinateur est conservé." },
  { id: "interface",       label: "Disposition de l'interface", defaultChecked: true },
  { id: "paths",           label: "Chemins locaux",             defaultChecked: false,
    hint: "FFmpeg, dossiers de sortie : propres à chaque ordinateur, décochés par défaut." },
];

// ── Lecture d'un fichier ────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export type FileCheck =
  | { ok: true; parsed: Record<string, any>; version: number }
  | { ok: false; error: string };

/** Valide la forme minimale d'un export RencodeX et sa version de schéma. */
export function checkExportFile(parsed: unknown): FileCheck {
  if (!isObj(parsed) || !isObj(parsed.app_config) || !isObj(parsed.encoding_prefs)
      || typeof parsed.schema_version !== "number") {
    return { ok: false, error: "Fichier invalide — ce n'est pas un export RencodeX." };
  }
  const v = parsed.schema_version;
  if (!Number.isInteger(v) || v < MIN_SCHEMA_VERSION) {
    return { ok: false, error: `Version de schéma invalide : ${String(v)}.` };
  }
  if (v > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Fichier créé par une version plus récente de RencodeX (schéma ${v}, supporté : ${SCHEMA_VERSION}). Mettez l'application à jour.`,
    };
  }
  return { ok: true, parsed, version: v };
}

/**
 * Types de contenu personnalisés d'un fichier d'export (assainis ; `[]` si le fichier est d'avant la fonctionnalité,
 * ou si `library_sort` est absent / mal formé).
 */
export function libraryCustomTypesOf(parsed: Record<string, any>): LibraryCustomType[] {
  const ls = parsed?.encoding_prefs?.library_sort;
  return isObj(ls) ? sanitizeLibraryCustomTypes(ls.custom_types) : [];
}

/**
 * Ajoute les types personnalisés à un export complet (`encoding_prefs.library_sort.custom_types`), qui vient du
 * backend. Sans type personnalisé, `exported` est rendu TEL QUEL (aucune clé ajoutée : format d'avant, lisible dans
 * les deux sens). Modifie et retourne `exported`.
 */
export function withLibraryCustomTypes(exported: Record<string, any>, types: readonly LibraryCustomType[]): Record<string, any> {
  const clean = sanitizeLibraryCustomTypes(types);
  if (clean.length === 0) return exported;
  if (!isObj(exported.encoding_prefs)) exported.encoding_prefs = {};
  const ep = exported.encoding_prefs as Record<string, any>;
  if (!isObj(ep.library_sort)) ep.library_sort = {};
  ep.library_sort.custom_types = clean;
  return exported;
}

/** Un ancien export (v1) pouvait contenir le token Discord en clair. */
export function hasPlainToken(parsed: Record<string, any>): boolean {
  const t = parsed?.app_config?.discord_bot_token;
  return typeof t === "string" && t.length > 0;
}

/** Données « frontend » d'un fichier, v1 et v2 confondues (undefined = absent du fichier). */
export interface UiData {
  audioPresets?: unknown[];
  encodePresets?: unknown[];
  builtinHidden?: unknown[];
  builtinOverrides?: Record<string, unknown>;
  defaultPresetId?: string;
  shortcuts?: Record<string, unknown>;
  theme?: { dark: boolean; accent: string; bg: string };
  appearance?: unknown;
  extraction?: ExtractionOptions;
  /** Tri de la liste de fichiers (valeurs invalides → défauts). */
  tableView?: TablePrefs;
  sidebarCollapsed?: boolean;
  /** Préréglage actif : un id, ou `null` pour « personnalisé ». Absent du fichier = undefined. */
  activePresetId?: string | null;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export function readUiData(parsed: Record<string, any>): UiData {
  const ui = isObj(parsed.ui) ? parsed.ui : {};
  const out: UiData = {};

  // Presets audio : v2 dans encoding_prefs, v1 à la racine.
  const audio = Array.isArray(parsed.encoding_prefs?.audio_presets)
    ? parsed.encoding_prefs.audio_presets
    : Array.isArray(parsed.audio_presets) ? parsed.audio_presets : undefined;
  if (audio) out.audioPresets = audio;

  const enc = Array.isArray(ui.encode_presets) ? ui.encode_presets
    : Array.isArray(parsed.encode_presets) ? parsed.encode_presets : undefined;
  if (enc) out.encodePresets = enc;

  if (Array.isArray(ui.builtin_hidden)) out.builtinHidden = ui.builtin_hidden;
  if (isObj(ui.builtin_overrides)) out.builtinOverrides = ui.builtin_overrides;
  if (typeof ui.default_preset_id === "string") out.defaultPresetId = ui.default_preset_id;
  if (isObj(ui.shortcuts)) out.shortcuts = ui.shortcuts;

  const t = ui.theme;
  if (isObj(t) && typeof t.dark === "boolean"
      && typeof t.accent === "string" && HEX.test(t.accent)
      && typeof t.bg === "string" && HEX.test(t.bg)) {
    out.theme = { dark: t.dark, accent: t.accent, bg: t.bg };
  }
  if (isObj(ui.appearance)) out.appearance = ui.appearance;

  if (isObj(ui.extraction)) out.extraction = sanitizeExtractionOpts(ui.extraction);
  // `ui.hidden_columns` (anciens exports) : volontairement ignoré.
  if (isObj(ui.table_view)) out.tableView = sanitizeTablePrefs(ui.table_view);
  if (typeof ui.sidebar_collapsed === "boolean") out.sidebarCollapsed = ui.sidebar_collapsed;
  if (typeof ui.active_preset_id === "string" && ui.active_preset_id.length > 0) {
    out.activePresetId = ui.active_preset_id === "custom" ? null : ui.active_preset_id;
  }
  return out;
}

// ── Presets : fusion & conflits ─────────────────────────────────────────────

export type ConflictStrategy = "rename" | "overwrite" | "replace";

export const STRATEGIES: readonly { id: ConflictStrategy; label: string; desc: string }[] = [
  { id: "rename",    label: "Conserver les deux", desc: "Un préréglage importé du même nom est renommé « Nom (2) »." },
  { id: "overwrite", label: "Écraser",            desc: "Le préréglage importé remplace celui du même nom." },
  { id: "replace",   label: "Tout remplacer",     desc: "Les préréglages actuels sont supprimés, seuls ceux du fichier restent." },
];

interface Named { id: string; label: string }

const norm = (s: string) => s.trim().toLocaleLowerCase();

/** « Nom » → « Nom (2) », « Nom (3) »… tant que le libellé est déjà pris (insensible à la casse). */
export function uniqueName(label: string, taken: Iterable<string>): string {
  const set = new Set([...taken].map(norm));
  if (!set.has(norm(label))) return label;
  const base = label.replace(/\s*\(\d+\)\s*$/, "");
  for (let n = 2; n < 10_000; n++) {
    const cand = `${base} (${n})`;
    if (!set.has(norm(cand))) return cand;
  }
  return `${base} (${Date.now()})`;
}

/** Nombre de presets du fichier qui entrent en conflit (même id ou même nom) avec les préréglages actuels. */
export function countConflicts(existing: Named[], incoming: Named[]): number {
  const ids = new Set(existing.map((p) => p.id));
  const names = new Set(existing.map((p) => norm(p.label)));
  return incoming.filter((p) => ids.has(p.id) || names.has(norm(p.label))).length;
}

export interface MergeResult<T> {
  result: T[];
  added: number;
  overwritten: number;
  renamed: number;
  /** Presets du fichier déjà présents à l'identique (ex. restauration d'une sauvegarde) : ignorés. */
  unchanged: number;
}

/** Champs qui ne décrivent pas le contenu d'un préréglage : ignorés pour savoir si deux préréglages sont identiques. */
const IDENTITY_FIELDS: ReadonlySet<string> = new Set(["id", "modifiedAt"]);

/** JSON canonique (clés triées, `undefined` omis) du contenu d'un préréglage, nom normalisé. */
function contentKey(p: Named): string {
  const canon = (v: unknown, top = false): unknown => {
    if (Array.isArray(v)) return v.map((x) => canon(x));
    if (!isObj(v)) return v;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      if (top && IDENTITY_FIELDS.has(k)) continue;
      if (v[k] !== undefined) out[k] = canon(v[k]);
    }
    return out;
  };
  return JSON.stringify(canon({ ...p, label: norm(p.label) }, true));
}

/**
 * Fusionne des préréglages importés dans les préréglages existants.
 * - `replace`   : seuls les préréglages importés restent ;
 * - `overwrite` : un préréglage importé de même nom (ou même id) remplace l'existant
 *                 en gardant son id (le préréglage actif / par défaut reste valide) ;
 * - `rename`    : un doublon est ajouté sous un nom libre, avec un id libre.
 * Hors `replace`, un préréglage importé identique (même nom, même contenu ; id et date de modification ignorés) à un
 * preset existant est ignoré : restaurer une sauvegarde sur le même ordinateur ne crée pas de « Nom (2) ».
 * `makeId` fournit un nouvel identifiant quand l'id importé est déjà pris.
 */
export function mergePresets<T extends Named>(
  existing: T[],
  incoming: T[],
  strategy: ConflictStrategy,
  makeId: () => string,
): MergeResult<T> {
  if (strategy === "replace") {
    return { result: incoming.map((p) => ({ ...p })), added: incoming.length, overwritten: 0, renamed: 0, unchanged: 0 };
  }

  const result: T[] = existing.map((p) => ({ ...p }));
  let added = 0, overwritten = 0, renamed = 0, unchanged = 0;
  const present = new Set(result.map(contentKey));

  for (const inc of incoming) {
    const key = contentKey(inc);
    if (present.has(key)) { unchanged++; continue; }
    present.add(key);
    const idx = result.findIndex((p) => p.id === inc.id || norm(p.label) === norm(inc.label));
    if (idx === -1) {
      result.push({ ...inc });
      added++;
      continue;
    }
    if (strategy === "overwrite") {
      result[idx] = { ...inc, id: result[idx].id };
      overwritten++;
      continue;
    }
    // rename
    const label = uniqueName(inc.label, result.map((p) => p.label));
    let id = inc.id;
    while (result.some((p) => p.id === id)) id = makeId();
    result.push({ ...inc, id, label });
    renamed++;
  }
  return { result, added, overwritten, renamed, unchanged };
}

// ── Raccourcis ──────────────────────────────────────────────────────────────

export interface BindingLike { ctrl?: boolean; shift?: boolean; alt?: boolean; key: string }

/** Ne garde que les overrides de raccourcis connus et bien formés. */
export function sanitizeShortcutOverrides(
  raw: unknown,
  validIds: ReadonlySet<string>,
): Record<string, BindingLike> {
  const out: Record<string, BindingLike> = {};
  if (!isObj(raw)) return out;
  for (const [id, b] of Object.entries(raw)) {
    if (!validIds.has(id) || !isObj(b)) continue;
    if (typeof b.key !== "string" || b.key.length === 0 || b.key.length > 20) continue;
    const key = b.key.length === 1 ? b.key.toLowerCase() : b.key;
    const binding: BindingLike = { key };
    if (b.ctrl === true) binding.ctrl = true;
    if (b.shift === true) binding.shift = true;
    if (b.alt === true) binding.alt = true;
    out[id] = binding;
  }
  return out;
}

// ── Aperçu ──────────────────────────────────────────────────────────────────

export interface SectionPreview extends SectionDef {
  /** false = absent du fichier (ancien export) : case désactivée. */
  available: boolean;
  /** Résumé lisible : « 12 presets », « 3 raccourcis modifiés »… */
  summary: string;
}

/** Contexte « état actuel » nécessaire pour compter les conflits. */
export interface CurrentState {
  audioPresets: Named[];
  encodePresets: Named[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function buildSectionPreviews(
  parsed: Record<string, any>,
  current: CurrentState,
  validShortcutIds: ReadonlySet<string>,
): SectionPreview[] {
  const ui = readUiData(parsed);
  const ap = parsed.app_config ?? {};
  const ep = parsed.encoding_prefs ?? {};

  const named = (list: unknown[] | undefined): Named[] =>
    arr(list).filter((p): p is Named => isObj(p) && typeof p.id === "string" && typeof p.label === "string");

  const withConflicts = (n: number, existing: Named[], incoming: Named[]) => {
    const c = countConflicts(existing, incoming);
    return c > 0 ? `${plural(n, "preset")} (${plural(c, "conflit de nom", "conflits de nom")})` : plural(n, "preset");
  };

  const info = (id: SectionId): { available: boolean; summary: string } => {
    switch (id) {
      case "audio_presets": {
        if (!ui.audioPresets) return { available: false, summary: "absent du fichier" };
        const list = named(ui.audioPresets);
        return { available: true, summary: list.length ? withConflicts(list.length, current.audioPresets, list) : "aucun préréglage personnalisé" };
      }
      case "encode_presets": {
        if (!ui.encodePresets && !ui.builtinOverrides && !ui.builtinHidden)
          return { available: false, summary: "absent du fichier" };
        const list = named(ui.encodePresets);
        const parts: string[] = [];
        parts.push(list.length ? withConflicts(list.length, current.encodePresets, list) : "aucun préréglage personnalisé");
        const mod = Object.keys(ui.builtinOverrides ?? {}).length;
        const hid = arr(ui.builtinHidden).length;
        if (mod) parts.push(`${plural(mod, "intégré modifié", "intégrés modifiés")}`);
        if (hid) parts.push(`${plural(hid, "intégré masqué", "intégrés masqués")}`);
        return { available: true, summary: parts.join(" · ") };
      }
      case "naming_encoding": {
        const tpl = isObj(ep.naming_templates) || Array.isArray(ep.tag_order) ? ", modèles de nom" : "";
        const active = ui.activePresetId !== undefined ? " · préréglage actif inclus" : "";
        const nCustom = libraryCustomTypesOf(parsed).length;
        const types = nCustom ? ` · ${plural(nCustom, "type de contenu personnalisé", "types de contenu personnalisés")}` : "";
        return { available: true, summary: `CQ ${ep.crf ?? "—"}${tpl}${active}${types}` };
      }
      case "languages": {
        const m: any = isObj(ep.lang_tag_mapping) ? ep.lang_tag_mapping : {};
        const rules = arr(m.rules).length;
        const aliases = isObj(m.aliases) ? Object.keys(m.aliases).length : 0;
        const order = arr(ep.lang_order).length;
        const parts = [plural(order, "langue ordonnée", "langues ordonnées")];
        if (rules) parts.push(plural(rules, "règle de tag", "règles de tag"));
        if (aliases) parts.push(plural(aliases, "alias", "alias"));
        return { available: true, summary: parts.join(" · ") };
      }
      case "shortcuts": {
        if (!ui.shortcuts) return { available: false, summary: "absent du fichier" };
        const n = Object.keys(sanitizeShortcutOverrides(ui.shortcuts, validShortcutIds)).length;
        return { available: true, summary: n ? `${plural(n, "raccourci modifié", "raccourcis modifiés")}` : "aucun raccourci modifié" };
      }
      case "appearance": {
        if (!ui.theme && !ui.appearance) return { available: false, summary: "absent du fichier" };
        const a = isObj(ui.appearance) ? ui.appearance : {};
        const custom = arr((a as any).customThemes).length;
        const parts = [ui.theme ? (ui.theme.dark ? "thème sombre" : "thème clair") : "apparence"];
        if (custom) parts.push(plural(custom, "thème perso", "thèmes persos"));
        return { available: true, summary: parts.join(" · ") };
      }
      case "workspace": {
        if (!ui.extraction && !ui.tableView && ui.sidebarCollapsed === undefined)
          return { available: false, summary: "absent du fichier" };
        const parts: string[] = [];
        if (ui.extraction) parts.push("options d'extraction");
        if (ui.tableView) parts.push(ui.tableView.sort.key
          ? `liste triée (${ui.tableView.sort.key}, ${ui.tableView.sort.dir === "desc" ? "décroissant" : "croissant"})`
          : "tri de la liste");
        if (ui.sidebarCollapsed !== undefined) parts.push(ui.sidebarCollapsed ? "barre latérale réduite" : "barre latérale dépliée");
        return { available: true, summary: parts.join(" · ") };
      }
      case "sources": {
        if (!("custom_sources" in parsed) && !("disabled_sources" in parsed) && !("source_aliases" in parsed))
          return { available: false, summary: "absent du fichier" };
        const c = arr(parsed.custom_sources).length;
        const d = arr(parsed.disabled_sources).length;
        const al = isObj(parsed.source_aliases) ? Object.keys(parsed.source_aliases).length : 0;
        return { available: true, summary: [plural(c, "source perso", "sources persos"), d ? plural(d, "désactivée") : "", al ? plural(al, "alias", "alias") : ""].filter(Boolean).join(" · ") };
      }
      case "providers": {
        if (!("custom_providers" in parsed) && !("disabled_providers" in parsed))
          return { available: false, summary: "absent du fichier" };
        const c = arr(parsed.custom_providers).length;
        const d = arr(parsed.disabled_providers).length;
        return { available: true, summary: [plural(c, "provider perso", "providers persos"), d ? plural(d, "désactivé") : ""].filter(Boolean).join(" · ") };
      }
      case "tech_tags": {
        if (!("custom_tech_tags" in parsed) && !("disabled_tech_tags" in parsed))
          return { available: false, summary: "absent du fichier" };
        const c = arr(parsed.custom_tech_tags).length;
        const d = arr(parsed.disabled_tech_tags).length;
        return { available: true, summary: [plural(c, "tag perso", "tags persos"), d ? plural(d, "désactivé") : ""].filter(Boolean).join(" · ") };
      }
      case "groups": {
        if (!("custom_groups" in parsed)) return { available: false, summary: "absent du fichier" };
        return { available: true, summary: plural(arr(parsed.custom_groups).length, "groupe") };
      }
      case "discord": {
        const on = ap.discord_enabled ? "activé" : "désactivé";
        const wl = arr(ap.allowed_user_ids).length;
        return { available: true, summary: `bot ${on}${wl ? ` · ${plural(wl, "utilisateur autorisé", "utilisateurs autorisés")}` : ""}` };
      }
      case "interface":
        return { available: true, summary: `navigation ${ap.nav_layout ?? "—"}` };
      case "paths": {
        const n = arr(ap.output_dir_presets).length;
        return { available: true, summary: `${ap.ffmpeg_path ? "FFmpeg" : "FFmpeg non défini"}, ${plural(n, "dossier de sortie", "dossiers de sortie")}` };
      }
    }
  };

  // Export partiel : une section non choisie à l'export est grisée à l'import,
  // même si une valeur par défaut subsiste dans le fichier (config / encoding_prefs).
  const exported = readExportedSections(parsed);

  return SECTIONS.map((def) => {
    const base = info(def.id);
    if (exported && !exported.has(def.id)) return { ...def, available: false, summary: "non incluse dans l'export" };
    return { ...def, ...base };
  });
}

/** Sections choisies à l'export, ou `null` pour un export complet / ancien fichier. */
export function readExportedSections(parsed: Record<string, any>): Set<SectionId> | null {
  const list = parsed?.exported_sections;
  if (!Array.isArray(list)) return null;
  const known = new Set<string>(SECTIONS.map((s) => s.id));
  return new Set(list.filter((x): x is SectionId => typeof x === "string" && known.has(x)));
}

// ── Export partiel ──────────────────────────────────────────────────────────

/** Champs de `app_config` propres à chaque section (miroir de `merge_app_config`, Rust). */
const APP_CONFIG_FIELDS: Partial<Record<SectionId, readonly string[]>> = {
  paths: ["ffmpeg_path", "output_dir_presets", "output_dir_history", "default_output_dir"],
  discord: [
    "discord_log_channel_id", "discord_cmd_channel_id", "discord_enabled", "discord_encoding_off", "discord_notify_start",
    "discord_notify_file_done", "discord_notify_summary", "discord_notify_error",
    "discord_notify_progress", "discord_progress_interval", "discord_fields",
    "discord_custom_notes", "allowed_user_ids", "restrict_access",
    "discord_mention_user_id", "discord_mention_role_id",
    "discord_mention_on_error", "discord_mention_on_summary",
  ],
  interface: ["dark_mode", "nav_layout"],
};

/** Clés racine du fichier propres à chaque section (listes, `#[serde(default)]` côté Rust). */
const ROOT_KEYS: Partial<Record<SectionId, readonly string[]>> = {
  groups: ["custom_groups"],
  tech_tags: ["custom_tech_tags", "disabled_tech_tags"],
  providers: ["custom_providers", "disabled_providers"],
  sources: ["custom_sources", "disabled_sources", "source_aliases"],
};

/** Clés du bloc `ui` propres à chaque section. */
const UI_KEYS: Partial<Record<SectionId, readonly string[]>> = {
  encode_presets: ["encode_presets", "builtin_hidden", "builtin_overrides", "default_preset_id"],
  shortcuts: ["shortcuts"],
  appearance: ["theme", "appearance"],
  workspace: ["extraction", "table_view", "sidebar_collapsed"],
};

/**
 * Retire d'un export complet tout ce qui n'est pas dans `keep`, et note les sections
 * retenues dans `exported_sections`.
 *
 * - Les champs retirés de `app_config` retombent sur leur défaut à la relecture
 *   (`#[serde(default)]` sur la structure) ; les listes racine aussi.
 * - `app_config` et `encoding_prefs` restent toujours présents (le fichier doit rester
 *   un export valide). Les sections « naming_encoding » / « languages » ne vivent que dans
 *   `encoding_prefs` : décochées, leurs valeurs restent dans le fichier mais sont ignorées
 *   à l'import (voir `exported_sections`).
 * - Le token Discord et le bloc `detection` (clé TMDB) ne sont jamais exportés, quelle que soit la sélection.
 */
export function filterExport(full: Record<string, any>, keep: ReadonlySet<SectionId>): Record<string, any> {
  const out: Record<string, any> = JSON.parse(JSON.stringify(full));

  for (const [section, fields] of Object.entries(APP_CONFIG_FIELDS) as [SectionId, readonly string[]][]) {
    if (keep.has(section) || !isObj(out.app_config)) continue;
    for (const f of fields) delete out.app_config[f];
  }
  for (const [section, keys] of Object.entries(ROOT_KEYS) as [SectionId, readonly string[]][]) {
    if (keep.has(section)) continue;
    for (const k of keys) delete out[k];
  }

  const ui: Record<string, any> = isObj(out.ui) ? out.ui : {};
  for (const [section, keys] of Object.entries(UI_KEYS) as [SectionId, readonly string[]][]) {
    if (keep.has(section)) continue;
    for (const k of keys) delete ui[k];
  }
  if (!keep.has("naming_encoding")) delete ui.active_preset_id; // suit les réglages d'encodage
  out.ui = ui;

  if (!keep.has("audio_presets") && isObj(out.encoding_prefs)) out.encoding_prefs.audio_presets = [];

  if (isObj(out.app_config)) {
    out.app_config.discord_bot_token = "";
    // Détection distante : réglages ET clé TMDB ne voyagent jamais (le backend les retire déjà).
    delete out.app_config.detection;
  }
  out.exported_sections = SECTIONS.map((s) => s.id).filter((id) => keep.has(id));
  return out;
}

/** État initial des cases : cochées si par défaut ET disponibles. */
export function defaultSelection(previews: SectionPreview[]): Record<SectionId, boolean> {
  const out = {} as Record<SectionId, boolean>;
  for (const p of previews) out[p.id] = p.available && p.defaultChecked;
  return out;
}