-- Cache des métadonnées distantes (phase 2 : détection du type de contenu).
-- Une ligne = une requête de recherche déjà faite (titre normalisé + type), avec ses candidats.
-- Donnée dérivée et jetable : purgée par « Vider le cache » et par la réinitialisation globale,
-- jamais exportée. Les erreurs réseau ne sont JAMAIS écrites ici (état en mémoire uniquement).
--
-- cache_key       : provider + media_type + titre normalisé (+ année si elle a servi à la requête).
-- media_type      : 'movie', 'tv', ou 'any' quand le type du fichier est inconnu.
-- status          : 'found' (candidats dans payload_json) ou 'not_found' (miss mémorisé).
-- payload_json    : 5 à 8 candidats compacts ; '[]' pour un miss.
-- schema_version  : version du format de payload_json (une ligne d'une autre version est ignorée).
-- fetched_at, expires_at, last_used_at : secondes Unix UTC. expires_at est calculé à l'écriture
--                   (found : TTL long, not_found : TTL court). last_used_at sert l'éviction LRU.
-- Tout est idempotent : CREATE ... IF NOT EXISTS, rejouable à chaque démarrage.
CREATE TABLE IF NOT EXISTS metadata_cache (
    cache_key       TEXT    NOT NULL PRIMARY KEY,
    provider        TEXT    NOT NULL,
    media_type      TEXT    NOT NULL CHECK (media_type IN ('movie', 'tv', 'any')),
    query_title     TEXT    NOT NULL,
    status          TEXT    NOT NULL CHECK (status IN ('found', 'not_found')),
    payload_json    TEXT    NOT NULL DEFAULT '[]',
    schema_version  INTEGER NOT NULL DEFAULT 1,
    fetched_at      INTEGER NOT NULL,
    expires_at      INTEGER NOT NULL,
    last_used_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_metadata_cache_expires ON metadata_cache (expires_at);

CREATE INDEX IF NOT EXISTS idx_metadata_cache_last_used ON metadata_cache (last_used_at);
