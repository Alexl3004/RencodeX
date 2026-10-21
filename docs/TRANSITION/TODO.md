# TODO — Transition table + inspecteur

Légende : `[ ]` à faire · `[x]` fait · `[~]` en cours · `[!]` bloqué
Chaque sous-tâche = une session IA. Commit à la fin de chaque `[x]`.

## LOT 0 — Vérifications (aucun code)

### 0a — Raccourcis clavier
- [x] Lire `ShortcutManager` / `shortcuts.store.svelte.ts` : Ctrl+Tab, Ctrl+Maj+Tab, Ctrl+1..6 utilisés ?
- [x] Vérifier `nativeGuard` bloque-t-il Ctrl+Tab
- [x] Trancher Q5 (garder Ctrl+Tab ou alternative Ctrl+PageUp/PageDown ou Alt+1..6)

### 0b — Portée des actions
- [x] « Recalculer les noms » : globale (toolbar Plus) ou par ligne (menu) — un seul foyer
- [x] Lire `FileToolbar.svelte` : le préréglage modifie global ou fichier ? tag Auto ?
- [x] Foyer « Voir le rapport » (ResultSummary / onglet Infos)
- [x] Foyer « Miniature » (onglet Aperçu)
- [x] Sort de `FileInfoModal` / `FileFfmpegModal` / `ThumbnailModal` après migration onglets : garder ou supprimer
- [x] Priorité icône unique Statut (Vérif / Qualité / copie H.264 / preset introuvable)
- [x] « Monter/Descendre » vs « Premier/Dernier » : confirmer le schéma du menu
- [x] Faisabilité « drawer pousse l'inspecteur » vs fallback zone table
- [x] Écrire `HANDOFF.md` (10 lignes max) + commit

## LOT A — Socle

### A0 — Fondations pures
- [x] `inspector.store.svelte.ts` : targets, onglet actif, largeur ; `focusedPath` remonté (store prêt ; câblage FileTable = A1)
- [x] `inspectorPrefs.ts` : persistance largeur (modèle `tablePrefs.ts`) + tests
- [x] Helper `ProfileKey ↔ overrides` (`content_kind_override` + `animation_override`) + tests
- [ ] Commit (à faire côté dépôt : la session travaille sur un zip)

### A1 — InspectorPanel + retrait inline
- [x] `base/Tabs.svelte` (+ test)
- [x] `base/Splitter.svelte` (+ test, `role="separator"`, `aria-valuenow`, flèches)
- [x] `InspectorPanel.svelte` 6 onglets vides
- [x] Brancher dans `+page.svelte` : `table | splitter | inspecteur`
- [x] Onglet Pistes = `TrackPanel` existant **tel quel** (pas encore réécrit)
- [x] Retrait expansion inline (`expandedRows.ts`, `FileRow.svelte`)
- [ ] Commit

### A2 — Colonnes
- [x] `columns.ts` : 7 colonnes (Nom, Statut, Taille, Type, Codec, Audio, Sous-titre)
- [x] `columnWidths.ts` : réécriture en px + Nom flexible + tests
- [x] `columns.store.svelte.ts` : clé `rencodex.fileTable.v2`, reset aux défauts
- [x] `sortFilter.ts` : tri Type + Codec
- [x] Signaux de ligne → Statut (1 icône max) / Nom (point « modifié »)
- [ ] Commit

## LOT B — Mono-fichier

### B1 — Onglets simples
- [x] `InfosTab.svelte` (lecture seule, warning cliquable → Pistes filtré)
- [x] `CommandeTab.svelte` (Copier + Exporter .bat uniquement)
- [x] `ApercuTab.svelte` (ThumbnailModal, placeholder)
- [ ] Commit

### B2 — Pistes compact
- [x] Extraire logique `TrackPanel` → `src/lib/inspector/` (+ tests)
- [x] `PistesTab.svelte` : lignes compactes 320–380 px, Before/After Segmented
- [x] Bouton « Appliquer aux fichiers de même structure » (réutilise `SimilarApplyModal`)
- [ ] Commit

