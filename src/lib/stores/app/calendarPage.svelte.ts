// calendarPage.svelte.ts — page « Calendrier » affichée ou non dans la barre de gauche (Paramètres › Apparence).
// Affichée par défaut, choix gardé localement. Masquée, elle reste accessible par la recherche et son raccourci.
const KEY = "rencodex.calendarPage.hidden";

function read(): boolean {
  try { return typeof localStorage === "undefined" || localStorage.getItem(KEY) !== "1"; } catch { return true; }
}
let shown = $state(read());

export const calendarPage = {
  get shown() { return shown; },
  set(v: boolean) {
    shown = v;
    try { localStorage.setItem(KEY, v ? "0" : "1"); } catch { /* stockage indisponible : vaut pour cette session */ }
  },
};
