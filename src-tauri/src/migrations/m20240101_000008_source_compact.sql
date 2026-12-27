-- Source déjà compacte (HEVC / AV1 à faible débit) : 1 = oui, 0 = non, NULL = inconnu (fichier encodé avant cette
-- migration). Réencodée, une telle source ne gagne presque rien : son estimation ne doit pas venir des autres.
-- ALTER ignoré par db::apply_migrations si la colonne existe déjà (idempotent).
ALTER TABLE encoded_files ADD COLUMN source_compact INTEGER;
