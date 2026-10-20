-- Codec vidéo utilisé pour l'encodage : 'hevc' (hevc_nvenc) ou 'h264' (h264_nvenc).
-- Les lignes existantes (tous encodés en HEVC avant cette migration) reçoivent 'hevc'.
-- Chaque ALTER est ignoré par db::apply_migrations si la colonne existe déjà (idempotent).
ALTER TABLE encoded_files ADD COLUMN video_codec TEXT NOT NULL DEFAULT 'hevc';
