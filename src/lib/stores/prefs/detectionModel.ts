/**
 * Paramètres › Détection : logique pure (aucune dépendance Svelte / Tauri), testable seule.
 *
 * Miroir TS de `DetectionConfig` (`models.rs`, champs en snake_case, sans renommage serde) et de
 * `CacheStats` (`services/metadata/cache.rs`). Aucune décision de type de contenu ici : cette page ne
 * fait que régler l'interrogation de la base et montrer l'état du cache.
 */

export interface DetectionConfig {
  /** Interrupteur général. La base n'est interrogée que si `enabled` ET une clé est présente. */
  enabled: boolean;
  /** Clé API TMDB (v3). En clair en mémoire ; chiffrée (DPAPI) sur disque par le Rust ; jamais exportée. */
  tmdb_api_key: string;
  ttl_found_days: number;
  ttl_miss_days: number;
  /** Détection coupée : reconnaître quand même les titres déjà en cache (aucun accès réseau). */
  use_cache_when_disabled: boolean;
}

export const DETECTION_DEFAULTS: Readonly<DetectionConfig> = {
  enabled: false,
  tmdb_api_key: "",
  ttl_found_days: 90,
  ttl_miss_days: 7,
  use_cache_when_disabled: true,
};

/** Statistiques du cache (`get_metadata_cache_stats`). */
export interface CacheStats {
  entries: number;
  /** Secondes Unix de la plus ancienne ligne ; `null` si le cache est vide. */
  oldest_fetched_at: number | null;
  /** Somme des longueurs des colonnes texte : un ordre de grandeur, pas la taille du fichier SQLite. */
  size_bytes: number;
}

function positiveInt(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.floor(v) : fallback;
}

/** Bloc `detection` de `load_config` (absent, partiel ou mal typé → valeurs d'usine pour les champs manquants). */
export function parseDetection(raw: unknown): DetectionConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    enabled: r.enabled === true,
    tmdb_api_key: typeof r.tmdb_api_key === "string" ? r.tmdb_api_key : "",
    ttl_found_days: positiveInt(r.ttl_found_days, DETECTION_DEFAULTS.ttl_found_days),
    ttl_miss_days: positiveInt(r.ttl_miss_days, DETECTION_DEFAULTS.ttl_miss_days),
    use_cache_when_disabled: typeof r.use_cache_when_disabled === "boolean" ? r.use_cache_when_disabled : DETECTION_DEFAULTS.use_cache_when_disabled,
  };
}

/** La base peut être interrogée : activée ET clé non vide (même règle que `DetectionConfig::is_active` côté Rust). */
export function isDetectionActive(c: Pick<DetectionConfig, "enabled" | "tmdb_api_key">): boolean {
  return c.enabled && c.tmdb_api_key.trim() !== "";
}

/** `current` = config complète lue (`load_config`) ; le reste de la config est conservé, seul `detection` change. */
export function withDetection(current: Record<string, unknown>, patch: Partial<DetectionConfig>): Record<string, unknown> {
  return { ...current, detection: { ...parseDetection(current.detection), ...patch } };
}

/** Libellé de l'état de la détection (ligne « Activation »). */
export function activationStatus(c: Pick<DetectionConfig, "enabled" | "tmdb_api_key">): string {
  if (!c.enabled) return "Désactivée : le type de contenu est déduit du nom et des pistes (aucun accès réseau).";
  if (c.tmdb_api_key.trim() === "") return "Activée, mais sans clé API : aucune requête n'est envoyée.";
  return "Active : les titres analysés sont recherchés sur TMDB (le réseau n'attend jamais l'analyse).";
}

const NBSP = "\u00A0";

/** « 12 345 » avec espace insécable (indépendant de la locale du moteur JS). */
export function formatCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** « ≈ 12 Ko de données » : arrondi au Ko supérieur, 0 seulement pour un cache vide. */
export function formatCacheSize(bytes: number): string {
  const b = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const ko = b === 0 ? 0 : Math.max(1, Math.round(b / 1024));
  return `≈${NBSP}${formatCount(ko)}${NBSP}Ko de données`;
}

/** « 0 entrée », « 1 entrée », « 1 234 entrées ». */
export function formatEntries(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return `${formatCount(v)}${NBSP}${v > 1 ? "entrées" : "entrée"}`;
}

/** « 90 jours si trouvé · 7 jours sinon ». */
export function formatTtl(c: Pick<DetectionConfig, "ttl_found_days" | "ttl_miss_days">): string {
  const d = (n: number) => `${n}${NBSP}${n > 1 ? "jours" : "jour"}`;
  return `${d(c.ttl_found_days)} si trouvé · ${d(c.ttl_miss_days)} sinon`;
}

/** Attribution exigée par TMDB : texte anglais officiel, à ne pas modifier. */
export const TMDB_ATTRIBUTION_EN = "This product uses the TMDB API but is not endorsed or certified by TMDB.";
/** Traduction française, affichée sous le texte officiel. */
export const TMDB_ATTRIBUTION_FR = "Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.";
