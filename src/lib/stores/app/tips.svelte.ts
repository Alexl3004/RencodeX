// tips.svelte.ts — conseils affichés une fois, au bon moment (règles et textes : `tipsModel.ts` ; rendu : `ui/TipCard.svelte`).
// Éteints par défaut : l'assistant de premier lancement et la visite guidée les allument (`arm`), « Ne plus montrer de
// conseils » les éteint tous. Enregistré localement.

import { parseTips, type TipId } from "./tipsModel";

const KEY = "rencodeX:tips";

function load() {
  try { return parseTips(localStorage.getItem(KEY)); } catch { return parseTips(null); }
}

function createTips() {
  const saved = load();
  let on = $state(saved.on);
  let seen = $state<TipId[]>(saved.seen);

  /** Hauteur du bandeau affiché : les messages (NoticeBar) se posent au-dessus. */
  let height = $state(0);

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ on, seen })); } catch { /* stockage indisponible : vaut pour la session */ }
  }

  return {
    get height() { return height; },
    set height(v: number) { height = v; },
    get on() { return on; },
    get seen(): readonly TipId[] { return seen; },
    /** Allume les conseils et les remet tous à voir. */
    arm() { on = true; seen = []; save(); },
    markSeen(id: TipId) { if (!seen.includes(id)) { seen = [...seen, id]; save(); } },
    turnOff() { on = false; save(); },
  };
}

export const tips = createTips();
