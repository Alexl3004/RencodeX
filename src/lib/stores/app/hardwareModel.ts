// hardwareModel.ts — lignes de Paramètres › Matériel et texte du bouton « Copier ».
// Pur : le relevé vient de `read_hardware_info` (Rust), où une valeur illisible vaut `null` → « indisponible ».

import { frNum, plural } from "#lib/utils";
import { formatBytes } from "#lib/stores/encoding/diskSpace";
import type { VideoCodec } from "../types";
import type { EncoderTestResult } from "./encoderTest.svelte";

/** Miroir de `HardwareInfo` (services/hardware_info.rs). */
export interface HardwareInfo {
  cpu_name: string | null;
  cpu_cores: number | null;
  cpu_threads: number | null;
  gpus: { name: string; nvidia: boolean; vram_mb: number | null; driver: string | null }[];
  /** Carte dont les relevés (température, charge) sont affichés ; `null` sans carte NVIDIA lisible. */
  measured_gpu: string | null;
  ram_installed_mb: number | null;
  ram_usable_mb: number | null;
  volumes: { name: string; label: string | null; free_bytes: number | null; total_bytes: number | null }[];
  os_name: string | null;
  os_version: string | null;
  os_build: string | null;
}

export const UNAVAILABLE = "Indisponible";

export interface HardwareRow {
  id: string;
  label: string;
  value: string;
  /** Seconde ligne, atténuée ; vide = pas de ligne. */
  detail: string;
  unavailable: boolean;
}

const row = (id: string, label: string, value: string | null, detail: (string | null)[]): HardwareRow => {
  // Espaces insécables dans chaque partie : faute de place, la ligne se coupe entre deux informations.
  const rest = detail.filter((d) => d !== null).map((d) => d.replaceAll(" ", "\u00a0")).join(" · ");
  // Le nom manque mais pas le reste : ce qui est lisible reste affiché.
  return { id, label, value: value ?? UNAVAILABLE, detail: rest, unavailable: value === null };
};

/** « 16 Go », « 15,4 Go », « 495 Mo » (valeur entière sans décimale). */
export function memorySize(mb: number): string {
  if (mb < 1000) return `${Math.round(mb)}\u00a0Mo`;
  const go = Math.round((mb / 1024) * 10) / 10;
  return `${frNum(go, Number.isInteger(go) ? 0 : 1)}\u00a0Go`;
}

/** Processeur, cartes graphiques, mémoire et système. `null` = relevé impossible : tout est indisponible. */
export function hardwareRows(h: HardwareInfo | null): HardwareRow[] {
  const gpus = h?.gpus ?? [];
  const installed = h?.ram_installed_mb ?? null;
  const usable = h?.ram_usable_mb ?? null;
  return [
    row("cpu", "Processeur", h?.cpu_name ?? null, [
      h?.cpu_cores ? plural(h.cpu_cores, "cœur") : null,
      h?.cpu_threads ? plural(h.cpu_threads, "thread") : null,
    ]),
    ...(gpus.length
      ? gpus.map((g, i) => row(`gpu-${i}`, gpus.length > 1 ? `Carte graphique ${i + 1}` : "Carte graphique", g.name, [
          g.vram_mb ? `${memorySize(g.vram_mb)} de mémoire vidéo` : "mémoire vidéo indisponible",
          g.driver ? `pilote ${g.driver}` : "pilote indisponible",
        ]))
      : [row("gpu-0", "Carte graphique", null, [])]),
    row("ram", "Mémoire", installed ?? usable ? memorySize((installed ?? usable)!) : null, [
      installed && usable ? `${memorySize(usable)} utilisables par Windows` : null,
    ]),
    row("os", "Système", h?.os_name ?? null, [
      h?.os_version ? `version ${h.os_version}` : null,
      h?.os_build ? `build ${h.os_build}` : null,
    ]),
  ];
}

export interface VolumeRow extends HardwareRow {
  /** Part occupée, 0–100 ; `null` = illisible (pas de barre). */
  usedPct: number | null;
}

export function volumeRows(h: HardwareInfo | null): VolumeRow[] {
  return (h?.volumes ?? []).map((v) => {
    const known = v.free_bytes !== null && !!v.total_bytes;
    return {
      ...row(v.name, v.label ? `${v.label} (${v.name})` : v.name, known ? `${formatBytes(v.free_bytes!)} libres sur ${formatBytes(v.total_bytes!)}` : null, []),
      usedPct: known ? Math.min(100, Math.max(0, (1 - v.free_bytes! / v.total_bytes!) * 100)) : null,
    };
  });
}

export interface EncoderState {
  tone: "ok" | "off" | "error" | "busy";
  value: string;
  /** Cause d'un échec, sous la ligne. */
  note: string;
}

/**
 * État d'un encodeur, d'après un vrai essai. « Non pris en charge » (la carte ne sait pas) est neutre : ce n'est pas une
 * panne. Un échec d'une autre cause (pilote, FFmpeg) est une erreur, avec son explication.
 */
export function encoderState(
  result: EncoderTestResult | null, error: string | null, testing: boolean, encodingRunning: boolean,
): EncoderState {
  if (testing) return { tone: "busy", value: "Test…", note: "" };
  if (result?.ok) return { tone: "ok", value: "Utilisable", note: "" };
  if (result?.unsupported) return { tone: "off", value: "Non pris en charge par la carte", note: "" };
  if (result) return { tone: "error", value: "Ne fonctionne pas", note: result.hint ?? result.detail.trim().split("\n")[0] ?? "" };
  if (error) return { tone: "off", value: UNAVAILABLE, note: error };
  return { tone: "off", value: encodingRunning ? "Test après l'encodage en cours" : "Non testé", note: "" };
}

/** « AQ temporelle : … » sous un encodeur utilisable ; vide tant que la réponse n'est pas connue. */
export function temporalAqNote(supported: boolean | null | undefined): string {
  return supported == null ? "" : `AQ temporelle : ${supported ? "prise en charge" : "non prise en charge"}`;
}

/** Mise en garde sous l'interrupteur « AQ temporelle » ; `undefined` si l'option servira (ou dans le doute). */
export function temporalAqWarning(supported: boolean | null, codec: VideoCodec): string | undefined {
  return supported === false ? `Votre carte ne la gère pas en ${codec === "h264" ? "H.264" : "H.265"} : elle sera ignorée.` : undefined;
}

/** Texte copié : une information par ligne. */
export function hardwareReport(h: HardwareInfo | null, encoders: { label: string; value: string }[]): string {
  const line = (r: HardwareRow) => `${r.label} : ${[r.value, r.detail].filter(Boolean).join(" · ")}`;
  return [
    ...hardwareRows(h).map(line),
    ...encoders.map((e) => `Encodeur ${e.label} (NVENC) : ${e.value}`),
    ...volumeRows(h).map((v) => `Disque ${line(v)}`),
  ].join("\n").replaceAll("\u00a0", " ");
}
