// botLog.svelte.ts — journal de session de l'onglet Bot (100 entrées max, plus récent en tête).

import type { BotLogEntry, LogType } from "./botModel";

export function createBotLog(max = 100) {
  let entries = $state<BotLogEntry[]>([]);
  let open    = $state(false);
  let seq     = 0;

  function add(msg: string, type: LogType = "info") {
    const time = new Date().toLocaleTimeString("fr-FR", {
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    entries = [{ id: ++seq, time, msg, type }, ...entries].slice(0, max);
  }

  function clear() { entries = []; }

  async function copy() {
    const text = [...entries].reverse()
      .map((l) => `${l.time} [${l.type}] ${l.msg}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      add("Journal copié dans le presse-papiers.", "success");
    } catch (e) {
      add(`Copie impossible : ${e}`, "error");
    }
  }

  return {
    get entries() { return entries; },
    get open()    { return open; },
    set open(v: boolean) { open = v; },
    add,
    clear,
    copy,
  };
}

export type BotLog = ReturnType<typeof createBotLog>;
