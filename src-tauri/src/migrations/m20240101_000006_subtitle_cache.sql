-- Cache des recherches de sous-titres OpenSubtitles (phase 1b).
-- Une ligne = une recherche déjà faite (clé canonique de la requête) avec ses résultats.
-- Donnée dérivée et jetable : purgée par « Vider le cache », jamais exportée. Les erreurs réseau
-- ne sont JAMAIS écrites ici. Les fichiers .srt téléchargés ne sont pas dans cette table (cache disque).
--
-- cache_key    : clé canonique de la requête (champs triés alphabétiquement).
-- request_json : la requête d'origine (diagnostic).
-- result_json  : tableau de résultats (contrat shared/opensubtitles_result_contract.json), '[]' pour un miss.
-- status       : 'found' (TTL 7 jours) ou 'not_found' (TTL 24 h).
-- fetched_at, expires_at : secondes Unix UTC, expires_at calculé à l'écriture.
-- Idempotent : rejouable à chaque démarrage.
CREATE TABLE IF NOT EXISTS subtitle_search_cache (
    cache_key     TEXT    NOT NULL PRIMARY KEY,
    request_json  TEXT    NOT NULL,
    result_json   TEXT    NOT NULL DEFAULT '[]',
    status        TEXT    NOT NULL CHECK (status IN ('found', 'not_found')),
    fetched_at    INTEGER NOT NULL,
    expires_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subtitle_search_cache_expires ON subtitle_search_cache (expires_at);
