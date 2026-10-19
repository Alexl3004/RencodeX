// botLogStore.svelte.ts — journal de l'onglet Bot (100 entrées max, plus récent en tête).
// L'état vit au niveau du module : il survit au démontage de l'onglet (changement d'onglet
// dans Settings) et est aussi recopié dans localStorage pour survivre à un redémarrage.

import type { BotLogEntry, LogType } from "./botModel";
import { LS_LOG_KEY, formatLogText, filterLog, type LogFilter } from "./botModel";

const MAX = 100;

function load(): BotLogEntry[] {
  try {
    const raw = localStorage.getItem(LS_LOG_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.slice(0, MAX) : [];
  } catch { return []; }
}

function persist(list: BotLogEntry[]) {
  try { localStorage.setItem(LS_LOG_KEY, JSON.stringify(list)); } catch { /* quota / indisponible */ }
}

// État partagé entre toutes les instances (une seule à la fois en pratique).
const initialEntries = load();
let entries = $state<BotLogEntry[]>(initialEntries);
let open    = $state(false);
let filter  = $state<LogFilter>("all");
let seq     = initialEntries.reduce((m, e) => Math.max(m, e.id), 0);

export function createBotLog() {
  function add(msg: string, type: LogType = "info") {
    const time = new Date().toLocaleTimeString("fr-FR", {
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    entries = [{ id: ++seq, time, msg, type }, ...entries].slice(0, MAX);
    persist(entries);
  }

  function clear() { entries = []; persist(entries); }

  async function copy() {
    try {
      await navigator.clipboard.writeText(formatLogText(visible));
      add("Journal copié dans le presse-papiers.", "success");
    } catch (e) {
      add(`Copie impossible : ${e}`, "error");
    }
  }

  /** Enregistre le journal (selon le filtre actif) dans un fichier texte choisi par l'utilisateur. */
  async function exportFile() {
    try {
      const [{ save }, { writeTextFile }] = await Promise.all([
        import("@tauri-apps/plugin-dialog"),
        import("@tauri-apps/plugin-fs"),
      ]);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const path = await save({
        defaultPath: `rencodex-bot-${stamp}.log`,
        filters: [{ name: "Journal", extensions: ["log", "txt"] }],
      });
      if (!path) return;
      await writeTextFile(path, formatLogText(visible));
      add("Journal exporté.", "success");
    } catch (e) {
      add(`Export impossible : ${e}`, "error");
    }
  }

  const visible = $derived(filterLog(entries, filter));

  return {
    get entries() { return entries; },
    get visible() { return visible; },
    get errorCount() { return entries.filter((e) => e.type === "error").length; },
    get filter()  { return filter; },
    set filter(v: LogFilter) { filter = v; },
    get open()    { return open; },
    set open(v: boolean) { open = v; },
    add, clear, copy, exportFile,
  };
}

export type BotLog = ReturnType<typeof createBotLog>;
