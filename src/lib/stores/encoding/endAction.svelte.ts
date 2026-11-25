// endAction.svelte.ts — reflet de l'action de fin de file gérée côté Rust (services/end_action.rs) :
// choix du lot en cours, compte à rebours (affiché par EndActionCountdownModal) et échec éventuel.
// Le choix revient à « Rien » à la fin de chaque lot ; Discord peut le modifier (`/fin`) ou annuler le compte à rebours.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isEndActionId, type EndActionId } from "./endActionModel";

interface Countdown {
  id: number;
  action: EndActionId;
  /** Échéance (ms, horloge locale). */
  deadline: number;
}

interface Info {
  action: string;
  hibernate_available: boolean;
  countdown: { id: number; action: string; remaining_secs: number } | null;
}

class EndActionStore {
  action = $state<EndActionId>("none");
  hibernateAvailable = $state(false);
  countdown = $state.raw<Countdown | null>(null);
  /** Échec de la dernière action (affiché jusqu'à fermeture). */
  failure = $state.raw<{ action: EndActionId; detail: string } | null>(null);
  /** Horloge du compte à rebours (rafraîchie chaque seconde tant qu'il court). */
  now = $state(Date.now());

  #unlisten: UnlistenFn[] = [];
  #timer: ReturnType<typeof setInterval> | null = null;

  /** Secondes restantes du compte à rebours en cours (0 sans compte à rebours). */
  get remaining(): number {
    return this.countdown ? Math.max(0, (this.countdown.deadline - this.now) / 1000) : 0;
  }

  async init() {
    if (this.#unlisten.length) return;
    this.#unlisten.push(
      await listen<{ action: string }>("end-action-changed", (e) => {
        if (isEndActionId(e.payload.action)) this.action = e.payload.action;
      }),
      await listen<{ id: number; action: string; secs: number }>("end-action-countdown", (e) => {
        const { id, action, secs } = e.payload;
        if (isEndActionId(action)) this.#startCountdown(id, action, secs);
      }),
      await listen<{ id: number; action: string; status: string; detail: string }>("end-action-finished", (e) => {
        const { id, action, status, detail } = e.payload;
        if (this.countdown?.id === id) this.#stopCountdown();
        if (status === "failed" && isEndActionId(action)) this.failure = { action, detail };
      }),
    );
    try {
      const info = await invoke<Info>("get_end_action");
      if (isEndActionId(info.action)) this.action = info.action;
      this.hibernateAvailable = info.hibernate_available;
      const cd = info.countdown;
      if (cd && isEndActionId(cd.action)) this.#startCountdown(cd.id, cd.action, cd.remaining_secs);
    } catch (e) {
      console.warn("[fin de file] état illisible :", e);
    }
  }

  async set(action: EndActionId) {
    await invoke("set_end_action", { action });
    this.action = action;
  }

  /** Annule le compte à rebours (Échap, « Annuler »). */
  async cancel() {
    this.#stopCountdown();
    await invoke("cancel_end_action");
  }

  async runNow() {
    await invoke("run_end_action_now");
  }

  dismissFailure() {
    this.failure = null;
  }

  #startCountdown(id: number, action: EndActionId, secs: number) {
    this.failure = null;
    this.now = Date.now();
    this.countdown = { id, action, deadline: this.now + secs * 1000 };
    if (!this.#timer) this.#timer = setInterval(() => { this.now = Date.now(); }, 250);
  }

  #stopCountdown() {
    this.countdown = null;
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
}

export const endAction = new EndActionStore();
