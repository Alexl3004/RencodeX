// playerSubtitle.ts — charge le sous-titre choisi dans le lecteur de l'inspecteur (lecture seule).
//
// Interne : extrait par `extract_embedded_subtitle` (cache disque côté Rust ; ASS/SSA gardé tel quel), externe : lu
// tel quel puis décalé de son `offset_ms` (ce que l'encodage appliquera). Résultat gardé en mémoire pour la session.

import { invoke } from "@tauri-apps/api/core";
import { decodeSubtitleBytes } from "#lib/stores/files/externalSub";
import type { AppFile } from "#lib/stores/types";
import type { SubChoice } from "#lib/inspector/playerTracks";
import { parseAss, parseSrt, shiftTrack, type SubtitleTrack } from "./subtitleModel";

const cache = new Map<string, Promise<SubtitleTrack>>();

async function readTrack(path: string): Promise<SubtitleTrack> {
  const { readFile } = await import("@tauri-apps/plugin-fs");
  const { text } = decodeSubtitleBytes(await readFile(path));
  const track = /\.(ass|ssa)$/i.test(path) ? parseAss(text) : parseSrt(text);
  if (track.cues.length === 0) throw new Error("Aucune réplique lisible dans ce sous-titre.");
  return track;
}

/** Sous-titre à afficher pour ce choix (`null` = aucun). Lève une erreur si la piste est illisible. */
export async function loadPlayerSubtitle(file: AppFile, choice: SubChoice): Promise<SubtitleTrack | null> {
  if (choice === "none") return null;
  if (choice.startsWith("ext:")) {
    const path = choice.slice(4);
    const ext = file.external_subs.find((x) => x.path === path);
    const offset = ext?.offset_ms ?? 0;
    const key = `ext|${path}|${offset}`;
    if (!cache.has(key)) cache.set(key, readTrack(path).then((t) => (offset ? shiftTrack(t, offset) : t)));
    return cache.get(key)!.catch((e) => { cache.delete(key); throw e; });
  }
  const rank = Number(choice.slice(4));
  const subs = file.streams.filter((s) => s.codec_type === "subtitle");
  const keepAss = /^(ass|ssa)$/i.test(subs[rank]?.codec_name ?? "");
  const key = `int|${file.path}|${rank}`;
  if (!cache.has(key)) {
    cache.set(key, invoke<string>("extract_embedded_subtitle", { sourcePath: file.path, subRank: rank, keepAss }).then(readTrack));
  }
  return cache.get(key)!.catch((e) => { cache.delete(key); throw e; });
}
