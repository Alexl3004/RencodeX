// videoFormats.ts — formats vidéo acceptés à l'ajout, et formats vidéo connus mais refusés (pour le dire au lieu de les
// écarter en silence). Pur. Source unique : dépôt, sélecteurs de fichiers et de dossier, écran vide.
// Même liste côté Rust pour le clic droit de l'Explorateur : `VIDEO_EXTENSIONS` (src-tauri/src/commands/explorer_menu.rs) ;
// l'égalité est vérifiée par videoFormats.test.ts.

export const VIDEO_EXTENSIONS: readonly string[] = ["mp4", "mkv", "avi", "mov", "flv", "m4v", "webm", "ts", "m2ts", "mts", "wmv", "mpg", "mpeg"];

/** Vidéos que l'app reconnaît sans savoir les traiter : signalées à l'utilisateur, jamais ajoutées. */
const REFUSED_VIDEO_EXTENSIONS: readonly string[] = [
  "3gp", "ogv", "vob", "rm", "rmvb", "asf", "divx", "f4v", "mxf",
];

/** Extensions demandées au parcours d'un dossier : les refusées aussi, pour pouvoir les compter. */
export const KNOWN_VIDEO_EXTENSIONS: readonly string[] = [...VIDEO_EXTENSIONS, ...REFUSED_VIDEO_EXTENSIONS];

export function extensionOf(path: string): string {
  return /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? "";
}

export const isSupportedVideo = (path: string) => VIDEO_EXTENSIONS.includes(extensionOf(path));

/** Vidéos refusées à cause de leur format (les images, textes, sous-titres… n'en font pas partie). */
export const refusedVideos = (paths: readonly string[]) => paths.filter((p) => REFUSED_VIDEO_EXTENSIONS.includes(extensionOf(p)));

/** « 1 vidéo ignorée : format .webm non pris en charge » ; vide s'il n'y a rien à signaler. */
export function refusedNotice(refused: readonly string[]): string {
  if (refused.length === 0) return "";
  const formats = [...new Set(refused.map((p) => `.${extensionOf(p)}`))].sort();
  const many = refused.length > 1;
  return `${refused.length} vidéo${many ? "s" : ""} ignorée${many ? "s" : ""} : format${formats.length > 1 ? "s" : ""} ${formats.join(", ")} non pris en charge`;
}

const SUBTITLE_EXTENSIONS: readonly string[] = ["srt", "ass", "ssa", "vtt", "sub", "idx", "sup"];

/** « 1 fichier ignoré : liste_courses.txt n'est pas une vidéo. » ; vide s'il n'y en a pas. */
export function notVideoNotice(paths: readonly string[]): string {
  // Un sous-titre posé avec sa vidéo n'est pas oublié : l'app le propose à part (`announceSideSubs`).
  const withVideo = paths.some(isSupportedVideo);
  const names = paths.filter((p) => !KNOWN_VIDEO_EXTENSIONS.includes(extensionOf(p)) && !(withVideo && SUBTITLE_EXTENSIONS.includes(extensionOf(p)))).map((p) => p.split(/[\\/]/).pop() ?? p);
  if (names.length === 0) return "";
  if (names.length === 1) return `1 fichier ignoré : ${names[0]} n'est pas une vidéo.`;
  const rest = names.length - 2;
  return `${names.length} fichiers ignorés : ${names.slice(0, 2).join(", ")}${rest > 0 ? ` et ${rest} autre${rest > 1 ? "s" : ""}` : ""} ne sont pas des vidéos.`;
}

/** Tout ce que l'ajout écarte : vidéos d'un format refusé, puis fichiers qui ne sont pas des vidéos. */
export const ignoredNotice = (paths: readonly string[]): string => [refusedNotice(refusedVideos(paths)), notVideoNotice(paths)].filter(Boolean).join(" · ");

/** « Déjà dans la liste : film.mkv » ; « 2 fichiers ajoutés, 1 déjà dans la liste ». Vide s'il n'y a aucun doublon. */
export function duplicateNotice(names: readonly string[], added: number): string {
  if (names.length === 0) return "";
  if (added > 0) return `${added} fichier${added > 1 ? "s ajoutés" : " ajouté"}, ${names.length} déjà dans la liste`;
  return names.length === 1 ? `Déjà dans la liste : ${names[0]}` : `${names.length} fichiers déjà dans la liste`;
}
