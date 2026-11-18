// batchRun.svelte.ts — le lot EN COURS vu par l'interface : quels fichiers il contient (relevés au lancement), quand il
// a démarré, et sa frise horaire (`batchTimeline`). État d'affichage seul : l'encodage ne lit rien d'ici.
// `sync()` est appelé par un effet de la file (FileTable) à chaque changement de `encoder.encoding`.

import { encoder } from "#lib/stores/encoder.svelte";
import { batchTimeline, etaByPath, type Timeline } from "#lib/encoding/batchTimeline";

const IN_BATCH = new Set(["ready", "queued", "encoding"]);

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

  /** Chemins du lot (relevés au lancement) ; `null` = aucun lot en cours. */
  paths = $state<ReadonlySet<string> | null>(null);
  startedAt = $state<number | null>(null);

  sync(encoding: boolean) {
    if (!encoding) {
      if (this.paths) { this.paths = null; this.startedAt = null; }
      return;
    }
    if (this.paths) return;
    const sel = encoder.encodeSelectionMode && encoder.selectedForEncoding.size > 0 ? encoder.selectedForEncoding : null;
    this.paths = new Set(encoder.files.filter((f) => IN_BATCH.has(f.status) && (!sel || sel.has(f.path))).map((f) => f.path));
    this.startedAt = Date.now();
  }

  /** Frise du lot (ordre de la file) ; `null` hors encodage. Recalculée à chaque évènement de progression. */
  readonly timeline = $derived.by((): Timeline | null => {
    const paths = this.paths;
    if (!paths || paths.size === 0) return null;
    const p = encoder.progress;
    const idx = p?.file_index;
    const cur = idx != null ? encoder.files[idx] : undefined;
    return batchTimeline({
      files: encoder.files.filter((f) => paths.has(f.path)),
      currentPath: cur && cur.status === "encoding" ? cur.path : null,
      percent: p?.percent ?? 0,
      remainingFile: p?.remaining_file ?? 0,
      remainingTotal: p && p.file_total > 1 ? p.remaining_total : (p?.remaining_file ?? 0),
      nowMs: Date.now(),
    });
  });

  /** Heure prévue de début des fichiers en attente du lot. */
  readonly eta = $derived(this.timeline ? etaByPath(this.timeline) : new Map<string, number>());
}

export const batchRun = new BatchRun();
