// machineView.ts — lignes de la carte « Machine » de « Lot en cours » (températures, charges, mémoires).
// Pur : le relevé vient de `read_machine_sensors` (Rust), où une valeur illisible vaut `null` → « indisponible ».

import { frNum } from "#lib/utils";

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

/** Lignes de la carte. `undefined` = premier relevé pas encore arrivé (« — ») ; `null` = relevé impossible. */
export function machineRows(s: MachineSample | null | undefined): MachineRow[] {
  const row = (id: MachineRow["id"], label: string, title: string, read: (s: MachineSample) => string): MachineRow => {
    const value = s === undefined ? "—" : s === null ? UNAVAILABLE : read(s);
    return { id, label, value, title, unavailable: value === UNAVAILABLE };
  };
  return [
    row("cpu", "Processeur", "Température et utilisation du processeur", (x) => tempAndLoad(x.cpu_temp_c, x.cpu_load_pct)),
    row("gpu", "Carte graphique", "Température et utilisation de la carte graphique NVIDIA", (x) => tempAndLoad(x.gpu_temp_c, x.gpu_load_pct)),
    row("encoder", "Encodeur", "Utilisation de l'encodeur matériel (NVENC)", (x) => (x.encoder_load_pct === null ? UNAVAILABLE : pct(x.encoder_load_pct))),
    row("ram", "Mémoire", "Mémoire vive utilisée, sur le total", (x) => memory(x.ram_used_mb, x.ram_total_mb)),
    row("vram", "Mémoire vidéo", "Mémoire de la carte graphique utilisée, sur le total", (x) => memory(x.vram_used_mb, x.vram_total_mb)),
  ];
}
