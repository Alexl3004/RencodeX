// machineView.ts — lignes de la carte « Machine » de « Lot en cours » (températures, charges, mémoires) et du récap
// « Machine » de « Lot terminé ».
// Pur : le relevé vient de `read_machine_sensors` (Rust), où une valeur illisible vaut `null` → « indisponible ».

import { frNum } from "#lib/utils";
import type { MachineSummary } from "#lib/stores/types";
import type { HardwareInfo } from "#lib/stores/app/hardwareModel";

/** Relevé rendu par le backend (miroir de `MachineSample`, services/machine_sensors.rs). */
export interface MachineSample {
  cpu_temp_c: number | null;
  cpu_load_pct: number | null;
  gpu_temp_c: number | null;
  gpu_load_pct: number | null;
  encoder_load_pct: number | null;
  ram_used_mb: number | null;
  ram_total_mb: number | null;
  vram_used_mb: number | null;
  vram_total_mb: number | null;
}

export interface MachineRow {
  id: "cpu" | "gpu" | "encoder" | "ram" | "vram";
  label: string;
  value: string;
  /** Rien de lisible sur cette ligne : texte atténué. */
  unavailable: boolean;
  title: string;
}

/** Intervalle entre deux relevés. */
export const MACHINE_POLL_MS = 2000;

export const UNAVAILABLE = "indisponible";
const NBSP = "\u00a0";
const pct = (n: number) => `${Math.round(n)}${NBSP}%`;

/** « 62 °C · 45 % » ; une seule des deux valeurs manque : elle est nommée, l'autre reste. */
function tempAndLoad(temp: number | null, load: number | null): string {
  if (temp === null && load === null) return UNAVAILABLE;
  return [
    temp === null ? `temp. ${UNAVAILABLE}` : `${Math.round(temp)}${NBSP}°C`,
    load === null ? `charge ${UNAVAILABLE}` : pct(load),
  ].join(" · ");
}

/** « 11,4 / 15,4 Go ». */
function memory(used: number | null, total: number | null): string {
  if (used === null || total === null || total <= 0) return UNAVAILABLE;
  return `${frNum(used / 1024, 1)} / ${frNum(total / 1024, 1)}${NBSP}Go`;
}

/** Modèle sans sa marque, pour une colonne étroite : « GTX 1650 Ti », « Ryzen 5 4600H », « Core i7-9700K ». */
export function shortModel(name: string): string {
  return name.replace(/^(NVIDIA GeForce|NVIDIA|AMD|Intel)\s+(?=\S)/i, "");
}

/** Lignes de la carte, titrées par le modèle du matériel s'il est connu. `undefined` = premier relevé pas encore arrivé (« — ») ; `null` = relevé impossible. */
export function machineRows(
  s: MachineSample | null | undefined, hw: Pick<HardwareInfo, "cpu_name" | "measured_gpu"> | null = null,
): MachineRow[] {
  const cpu = hw?.cpu_name || null;
  const gpu = hw?.measured_gpu || null;
  const named = (name: string | null, title: string) => (name ? `${name} : ${title.charAt(0).toLowerCase()}${title.slice(1)}` : title);
  const row = (id: MachineRow["id"], label: string, title: string, read: (s: MachineSample) => string): MachineRow => {
    const value = s === undefined ? "—" : s === null ? UNAVAILABLE : read(s);
    return { id, label, value, title, unavailable: value === UNAVAILABLE };
  };
  return [
    row("cpu", cpu ? shortModel(cpu) : "Processeur", named(cpu, "Température et utilisation du processeur"), (x) => tempAndLoad(x.cpu_temp_c, x.cpu_load_pct)),
    row("gpu", gpu ? shortModel(gpu) : "Carte graphique", named(gpu, "Température et utilisation de la carte graphique"), (x) => tempAndLoad(x.gpu_temp_c, x.gpu_load_pct)),
    row("encoder", "Encodeur", "Utilisation de l'encodeur matériel (NVENC)", (x) => (x.encoder_load_pct === null ? UNAVAILABLE : pct(x.encoder_load_pct))),
    row("ram", "Mémoire", "Mémoire vive utilisée, sur le total", (x) => memory(x.ram_used_mb, x.ram_total_mb)),
    row("vram", "Mémoire vidéo", "Mémoire de la carte graphique utilisée, sur le total", (x) => memory(x.vram_used_mb, x.vram_total_mb)),
  ];
}

export interface MachineSummaryRow {
  id: "cpu-temp" | "gpu-temp" | "cpu-load" | "gpu-load" | "encoder-load";
  label: string;
  value: string;
  unavailable: boolean;
}

/** Lignes du récap « Machine » de « Lot terminé » : moyennes du lot, et maximum des températures. */
export function machineSummaryRows(m: MachineSummary): MachineSummaryRow[] {
  const row = (id: MachineSummaryRow["id"], label: string, value: string | null): MachineSummaryRow =>
    ({ id, label, value: value ?? UNAVAILABLE, unavailable: value === null });
  const temp = (avg: number | null, max: number | null) =>
    avg === null || max === null ? null : `${avg}${NBSP}°C · max ${max}${NBSP}°C`;
  const load = (v: number | null) => (v === null ? null : pct(v));
  return [
    row("cpu-temp", "Température du processeur", temp(m.cpu_temp_avg_c, m.cpu_temp_max_c)),
    row("gpu-temp", "Température de la carte graphique", temp(m.gpu_temp_avg_c, m.gpu_temp_max_c)),
    row("cpu-load", "Utilisation du processeur", load(m.cpu_load_avg_pct)),
    row("gpu-load", "Utilisation de la carte graphique", load(m.gpu_load_avg_pct)),
    row("encoder-load", "Utilisation de l'encodeur", load(m.encoder_load_avg_pct)),
  ];
}
