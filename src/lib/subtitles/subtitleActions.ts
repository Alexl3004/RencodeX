// subtitleActions.ts — que faire d'un sous-titre récupéré : l'ajouter à un fichier, ou l'enregistrer sur le disque.

import { filesStore } from "#lib/stores/files/files.store.svelte";
import { defaultSubTitle } from "#lib/stores/files/externalSub";
import { notice } from "#lib/stores/app/notice.svelte";
import { appLog } from "#lib/stores/app/appLog";
import type { ExternalSubtitleTrack } from "#lib/stores/types";
import { appLangFromOpenSubtitles } from "./syncModel";
import { releaseName } from "./finderModel";
import type { SubtitleSearchResult } from "./searchModel";

/** Ajoute une piste externe et garde sa langue à l'encodage, même si les réglages ne la retiennent pas. */
export function attachSubtitle(filePath: string, track: ExternalSubtitleTrack): void {
  filesStore.addExternalSub(filePath, track);
  const file = filesStore.files.find((f) => f.path === filePath);
  if (!file) return;
  const kept = filesStore.subSelFor(file);
  if (!kept.has(track.language)) filesStore.setFileLangSel(filePath, null, new Set([...kept, track.language]));
}

/** Piste externe d'un résultat OpenSubtitles récupéré dans `path`, sans calage. */
export function trackOf(r: SubtitleSearchResult, path: string): ExternalSubtitleTrack {
  const language = appLangFromOpenSubtitles(r.language) ?? "und";
  return {
    path, language, offset_ms: 0,
    title: defaultSubTitle(language, { forced: r.foreign_parts_only, sdh: r.hearing_impaired }),
    codec: /\.(ass|ssa)$/i.test(path) ? "ass" : "subrip",
    ...(r.foreign_parts_only ? { forced: true } : {}),
  };
}

const SUB_EXT = /\.(srt|ass|ssa|vtt|sub)$/i;

/** « Enregistrer sous » : copie en UTF-8, à l'endroit choisi. */
export async function saveSubtitleAs(r: SubtitleSearchResult, cachedPath: string, fileName: string): Promise<void> {
  try {
    const ext = SUB_EXT.exec(cachedPath)?.[1]?.toLowerCase() ?? "srt";
    const base = (fileName || r.file_name || `${releaseName(r)}.${r.language.toLowerCase()}`).replace(SUB_EXT, "").replace(/[\\/:*?"<>|]/g, "_");
    const [{ save }, { readFile, writeTextFile }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/plugin-fs")]);
    const dest = await save({ defaultPath: `${base}.${ext}`, filters: [{ name: "Sous-titres", extensions: [ext] }] });
    if (!dest) return;
    await writeTextFile(dest, new TextDecoder("utf-8").decode(await readFile(cachedPath)));
    notice.show(`Sous-titre enregistré : ${dest.split(/[\\/]/).pop()}`);
  } catch (e) {
    appLog(`Enregistrement du sous-titre impossible : ${e}`, "warn");
    notice.show("Enregistrement impossible : voir les Logs");
  }
}
