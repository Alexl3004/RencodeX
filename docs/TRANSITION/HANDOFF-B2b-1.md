# HANDOFF — après B2b-1

## Statut
B2b-1 (logique pure de l'UI compacte) terminé : 3 modules + 3 fichiers de tests, aucun composant, rien de branché.
Aucun fichier existant modifié (`tracksModel.ts`, `tracksEdits.ts`, `trackEdits.ts`, `.svelte` intacts).
Tests écrits avec vitest ET exécutés en session après `npm ci` : 64 fichiers / 1112 tests verts, dont les 3 nouveaux fichiers.
⚠️ À revérifier en local avant merge (`npm test`), l'environnement de session n'étant pas le vôtre.
`check:style` : seul échec = `BotConfig.svelte` (pré-existant, raw-button 5 > 2). Pas de commit (source = zip).

## Fichiers
- `src/lib/inspector/tracksFilters.ts` — `TrackFilter`, `TrackSort`, `filterTracks`, `sortTracks`, `applyFilterAndSort`, `emptyFilter`, `defaultSort`
- `src/lib/inspector/trackDelta.ts` — `TrackDelta`, `computeDelta`, `hasDelta`
- `src/lib/inspector/tracksValidate.ts` — `validateLang`, `validateName`, `normalizeLangInput` (+ type `Validation`)
- Tests : `src/lib/inspector/tests/{tracksFilters,trackDelta,tracksValidate}.test.ts`

## Décisions
- **validateName** : ne rejette que les caractères de contrôle (Unicode Cc = `char::is_control` de `sanitize_metadata_text` côté Rust). `""` valide (un titre vide supprime le tag). Aucune longueur max (aucune n'existe dans le projet). « Sans titre » reste un placeholder d'UI.
- **validateLang** : `/^[a-z]{3}$/` après `trim().toLowerCase()`. `und` accepté. `""` refusé pour une SAISIE (les lectures le tolèrent toujours comme « und »). `normalizeLangInput` (ajout, hors liste demandée) renvoie la forme à écrire : l'UI doit écrire cette valeur, pas la saisie brute.
- **kinds vs vidéo** : `kinds` filtre les pistes non-vidéo ; la vidéo n'est jamais filtrée par `kinds`. `kinds` défini et non vide → vidéo exclue ; absent ou vide → tout passe. `includedOnly` laisse passer la vidéo. `langs` s'applique aussi à la vidéo (`""` ≡ `und`, casse ignorée).
- **computeDelta** : champs `lang, title, default, forced, commentary, original, sdh, ad, included, codec` (ordre fixe, seuls les écarts sont renvoyés). `codec` = `output.text` (codec + canaux), audio seulement. Vidéo = « non éditable » : `lang` et `title` seulement.
- **Tris** : `lang` trie sur le libellé affiché (`langLabel`, repli sur le code) ; `title` insensible casse/accents, chiffres en ordre numérique ; `kind` = vidéo < audio < sous-titre ; stable en asc comme en desc.

## Dette technique
LANG_RE dupliqué dans `langTags.ts` et `defaultAudio.ts` (et maintenant un troisième regex local dans `tracksValidate.ts`) : extraction commune à planifier dans un lot à part (pas B2b, pas C).

## Pour la suite
B2b-2 (PisteCard) et B2b-3 (PistesTab) : voir les points de vigilance du message de livraison.
