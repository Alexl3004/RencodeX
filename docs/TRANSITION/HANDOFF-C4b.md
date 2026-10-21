# HANDOFF — après C4b

## Statut
C4b terminé : Configuration multi gagne le bloc « Langues à conserver » (Conserver / Forcer, chips, UND groupé). **Rien n'est écrit** (le brouillon reste local). Mono inchangé ; blocs Type / Préréglage de C4a intacts.
Tests purs : `configModel.test.ts` = 59 cas verts (lanceur maison ; `npm test` + `svelte-check` à lancer en local). `check:style` : seul `BotConfig.svelte` échoue (pré-existant).

## Fichiers
- ÉTENDU `src/lib/inspector/configModel.ts` + `tests/configModel.test.ts`
- NOUVEAU `src/ui/inspector/ConfigLangsBlock.svelte`, `src/ui/inspector/LangChip.svelte`
- MODIFIÉ `src/ui/inspector/ConfigurationTab.svelte`

## Brouillon
`PendingConfig { typeOverride?: ProfileKey | "auto"; presetOverride?: string | null; langsOverride?: { audio: string[]; subs: string[] }; undAudioLang?: string | null; undSubsLang?: string | null }`.
Champ absent = Conserver / aucune assignation. Plus de flags `assignUnd*`. Reset inchangé (signature des cibles, retour mono) : l'objet entier est jeté. Repasser les langues en Conserver efface aussi les deux champs UND (`withoutLangs`).

## UND multi = assignation groupée
**Extension assumée du mono**, qui reste piste par piste (`UndSubmenu` : une langue par piste `und`, écrite dans `audioOverrides[path][streamIndex]` / `subOverrides[...]`). En multi : une langue par type de piste, pour toutes les pistes sans langue de la sélection. Select visible en Forcer seulement ; « — ne pas assigner — » = null ; désactivé si N = 0 ; compteur « N pistes audio sans langue seront assignées à Français (FRE) » ; pas de confirmation.
« Sans langue » = `und` ou vide. Les pistes déjà corrigées une à une en mono (override présent) ne sont PAS comptées.

## Pour C4c
- UND → `audioOverrides[path][streamIndex]` / `subOverrides[path][streamIndex]` = langue choisie, pour chaque piste sans langue (hors override existant) de chaque fichier éligible. `undAudioLang` null/absent → aucune écriture. Piste sans index valide → ignorer sans lever. Compteur appliqué = compteur affiché (`countUndAudio` / `countUndSubs`).
- **À définir** : si la langue choisie existe déjà sur une autre piste du même fichier (doublon) — ignorer, refuser ou laisser faire ?
- Langues → `setFileLangSel` (sélection par fichier ; `encoder.setFileLangSel` est enregistré dans l'historique). Les chips actives du brouillon = sélection à écrire pour chaque fichier éligible ; sans `langsOverride`, ne rien écrire.
- Ordre d'écriture : UND d'abord, puis sélection de langues (les codes assignés sont alors des langues effectives).
- Undo : un seul pas pour Type + Préréglage + Langues + UND (`recordHistory` une fois ; `encoder.setFileLangSel` est « recorded » : vérifier qu'il n'empile pas un pas par fichier — `_recordOpen` existe dans `encoder.svelte.ts`).
- Éligibilité : `lockedSummary` / `canSetFilePreset` ; pour les langues, vérifier la règle du store avant d'écrire (non examinée en C4b).
- Compteurs « N appliqués, M ignorés » à calculer par type de modification.
