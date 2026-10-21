# HANDOFF — après C4a

## Statut
C4a terminé : Configuration multi = Type + Préréglage (Conserver / Forcer) + récap agrégé avec aperçu du brouillon.
**Rien n'est écrit** (aucun setContentKind / setAnimation / setFilePreset en multi). Mono inchangé (seul le popover « Voir le détail » est sorti du bloc mono pour être partagé).
Tests purs : `configModel.test.ts` (28 cas verts via lanceur maison ; `npm test` + `svelte-check` à lancer en local). `check:style` : seul `BotConfig.svelte` échoue (pré-existant).

## Fichiers
- NOUVEAU `src/lib/inspector/configModel.ts` + `tests/configModel.test.ts`
- NOUVEAU `src/ui/inspector/ConfigMultiHeader.svelte`
- MODIFIÉ `src/ui/inspector/ConfigurationTab.svelte`

## Décisions
- Format « distincts » : `summarizeDistinct` de infosModel (C1), via `formatDistinct` — pas de format maison.
- Brouillon : `PendingConfig { typeOverride?: ProfileKey | "auto"; presetOverride?: string | null }` ; champ absent = Conserver ; `presetOverride: null` = Par défaut. Lié à la signature des cibles (`targetsSignature`) → reset automatique sans `$effect`.
- Récap agrégé : lignes de `profileRecap` (Vidéo, Vitesse, AQ, Multipass, Dolby Vision, Audio, Conteneur, Titres pistes), pas la maquette (pas de Résolution / Sous-titres dans le récap).
- Aperçu « Forcer type » : rejoue `prefs.autoPresetFor` (lecture seule) sauf préréglage manuel, comme `assignContentKind`.

## Pour C4b
- Ajouter `langsOverride` à `PendingConfig` (+ `hasPending`), 3e bloc avec le même `Segmented` Conserver/Forcer.
- Les langues sont déjà par fichier (hors préréglage) : l'aperçu n'a pas à passer par le récap.

## Pour C4c
- Écriture : `encoder.setContentKind` + `encoder.setAnimation` (deux appels, cf. mono) et `encoder.setFilePreset(paths, id)` ; non-éligibles ignorés par le store (`canSetContentKind` / `canSetFilePreset`).
- Undo : `encoder.recordHistory(label)` avant écriture (snapshot de `filesStore`), un seul pas par Appliquer ; `undoEntry(id)` pour l'annulation ciblée.
- Verrous : `lockedSummary` (encoding / queued / done) ; « Appliquer » désactivé si 0 fichier éligible.
