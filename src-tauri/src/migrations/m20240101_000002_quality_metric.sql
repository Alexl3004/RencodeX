-- Score de qualité optionnel (VMAF / SSIM) calculé après l'encodage.
-- NULL = non demandé ou non calculé (bases existantes, option désactivée).
-- Chaque ALTER est ignoré par db::apply_migrations si la colonne existe déjà (idempotent).
ALTER TABLE encoded_files ADD COLUMN quality_metric TEXT;
ALTER TABLE encoded_files ADD COLUMN quality_score REAL;
ALTER TABLE encode_sessions ADD COLUMN quality_metric TEXT;
ALTER TABLE encode_sessions ADD COLUMN quality_score REAL;
