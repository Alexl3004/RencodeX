-- Codec vidéo de la session d'encodage : 'hevc', 'h264', ou 'mixed' (lot dont les fichiers n'ont pas
-- tous le même codec, via des préréglages par fichier). Sert à filtrer l'historique des estimations
-- de taille : H.264 produit des fichiers nettement plus gros que HEVC.
-- Les sessions existantes (toutes encodées en HEVC avant cette migration) reçoivent 'hevc'.
-- Chaque ALTER est ignoré par db::apply_migrations si la colonne existe déjà (idempotent).
ALTER TABLE encode_sessions ADD COLUMN video_codec TEXT NOT NULL DEFAULT 'hevc';
