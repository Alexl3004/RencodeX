# HANDOFF — après A0

## Statut
A0 (fondations pures) terminé : 3 modules + store + tests, aucun composant. `npm test` : 870 verts (789 avant + 81).
`check:style` ROUGE avant comme après A0 (dette existante : `BotConfig.svelte`, raw-button 5 > 2 autorisés) ; mes fichiers sont des `.ts`, hors de son périmètre. `svelte-check` : 1 erreur existante (`filePreset.test.ts`, `videoCodec` manquant). Aucun des deux n'est touché. Pas de commit (source = zip).

## Fichiers
- `src/lib/inspector/inspectorModel.ts` — onglets (6, ordre acté), `computeInspectorTargets`, `inspectorMode`
- `src/lib/inspector/inspectorPrefs.ts` — largeur : bornes, défauts 320/380, load/save/sanitize (`rencodex.inspector.v1`)
- `src/lib/inspector/profileOverrides.ts` — `overridesFromProfileKey`, `profileKeyFromOverrides`, `AUTO_OVERRIDES`, `profileSelectOptions`
- `src/lib/stores/app/inspector.store.svelte.ts` — `inspector` : `focusedPath`, `targets`, `mode`, `activeTab`, `width`, `viewportWidth`
- Tests : `src/lib/inspector/tests/{inspectorModel,inspectorPrefs,profileOverrides}.test.ts`, `src/lib/stores/tests/inspector.store.test.ts`
- Docs : `TODO.md` (A0 coché, sauf Commit), ce fichier

## Décisions
- Cibles : union `selectedForEncoding` ∪ `selectedForState` si non vide, sinon `[focusedPath]`, sinon `[]`. Ordre de la file, sans doublon, chemins périmés écartés. `selectedForExtraction` n'est pas un paramètre. Une seule case cochée = mono sur cette case, même si le focus est ailleurs.
- Largeur : défaut 380 (fenêtre ≥ 1200) / 320 (< 1200). ⚠️ Maximum choisi par moi, absent du CONTEXT : 480 (≥ 1200) / 380 (< 1200), min 320. À valider. On stocke la largeur DEMANDÉE ; le bornage se fait à la lecture (réduire puis agrandir la fenêtre ne perd rien).
- Onglet actif : mémoire du lancement, jamais écrit en localStorage. ⚠️ La « clé replié » du CONTEXT (§9) n'est PAS créée (inspecteur non repliable en v1) ; ajout trivial si voulu.
- Helper : Film/Série forcent `animation_override = false` (sinon un dossier « Animation » garde le profil d'animation) ; Animé met `animation_override = null` ; `profileKeyFromOverrides` renvoie `null` si indéterminé → utiliser `detectProfileKey(file)`. Contrat testé contre `detectProfileKey` sur 4 fichiers « hostiles » × 5 clés.

## Pour la suite
- A1 : remplacer le `focusedPath` local de `FileTable.svelte` (lignes ~255-448, 1024) par `inspector.focusedPath` ; appeler `inspector.setViewportWidth(window.innerWidth)` au montage et au resize depuis `+page.svelte`.
- B3 : `filesStore.setContentKind` et `setAnimation` sont deux appels séparés (`presetAssign.ts`). ⚠️ À vérifier : un changement de Type doit rester UN seul pas d'undo et ne rejouer qu'une fois les préréglages automatiques.

## Prochaine sous-tâche
A1 — `base/Tabs` + `base/Splitter` (+ tests), `InspectorPanel` 6 onglets vides, branchement `table | splitter | inspecteur` dans `+page.svelte`, Pistes = `TrackPanel` existant tel quel, retrait de l'expansion inline.
