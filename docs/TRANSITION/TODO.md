# TODO — Transition table + inspecteur

Légende : `[ ]` à faire · `[x]` fait · `[~]` en cours · `[!]` bloqué
Chaque sous-tâche = une session IA. Commit à la fin de chaque `[x]`.

## LOT 0 — Vérifications (aucun code)

### 0a — Raccourcis clavier
- [ ] Lire `ShortcutManager` / `shortcuts.store.svelte.ts` : Ctrl+Tab, Ctrl+Maj+Tab, Ctrl+1..6 utilisés ?
- [ ] Vérifier `nativeGuard` bloque-t-il Ctrl+Tab
- [ ] Trancher Q5 (garder Ctrl+Tab ou alternative Ctrl+PageUp/PageDown ou Alt+1..6)

### 0b — Portée des actions
- [ ] « Recalculer les noms » : globale (toolbar Plus) ou par ligne (menu) — un seul foyer
- [ ] Lire `FileToolbar.svelte` : le préréglage modifie global ou fichier ? tag Auto ?
- [ ] Foyer « Voir le rapport » (ResultSummary / onglet Infos)
- [ ] Foyer « Miniature » (onglet Aperçu)
- [ ] Sort de `FileInfoModal` / `FileFfmpegModal` / `ThumbnailModal` après migration onglets : garder ou supprimer
- [ ] Priorité icône unique Statut (Vérif / Qualité / copie H.264 / preset introuvable)
- [ ] « Monter/Descendre » vs « Premier/Dernier » : confirmer le schéma du menu
- [ ] Faisabilité « drawer pousse l'inspecteur » vs fallback zone table
- [ ] Écrire `HANDOFF.md` (10 lignes max) + commit

## LOT A — Socle

### A0 — Fondations pures
- [x] `inspector.store.svelte.ts` : targets, onglet actif, largeur ; `focusedPath` remonté (store prêt ; câblage FileTable = A1)
- [x] `inspectorPrefs.ts` : persistance largeur (modèle `tablePrefs.ts`) + tests
- [x] Helper `ProfileKey ↔ overrides` (`content_kind_override` + `animation_override`) + tests
- [ ] Commit (à faire côté dépôt : la session travaille sur un zip)

### A1 — InspectorPanel + retrait inline
- [ ] `base/Tabs.svelte` (+ test)
- [ ] `base/Splitter.svelte` (+ test, `role="separator"`, `aria-valuenow`, flèches)
- [ ] `InspectorPanel.svelte` 6 onglets vides
- [ ] Brancher dans `+page.svelte` : `table | splitter | inspecteur`
- [ ] Onglet Pistes = `TrackPanel` existant **tel quel** (pas encore réécrit)
- [ ] Retrait expansion inline (`expandedRows.ts`, `FileRow.svelte`)
- [ ] Commit

### A2 — Colonnes
- [ ] `columns.ts` : 7 colonnes (Nom, Statut, Taille, Type, Codec, Audio, Sous-titre)
- [ ] `columnWidths.ts` : réécriture en px + Nom flexible + tests
- [ ] `columns.store.svelte.ts` : clé `rencodex.fileTable.v2`, reset aux défauts
- [ ] `sortFilter.ts` : tri Type + Codec
- [ ] Signaux de ligne → Statut (1 icône max) / Nom (point « modifié »)
- [ ] Commit

## LOT B — Mono-fichier

### B1 — Onglets simples
- [ ] `InfosTab.svelte` (lecture seule, warning cliquable → Pistes filtré)
- [ ] `CommandeTab.svelte` (Copier + Exporter .bat uniquement)
- [ ] `ApercuTab.svelte` (ThumbnailModal, placeholder)
- [ ] Commit

### B2 — Pistes compact
- [ ] Extraire logique `TrackPanel` → `src/lib/inspector/` (+ tests)
- [ ] `PistesTab.svelte` : lignes compactes 320–380 px, Before/After Segmented
- [ ] Bouton « Appliquer aux fichiers de même structure » (réutilise `SimilarApplyModal`)
- [ ] Commit

### B3 — Chapitre + Configuration
- [ ] `ChapitreTab.svelte` (extrait de `TrackPanel` / `chapterEdits.ts`)
- [ ] `ConfigurationTab.svelte` mono (Type select → helper overrides, Préréglage, récap)
- [ ] Commit

### B4 — Menu réduit
- [ ] `FileContextMenu.svelte` : schéma 4 blocs (10 entrées)
- [ ] Entrées d'état conditionnelles (pas de séparateur orphelin)
- [ ] Sous-menus `fileContext/*` : retirer Preset, Kind, Lang, Und (→ onglets)
- [ ] Commit

## LOT C — Multi-fichier

### C1 — Vues multi par onglet
- [ ] Infos multi (agrégat + liste fichiers)
- [ ] Pistes multi (groupes par fichier, repli auto > 3 fichiers, filtre persistant, édition désactivée + « Éditer ce fichier »)
- [ ] Chapitre multi (fichier par fichier + état « pas de chapitres »)
- [ ] Commande multi (à plat, fichier source au-dessus, Tout copier / Tout exporter)
- [ ] Commit

### C2 — Configuration multi
- [ ] Radio Conserver/Forcer Type
- [ ] Radio Conserver/Forcer Préréglage
- [ ] Groupe « Langues à conserver » + assignation UND
- [ ] Bouton « Appliquer à la sélection » + garde-fous (désactivé sans diff, undo unique, N appliqués / M ignorés, brouillon reset si sélection change)
- [ ] Commit

## LOT D — Control bar + fenêtre + persistance

- [ ] `FileToolbar.svelte` : sélecteur préréglage large (global, codec + CRF lecture seule)
- [ ] Seuils inspecteur 380 px (≥1200) / 320 px (1100–1200)
- [ ] `tauri.conf.json` : min 1100×680, défaut 1366×820 borné zone de travail
- [ ] Drawer extraction : pousse l'inspecteur (ou fallback zone table)
- [ ] Persistance finale (`inspectorPrefs.ts`, onglet actif session)
- [ ] Commit

## LOT E — Polish

- [ ] États vides 6 onglets (« Sélectionnez un fichier », « Analyse en cours »)
- [ ] Focus clavier complet (Tab, flèches, Échap, F6, Ctrl+Tab selon Q5)
- [ ] Remap `i / a / f / p / c / Maj+I / Maj+E` → ouvrir + focaliser l'onglet
- [ ] Tooltips, animations, dernier coup de `npm run check:style`
- [ ] Commit final + merge `dev`