### B3 — Chapitre + Configuration
- [x] `ChapitreTab.svelte` (extrait de `TrackPanel` / `chapterEdits.ts`)
- [x] `ConfigurationTab.svelte` mono (Type select → helper overrides, Préréglage, récap)
- [ ] Commit

### B4 — Menu réduit
- [x] `FileContextMenu.svelte` : schéma 4 blocs (10 entrées)
- [x] Entrées d'état conditionnelles (pas de séparateur orphelin)
- [x] Sous-menus `fileContext/*` : retirer Preset, Kind, Lang, Und (→ onglets)
- [ ] Commit

## LOT C — Multi-fichier

### C1 — Vues multi par onglet
- [x] Infos multi (agrégat + liste fichiers)
- [x] Pistes multi (groupes par fichier, repli auto > 3 fichiers, filtre persistant, édition désactivée + « Éditer ce fichier »)
- [x] Chapitre multi (fichier par fichier + état « pas de chapitres »)
- [x] Commande multi (à plat, fichier source au-dessus, Tout copier / Tout exporter)
- [ ] Commit

### C2 — Configuration multi
- [x] Radio Conserver/Forcer Type
- [x] Radio Conserver/Forcer Préréglage
- [x] Groupe « Langues à conserver » + assignation UND
- [x] Bouton « Appliquer à la sélection » + garde-fous (désactivé sans diff, undo unique, N appliqués / M ignorés, brouillon reset si sélection change)
- [ ] Commit

## LOT D — Control bar + fenêtre + persistance

- [x] `FileToolbar.svelte` : sélecteur préréglage large (global, codec + CRF lecture seule)
- [x] Seuils inspecteur 380 px (≥1200) / 320 px (1100–1200)
- [x] `tauri.conf.json` : min 1100×680, défaut 1366×820 borné zone de travail
- [x] Drawer extraction : pousse l'inspecteur (ou fallback zone table)
- [x] Persistance finale (`inspectorPrefs.ts`, onglet actif session)
- [ ] Commit

## LOT E — Polish

- [x] États vides 6 onglets (« Sélectionnez un fichier », « Analyse en cours »)
- [x] Focus clavier complet (Tab, flèches, Échap, F6, Ctrl+Tab selon Q5)
- [x] Remap `i / a / f / p / c / Maj+I / Maj+E` → ouvrir + focaliser l'onglet
- [x] Tooltips (déjà couverts par GlobalTooltip), animations, dernier coup de `npm run check:style`
- [ ] Commit final + merge `dev`

### E3 — Animations + orphelins + clôture
- [x] Animations d'état (onglets inspecteur, popovers barre d'outils, groupes, select Forcer, drawer via motionMs, palette instantanée)
- [x] Suppression `TrackPanel`, `TrackSourceView`, `ThumbnailModal` ; `FileInfoModal` / `FileFfmpegModal` conservées (foyers documentés)
- [x] Checklist : `npm test` vert (1279), `svelte-check` 0 erreur, `check:style` seul `BotConfig.svelte`
- [x] `HANDOFF.md` de clôture
- [ ] Commit (côté dépôt)

## Après la transition (dettes — voir HANDOFF.md)
- [ ] Maj+I / Maj+E : implémenter l'import/export dans `ChapitreTab` ou retirer raccourcis + `chapterActions`
- [ ] `p` : focus dans l'onglet Pistes (migrer `openTracksFocused` sur `focusTab`)
- [ ] Supprimer `trackSelection` / `trackViews` si sans usage (vérifier les tests)
- [ ] Retirer la prop morte `oninfo` (FileContextMenu) ; corriger la touche `F` affichée dans `MoreSubmenu`
- [ ] `BotConfig.svelte` : raw-button 5 > 2
