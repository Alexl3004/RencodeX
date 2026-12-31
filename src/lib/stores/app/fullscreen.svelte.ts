// fullscreen.svelte.ts — plein écran de la fenêtre (lecteur agrandi). La vue concernée couvre toute la fenêtre tant que
// `on` est vrai. Windows peut aussi en sortir de son côté (Alt+Tab, Win+↓…) : relu à chaque changement de taille.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { appLog } from "#lib/stores/app/appLog";

class Fullscreen {
  on = $state(false);

  async set(v: boolean): Promise<void> {
    if (v === this.on) return;
    try {
      await getCurrentWindow().setFullscreen(v);
      this.on = v;
    } catch (e) {
      appLog(`Plein écran impossible : ${e}`, "warn");
    }
  }
  toggle(): void { void this.set(!this.on); }

  /** Suit la fenêtre ; rend l'arrêt du suivi. */
  watch(): () => void {
    let stop: (() => void) | null = null;
    let ended = false;
    void (async () => {
      try {
        const un = await getCurrentWindow().onResized(async () => {
          if (this.on && !(await getCurrentWindow().isFullscreen())) this.on = false;
        });
        if (ended) un(); else stop = un;
      } catch { /* hors Tauri */ }
    })();
    return () => { ended = true; stop?.(); };
  }
}

export const fullscreen = new Fullscreen();
