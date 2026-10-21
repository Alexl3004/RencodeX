# HANDOFF E2

E2 terminé. Tooltips : déjà couverts par GlobalTooltip (délégation document) ; seul cas
échappant : <option title> (PistesHeader) — traité (title déplacé sur le <select>).
Raccourcis : i/a/f/c/s ouvrent et focalisent Infos/Aperçu/Commande/Chapitre/Configuration
(inspector.focusTab) ; p = Pistes inchangé (sans focus) ; groupe « Inspecteur » dans
Paramètres › Raccourcis et Ctrl+K. s = Configuration (touche libre). L'id file-chapter-add
est conservé. Modales Info/Aperçu/FFmpeg conservées (double-clic et menu clic droit) ;
MoreSubmenu affiche encore la touche F pour la modale FFmpeg. Maj+I/Maj+E (import/export
chapitres) inchangés mais INERTES : chapterActions n'est consommé que par TrackPanel
(orphelin) ; ChapitreTab n'a pas d'import/export (« À venir »). Ctrl+E inchangé.
E3 : animations, checklist finale, suppression TrackPanel, décision sur Maj+I/Maj+E,
vérifier svelte-check et vitest en local, svelte-ignore InspectorPanel (check:style).
