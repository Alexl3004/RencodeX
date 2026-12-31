// detectionTabModel.ts — phrases de l'onglet Détection : d'où vient l'œuvre, pourquoi ce type, et une ligne par œuvre quand
// plusieurs fichiers sont inspectés. Logique pure : aucune décision n'est prise ici (voir resolveDetection et detectionView).

import { lookupTitleOf } from "#lib/stores/files/remoteLookup";
import { normalizeTitle } from "#lib/stores/files/animationTitles";
import type { AppFile, RemoteConfidence } from "#lib/stores/types";
import { filesLabel } from "#lib/stores/files/sessionHistory";
import { explainReasons } from "./detectionReasons";
import { detectionView, type DetectionView } from "./detectionView";
import { currentWork } from "./workChoice";

const MATCH: Partial<Record<RemoteConfidence, string>> = { exact: "correspondance exacte", close: "correspondance approchante" };

/** « Trouvée automatiquement, correspondance exacte », ou « Validée par vous ». */
export function workOrigin(file: Pick<AppFile, "remote_kind">, validated: boolean): string {
  if (validated) return "Validée par vous";
  const match = file.remote_kind ? MATCH[file.remote_kind.confidence] : undefined;
  return match ? `Trouvée automatiquement, ${match}` : "Trouvée automatiquement";
}

/** « S01E03 » → « Saison 1, épisode 3 » ; une autre écriture est rendue telle quelle. */
export function episodeText(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  const m = /^(?:S(\d+))?\s*(?:E(\d+)(?:-?E?(\d+))?)?$/i.exec(s);
  if (!m || (!m[1] && !m[2])) return s;
  const ep = m[2] ? (m[3] ? `épisodes ${+m[2]} à ${+m[3]}` : `épisode ${+m[2]}`) : "";
  const text = [m[1] ? `saison ${+m[1]}` : "", ep].filter(Boolean).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Pourquoi ce type, en une phrase. Le calcul complet reste dans « Détails de la recherche ». */
export function kindReason(d: Pick<DetectionView, "source" | "reasons">): string {
  if (d.source === "override") return "Choisi à la main.";
  const lines = explainReasons(d.reasons).lines.filter((l) => !l.against).map((l) => l.text).filter((t) => !t.startsWith("Fiche TMDB trop incertaine"));
  if (d.source === "remote") return lines[0] ? `${lines[0]}.` : "D'après la fiche TMDB.";
  if (lines.length === 0) return "Estimé d'après le nom et les pistes.";
  const hints = lines.slice(0, 2).map((t) => (/^[A-ZÉÀ][a-zéèàç' ]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t));
  return `Estimé d'après le fichier : ${hints.join(", ")}.`;
}

export interface WorkRow {
  key: string;
  title: string;
  files: AppFile[];
  /** « 12 fichiers ». */
  count: string;
  state: string;
  /** Demande un coup d'œil : la ligne passe devant. */
  check: boolean;
}

export interface WorkRowsDeps {
  active: boolean;
  isValidated: (f: AppFile) => boolean;
  isPending: (f: AppFile) => boolean;
  /** L'œuvre du fichier peut encore changer (ni en file, ni encodé). */
  isEditable: (f: AppFile) => boolean;
}

function stateOf(files: readonly AppFile[], deps: WorkRowsDeps): Pick<WorkRow, "state" | "check"> {
  if (files.some(deps.isPending)) return { state: "Recherche en cours…", check: false };
  if (files.some((f) => currentWork(f))) {
    if (files.every(deps.isValidated)) return { state: "Validée par vous", check: false };
    const close = files.some((f) => f.remote_kind?.confidence === "close" && !deps.isValidated(f));
    return close ? { state: "Correspondance approchante, à vérifier", check: true } : { state: "Trouvée automatiquement", check: false };
  }
  if (files.some((f) => f.remote_state === "unreachable")) return { state: "TMDB n'a pas répondu", check: true };
  if (files.some((f) => f.remote_kind?.confidence === "ambiguous")) return { state: "Plusieurs fiches possibles, à vérifier", check: true };
  if (files.some((f) => f.remote_kind)) return { state: "Non reconnue, à choisir", check: true };
  return { state: deps.active ? "Pas encore cherchée" : "Aucune fiche associée", check: false };
}

/** Fichiers déjà encodés ou en file : plus rien à vérifier, seul le constat reste. */
const lock = (s: Pick<WorkRow, "state" | "check">, editable: boolean): Pick<WorkRow, "state" | "check"> =>
  editable ? s : { state: s.state.replace(/, à (vérifier|choisir)$/, ""), check: false };

/** Une ligne par œuvre (même fiche, sinon même titre lu) ; celles à vérifier d'abord, l'ordre de la liste ensuite. */
export function workRows(files: readonly AppFile[], deps: WorkRowsDeps): WorkRow[] {
  const groups = new Map<string, AppFile[]>();
  for (const f of files) {
    const title = lookupTitleOf(f);
    const key = currentWork(f) ?? (title ? `titre:${normalizeTitle(title)}` : `fichier:${f.path}`);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const rows = [...groups].map(([key, fs]): WorkRow => ({
    key, files: fs,
    title: detectionView(fs[0], true).work?.title ?? lookupTitleOf(fs[0]) ?? fs[0].filename,
    count: filesLabel(fs.length),
    ...lock(stateOf(fs, deps), fs.some(deps.isEditable)),
  }));
  return [...rows.filter((r) => r.check), ...rows.filter((r) => !r.check)];
}

/** Tête de l'onglet à plusieurs fichiers. */
export function worksHead(rows: readonly WorkRow[], files: number): { title: string; note: string; alert: string | null } {
  const bad = rows.filter((r) => r.check).length;
  return {
    title: rows.length > 1 ? `${rows.length} œuvres` : `Une seule œuvre pour les ${files} fichiers`,
    note: bad ? "" : "Rien à vérifier",
    alert: bad ? `${bad} œuvre${bad > 1 ? "s" : ""} à vérifier` : null,
  };
}
