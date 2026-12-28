// ─────────────────────────────────────────────────────────────────────────────
// machineHistory.ts — calculs purs de l'onglet « Machine » des Statistiques (mesures enregistrées avec chaque lot).
//
// Le but : voir d'un coup d'œil si un lot a chauffé plus que d'habitude.
//   · « habituel » d'un lot = médiane des températures moyennes des lots PRÉCÉDENTS comparables (jamais lui-même) ;
//   · comparable = au moins une minute, et l'encodeur a travaillé : une copie ou un essai de quelques secondes ne
//     chauffe pas et ferait baisser le repère à tort ;
//   · « plus chaud » = au moins HOT_DELTA_C au-dessus de l'habituel, à partir de MIN_REFERENCES lots comparables ;
//   · une valeur illisible reste `null` (trou dans la courbe), jamais 0.
// ─────────────────────────────────────────────────────────────────────────────

import type { MachineSummary } from "#lib/stores/types";
import type { EncodeSession } from "./stats.svelte";

/** Écart (°C) à partir duquel un lot est signalé : au-delà des variations ordinaires d'un lot à l'autre. */
export const HOT_DELTA_C = 8;
/** Lots comparables nécessaires avant d'afficher un repère. */
export const MIN_REFERENCES = 3;
const MIN_REFERENCE_SECS = 60;
const MIN_ENCODER_PCT = 5;

export interface MachineBatch {
  session: EncodeSession;
  machine: MachineSummary;
  /** Température habituelle avant ce lot ; `null` = pas encore assez de lots comparables. */
  cpuUsual: number | null;
  gpuUsual: number | null;
  cpuHot: boolean;
  gpuHot: boolean;
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

function isReference(s: EncodeSession, m: MachineSummary): boolean {
  return s.encode_secs >= MIN_REFERENCE_SECS && (m.encoder_load_avg_pct === null || m.encoder_load_avg_pct >= MIN_ENCODER_PCT);
}

/** Lots mesurés, du plus ancien au plus récent, chacun comparé à ceux d'avant. À appeler sur TOUT l'historique. */
export function machineBatches(sessions: readonly EncodeSession[]): MachineBatch[] {
  const cpu: number[] = [];
  const gpu: number[] = [];
  const usual = (refs: number[]) => (refs.length >= MIN_REFERENCES ? median(refs) : null);
  const hot = (t: number | null, u: number | null) => t !== null && u !== null && t - u >= HOT_DELTA_C;
  return sessions
    .flatMap((session) => (session.machine ? [{ session, machine: session.machine }] : []))
    .sort((a, b) => new Date(a.session.date).getTime() - new Date(b.session.date).getTime())
    .map(({ session, machine }) => {
      const cpuUsual = usual(cpu);
      const gpuUsual = usual(gpu);
      if (isReference(session, machine)) {
        if (machine.cpu_temp_avg_c !== null) cpu.push(machine.cpu_temp_avg_c);
        if (machine.gpu_temp_avg_c !== null) gpu.push(machine.gpu_temp_avg_c);
      }
      return {
        session, machine, cpuUsual, gpuUsual,
        cpuHot: hot(machine.cpu_temp_avg_c, cpuUsual),
        gpuHot: hot(machine.gpu_temp_avg_c, gpuUsual),
      };
    });
}

export type MachineKey = keyof MachineSummary;

/** Moyenne d'une mesure sur plusieurs lots, pondérée par leur durée ; `null` = rien de lisible. */
export function weightedMean(batches: readonly MachineBatch[], key: MachineKey): number | null {
  let sum = 0, weight = 0;
  for (const b of batches) {
    const v = b.machine[key];
    if (v === null) continue;
    const w = Math.max(1, b.session.encode_secs);
    sum += v * w;
    weight += w;
  }
  return weight ? Math.round(sum / weight) : null;
}

/** Plus haute valeur d'une mesure ; `null` = rien de lisible. */
export function highest(batches: readonly MachineBatch[], key: MachineKey): number | null {
  const values = batches.map((b) => b.machine[key]).filter((v): v is number => v !== null);
  return values.length ? Math.max(...values) : null;
}

/** Phrase d'alerte d'un lot, ou `null` s'il n'a rien d'inhabituel. */
export function hotText(b: MachineBatch): string | null {
  const part = (name: string, t: number | null, u: number | null) => `${name} à ${t}\u00a0°C, contre ${u}\u00a0°C`;
  const parts = [
    b.cpuHot ? part("processeur", b.machine.cpu_temp_avg_c, b.cpuUsual) : null,
    b.gpuHot ? part("carte graphique", b.machine.gpu_temp_avg_c, b.gpuUsual) : null,
  ].filter((x) => x !== null);
  return parts.length ? parts.join(" ; ") : null;
}

/** Échelle d'un graphique de température : dizaines rondes autour des valeurs, 20 °C au moins. */
export function tempDomain(values: readonly (number | null)[]): [number, number] {
  const v = values.filter((x): x is number => x !== null);
  if (!v.length) return [30, 90];
  const lo = Math.max(0, Math.floor((Math.min(...v) - 2) / 10) * 10);
  return [lo, Math.max(lo + 20, Math.ceil((Math.max(...v) + 2) / 10) * 10)];
}

/** Suites de valeurs lisibles (indices) : la courbe est coupée là où une valeur manque. */
export function runs(values: readonly (number | null)[]): number[][] {
  const out: number[][] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    if (i > 0 && values[i - 1] !== null) out[out.length - 1].push(i);
    else out.push([i]);
  });
  return out;
}
