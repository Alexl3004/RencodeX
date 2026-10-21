# HANDOFF — clôture de la transition (après E3)

## Statut
Transition « table à gauche (batch) | inspecteur à droite (fichier actif) » **terminée** (lots 0 → E3).
Checklist finale (session) : `npm test` **72 fichiers / 1279 tests verts** · `svelte-check` **0 erreur, 0 avertissement** ·
`check:style` : **seul `BotConfig.svelte` échoue** (raw-button 5 > 2, pré-existant, hors transition).
Deux dettes héritées de la transition ont été soldées en E3 : `InspectorPanel` (`svelte-ignore`, remplacé par un écouteur
`<svelte:window>` filtré sur l'inspecteur) et `filePreset.test.ts` (`videoCodec` manquant). Un test périmé de
`presetInfo.test.ts` a aussi été corrigé (voir « Tests »). Aucun comportement métier modifié.

## E2 (rappel) — raccourcis et tooltips
- `i / a / f / c / s` → onglet Infos / Aperçu / Commande / Chapitre / Configuration, **activé + focalisé**
  (`inspector.focusTab`). `p` = Pistes, inchangé (n'ajoute pas le focus). Groupe « Inspecteur » dans Paramètres › Raccourcis
  et dans Ctrl+K. L'id `file-chapter-add` est conservé (réglages utilisateur) ; `s` = `file-config` (touche libre).
- Tooltips : déjà couverts par `GlobalTooltip` (délégation sur le document). Seul cas échappant, `<option title>`
  (`PistesHeader`) : traité (le `title` est sur le `<select>`).

## E3 — Animations
Règle : animer l'ÉTAT, pas la saisie ni la sélection. Durées 100–150 ms, `var(--ease)` = `cubic-bezier(.2,0,0,1)`, toutes via
`--motion-scale` (CSS) ou `motionMs()` (JS) → respectent Paramètres › Animations (« Aucun » / « Réduit »).

| Fichier | Propriété | Durée | Easing | Justification |
|---|---|---|---|---|
| `inspector/InspectorPanel.svelte` | `opacity` + `translateX(3px→0)` du panneau (recréé via `{#key tab}`) | 120 ms | `--ease` | Bascule d'onglet de l'inspecteur : aucune transition de contenu avant. « Réduit » : fondu seul. Remet aussi le défilement à 0. |
| `FileToolbar.svelte` (`.history-popover`) | `opacity` + `scale` 0.98→1 (ouverture), 1→0.98 (fermeture) | 120 / 100 ms | `--ease` | Popover Préréglage. La classe est partagée par les 4 popovers de la barre d'outils (Ajouter, Préréglage, Sortie, Plus) : appliquée à tous par cohérence. `scale` et non `transform` (le positionneur écrit `transform`). |
| `inspector/PisteGroup.svelte` | hauteur (`slide`) | 120 ms | `cubicOut` (défaut `slide`) | Déploiement d'un groupe : corps instantané avant. |
| `inspector/ChapitreGroup.svelte` | hauteur (`slide`) | 120 ms | `cubicOut` | Idem. |
| `inspector/ConfigurationTab.svelte` | hauteur (`slide`) du `<select>` Type et du bloc Préréglage + « Voir le détail » | 120 ms | `cubicOut` | Apparition conditionnelle en mode « Forcer » : instantanée avant. |
| `extraction/ExtractionDrawer.svelte` | largeur (`slide` axe x) | 150 ms via `motionMs()` | `cubicOut` | Durée codée en dur 150 ms (ignorait « Aucun / Réduit ») : désormais pilotée par les réglages. |
| `CommandPalette.svelte` | — (`data-surface="modal"` → `"palette"`) | 0 | — | La palette héritait du fondu de modale global ; Ctrl+K doit être instantané. Aucune autre règle ne ciblait ce nom. |

**Zones non touchées (déjà conformes ou à ne pas animer)** : `PisteCard` (déjà `slide` 120 ms `motionMs`) · lignes de la table
(`FileRow` : `background` 120 ms déjà en place ; la sélection reste instantanée, par choix) · modales (`base/Modal` : fondu
120 ms + règles globales `data-m-modal`, toutes les modales passent par `Modal`) · menus (règles globales `data-m-menu`) ·
bascule Conserver/Forcer **des langues** (`ConfigLangsBlock` : échange de deux mises en page, un `slide` ferait chevaucher les
deux blocs) · focus des champs (saisie = instantané) · chevrons (`transition-transform`, 150 ms × échelle, déjà conformes).

## E3 — Suppressions
- **Supprimés** : `src/ui/fileTable/TrackPanel.svelte` (aucun import ; ne restaient que des commentaires), `src/ui/fileTable/TrackSourceView.svelte`
  (seul importeur : TrackPanel), `src/ui/modals/ThumbnailModal.svelte` (**aucun foyer** : plus de raccourci `a`, et l'entrée de menu
  n'appelait plus `onthumbnail`). Nettoyage associé : état `thumb*`, rendu et callback dans `FileTable.svelte`, prop `onthumbnail`
  de `FileContextMenu.svelte`.
- **Conservés** (foyer vérifié par grep) :
  - `FileInfoModal` — ouverte par le **double-clic sur une ligne** (`handleRowDblClick`). (Le callback `oninfo` du menu contextuel est câblé mais
    plus appelé par le menu : prop morte, laissée en place.)
  - `FileFfmpegModal` — ouverte par le menu clic droit › Plus › « Afficher la commande » (`MoreSubmenu`). Ce menu affiche encore la touche `F`
    (`ShortcutKbd file-ffmpeg`), qui mène maintenant à l'onglet Commande, pas à la modale.
  - `ChapterTimeEdit` / `ChapterTitleEdit` (ChapitreTab, FileInfoModal), `StatusPill`, `InlineRename`, `ResultSummary`, `EmptyState`, `FileRow`, `FileTableHeader` (utilisés).

## Tests
- `presetInfo.test.ts` « 3+ codecs → Variable » échouait déjà dans l'archive d'origine : `presetCodecBadge` ne renvoie que H.264/H.265
  (`VideoCodec = "hevc" | "h264"`), un 3e codec est inatteignable. Test remplacé par le comportement réel (codec inconnu rangé sous H.265) ;
  le garde-fou `MAX_CODECS` du code reste défensif, non modifié.
- `filePreset.test.ts` : `videoCodec: "hevc"` ajouté à la fixture (erreur `svelte-check` héritée de A0).

## Dettes connues (non traitées, hors périmètre)
- **Maj+I / Maj+E (import / export de chapitres) sont inertes** : ils activent Pistes et déposent une demande dans `chapterActions`, que seul
  l'ancien `TrackPanel` consommait. `ChapitreTab` n'a pas d'import/export (bouton « À venir »). Ils ne sont pas dans Ctrl+K. À trancher :
  implémenter dans `ChapitreTab` ou retirer raccourcis + `chapterActions` (`src/lib/fileTable/chapterActions.svelte.ts`, `FileTable.chapterActionFocused`).
- `p` (Pistes) n'ajoute pas le focus dans l'onglet (son handler `openTracksFocused` n'a pas été migré sur `focusTab`).
- Modules `$lib` devenus sans importeur de production après la suppression de TrackPanel : `stores/encoding/trackSelection`,
  `stores/encoding/trackViews` (vérifier leurs tests avant suppression).
- `FileContextMenu` : prop `oninfo` morte ; `MoreSubmenu` affiche `F` pour une action qui ouvre une modale.
- `check:style` : `BotConfig.svelte` (raw-button 5 > 2).
- Aucun commit : le travail s'est fait sur archive. Prévoir un commit par lot côté dépôt.
