// unmatchedAudio.ts — ce que dit le journal quand l'audio d'un fichier ajouté n'est dans aucune langue choisie (toutes ses
// pistes sont alors gardées). Pur. Une vidéo personnelle sans langue déclarée, ou à piste unique, est un cas NORMAL :
// une seule ligne d'information pour tout l'ajout. L'avertissement est réservé aux fichiers où il y avait un choix à faire.
import { keepsAllLangs } from "../encoding/allLangs";
import type { FileAnalysis } from "#lib/stores/types";
import { langName } from "#lib/stores/naming";

export interface AudioLog { msg: string; level: "info" | "warn" }

type Analysis = Pick<FileAnalysis, "filename" | "audio_langs"> & { streams?: FileAnalysis["streams"] };

const isUndeclared = (l: string) => l === "" || l === "und" || l === "unk";
const names = (langs: Iterable<string>) => [...langs].map((l) => langName(l)).join(", ");

export function unmatchedAudioLogs(added: readonly Analysis[], wanted: ReadonlySet<string>): AudioLog[] {
  const out: AudioLog[] = [];
  if (keepsAllLangs(wanted)) return out;
  let ordinary = 0;
  for (const a of added) {
    const tracks = (a.streams ?? []).filter((s) => s.codec_type === "audio").length || a.audio_langs.length;
    if (tracks === 0 || a.audio_langs.some((l) => wanted.has(l))) continue;
    const declared = a.audio_langs.filter((l) => !isUndeclared(l));
    if (tracks === 1 || declared.length === 0) { ordinary++; continue; }
    out.push({
      level: "warn",
      msg: `${a.filename} : aucune piste audio dans les langues choisies (${names(wanted) || "aucune"}). Trouvé : ${names(declared)}. Toutes les pistes audio seront gardées.`,
    });
  }
  if (ordinary > 0) {
    out.push({
      level: "info",
      msg: ordinary > 1
        ? `${ordinary} vidéos sans piste audio dans les langues choisies : leur son sera gardé`
        : "1 vidéo sans piste audio dans les langues choisies : le son sera gardé",
    });
  }
  return out;
}
