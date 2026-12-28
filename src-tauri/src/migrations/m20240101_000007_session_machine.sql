-- Récap machine de chaque lot (moyennes et maximums mesurés pendant l'encodage, pauses exclues) :
-- températures en °C, charges en %. NULL = valeur illisible, ou lot fait avant cette migration.
-- Chaque ALTER est ignoré par db::apply_migrations si la colonne existe déjà (idempotent).
ALTER TABLE encode_sessions ADD COLUMN cpu_temp_avg_c INTEGER;
ALTER TABLE encode_sessions ADD COLUMN cpu_temp_max_c INTEGER;
ALTER TABLE encode_sessions ADD COLUMN cpu_load_avg_pct INTEGER;
ALTER TABLE encode_sessions ADD COLUMN gpu_temp_avg_c INTEGER;
ALTER TABLE encode_sessions ADD COLUMN gpu_temp_max_c INTEGER;
ALTER TABLE encode_sessions ADD COLUMN gpu_load_avg_pct INTEGER;
ALTER TABLE encode_sessions ADD COLUMN encoder_load_avg_pct INTEGER;
