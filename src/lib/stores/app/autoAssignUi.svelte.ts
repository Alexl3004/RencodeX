// État d'ouverture de la modale « Attribution automatique des presets » (lot 4). Store séparé, comme batchSummaryUi :
// le menu (MenuBar) l'ouvre, la page la monte, sans que l'un connaisse l'autre.

let opened = $state(false);

export const autoAssignUi = {
  get opened() { return opened; },
  open() { opened = true; },
  close() { opened = false; },
};
