// personalDefault.svelte.ts — « Vidéos personnelles » choisi dans l'assistant : une vidéo sans signe d'une vraie œuvre est
// alors une vidéo personnelle, et non un film. Préférence locale, lue par `looksPersonal`.
const KEY = "rencodex.personalVideos";

function read(): boolean {
  try { return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1"; } catch { return false; }
}
let on = $state(read());

export const personalDefault = {
  get on() { return on; },
  set(v: boolean) {
    on = v;
    try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* stockage indisponible : vaut pour cette session */ }
  },
};
