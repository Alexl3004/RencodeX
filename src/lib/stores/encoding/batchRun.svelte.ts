// batchRun.svelte.ts — le lot EN COURS vu par l'interface : quels fichiers il contient (relevés au lancement), quand il
// a démarré, et sa frise horaire (`batchTimeline`). État d'affichage seul : l'encodage ne lit rien d'ici.
// `sync()` est appelé par un effet de la file (FileTable) à chaque changement de `encoder.encoding`.
// En fin de lot, le lot est GARDÉ (`endedAt`) pour le bilan du panneau Lot, jusqu'au lot suivant ou `clear()` ; il est
// aussi enregistré (lastBatch) pour être retrouvé après un rechargement ou un redémarrage.

import { encoder } from "#lib/stores/encoder.svelte";
import { batchTimeline, etaByPath, type Timeline } from "#lib/encoding/batchTimeline";
import { clearLastBatch, loadLastBatch, saveLastBatch } from "./lastBatch";

// Relevé une fois les fichiers du lot mis en file (voir l'effet de FileTable) : les fichiers restés « prêts » n'en sont pas.
const IN_BATCH = new Set(["queued", "encoding"]);

const COLLAPSED_KEY = "rencodex.batchTimeline.collapsed";
function readCollapsed(): boolean {
  try { return typeof localStorage !== "undefined" && localStorage.getItem(COLLAPSED_KEY) === "1"; } catch { return false; }
}

class BatchRun {
  /** Frise repliée (préférence d'affichage retenue d'une session à l'autre). */
  collapsed = $state(readCollapsed());
  setCollapsed(v: boolean) {
    this.collapsed = v;
    try { localStorage.setItem(COLLAPSED_KEY, v ? "1" : "0"); } catch { /* stockage indisponible : on garde l'état en mémoire */ }
  }

  /** Chemins du lot (relevés au lancement) ; `null` = aucun lot. Au démarrage : le dernier lot terminé, s'il y en a un. */
  paths = $state<ReadonlySet<string> | null>(null);
  startedAt = $state<number | null>(null);
  /** Fin du lot (horloge, ms) ; `null` pendant l'encodage ou sans lot. */
  endedAt = $state<number | null>(null);

  constructor() {
    const last = loadLastBatch();
    if (last) {
      this.paths = new Set(last.paths);
      this.startedAt = last.startedAt;
      this.endedAt = last.endedAt;
    }
    // Enregistre le bilan dès que le lot est fini ET que son résumé est là. Les deux n'arrivent pas toujours dans le
    // même ordre : une annulation repasse l'encodage à l'arrêt avant que le résumé ne revienne du backend.
    if (typeof window !== "undefined") {
      $effect.root(() => {
        $effect(() => {
          const summary = encoder.summary;
          const { paths, startedAt, endedAt } = this;
          if (!summary || !paths || startedAt === null || endedAt === null) return;
          saveLastBatch({ paths: [...paths], startedAt, endedAt, summary: $state.snapshot(summary) });
        });
      });
    }
  }

  sync(encoding: boolean) {
    if (!encoding) {
      if (this.paths && this.endedAt === null) this.endedAt = Date.now();
      return;
    }
    if (this.paths && this.endedAt !== null) this.clear();
    if (this.paths) return;
    this.paths = new Set(encoder.files.filter((f) => IN_BATCH.has(f.status)).map((f) => f.path));
    this.startedAt = Date.now();
  }

  /** Oublie le lot terminé (le bilan disparaît). */
  clear() { this.paths = null; this.startedAt = null; this.endedAt = null; clearLastBatch(); }

  /** Frise du lot (ordre de la file) ; `null` hors encodage. Recalculée à chaque évènement de progression. */
  readonly timeline = $derived.by((): Timeline | null => {
    const paths = this.paths;
    if (!paths || paths.size === 0) return null;
    const files = encoder.files.filter((f) => paths.has(f.path));
    if (files.length === 0) return null;
    const ended = this.endedAt;
    const p = ended === null ? encoder.progress : null;
    const idx = p?.file_index;
    const cur = idx != null ? encoder.files[idx] : undefined;
    return batchTimeline({
      files,
      currentPath: cur && cur.status === "encoding" ? cur.path : null,
      percent: p?.percent ?? 0,
      remainingFile: p?.remaining_file ?? 0,
      remainingTotal: p && p.file_total > 1 ? p.remaining_total : (p?.remaining_file ?? 0),
      nowMs: ended ?? Date.now(),
    });
  });

  /** Heure prévue de début des fichiers en attente du lot. */
  readonly eta = $derived(this.timeline && this.endedAt === null ? etaByPath(this.timeline) : new Map<string, number>());

  /** Lot terminé encore affichable (bilan). */
  get ended(): boolean { return this.endedAt !== null && this.timeline !== null; }
}

export const batchRun = new BatchRun();
