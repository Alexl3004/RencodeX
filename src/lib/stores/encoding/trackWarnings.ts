// trackWarnings.ts
// Avertissements du panneau « Pistes » : incohérences qui provoquent de mauvaises surprises
// sur un lot de fichiers :
//   - aucune piste par défaut / plusieurs pistes par défaut dans la même catégorie ;
//   - piste « commentaire » ou « audiodescription » définie par défaut ;
//   - deux pistes forcées dans la même langue ; sous-titre à la fois SDH et forcé ;
//   - piste de langue inconnue incluse ;
//   - titre qui annonce « forcé », « SDH », « commentaire » ou « audiodescription » alors que le
//     drapeau correspondant n'est pas posé.
// Pur (aucune dépendance Svelte / Tauri) → testable seul. Ne bloque rien : informatif.

export type TrackWarningCode =
  | "no_default"
  | "multiple_default"
  | "default_commentary_or_ad"
  | "duplicate_forced"
  | "sdh_and_forced"
  | "undefined_language"
  | "unmarked_forced"
  | "unmarked_sdh"
  | "unmarked_audio_description"
  | "unmarked_commentary";

export interface WarnTrack {
  /** Index de flux source. */
  index: number;
  /** Langue effective (ISO 639-2) ; vide = « und ». */
  lang: string;
  /** Titre effectif en sortie. */
  title: string;
  /** Drapeau « par défaut » tel qu'il sera écrit (correction manuelle, sinon source). */
  isDefault: boolean;
  /** Drapeau « forcé » tel qu'il sera écrit. */
  isForced: boolean;
  /** Drapeau « par défaut » posé À LA MAIN : le backend en fait alors la SEULE piste par défaut. */
  defaultManual?: boolean;
  /** Drapeau « sourds et malentendants » (SDH) tel qu'il sera écrit. */
  isHearingImpaired?: boolean;
  /** Drapeau « audiodescription » tel qu'il sera écrit. */
  isVisualImpaired?: boolean;
  /** Drapeau « commentaire » tel qu'il sera écrit. */
  isCommentary?: boolean;
}

export interface TrackWarning {
  code: TrackWarningCode;
  /** Pistes concernées (index de flux), pour la mise en évidence. */
  indexes: number[];
  message: string;
}

export interface WarnOptions {
  /**
   * La piste « par défaut » est décidée par une règle automatique (backend) : on ne peut pas
   * savoir ici laquelle sera retenue, donc aucun avertissement sur les drapeaux « par défaut »
   * (aucune / plusieurs / commentaire par défaut) — sauf si une piste a été désignée à la main :
   * elle l'emporte alors sur la règle (voir `WarnTrack.defaultManual`).
   */
  defaultIsAutomatic?: boolean;
}

/**
 * Le sous-titre par défaut est-il décidé par le backend ? Oui si une langue est demandée ET présente
 * parmi les sous-titres de sortie, ou si « aucun par défaut » est demandé (`__none__`) : les drapeaux
 * « par défaut » de la source sont alors réécrits. Sinon (vide, ou langue absente) la source est gardée.
 * Miroir de `subtitle_disposition_args` (Rust).
 */
export const DEFAULT_SUB_NONE = "__none__";
export function subDefaultIsAutomatic(wanted: string | undefined, outputLangs: readonly string[]): boolean {
  const w = (wanted ?? "").trim().toLowerCase();
  if (w === "") return false;
  if (w === DEFAULT_SUB_NONE) return true;
  return outputLangs.some((l) => (l ?? "").trim().toLowerCase() === w);
}

const UND = new Set(["", "und", "undefined", "unk"]);
const isUnd = (lang: string) => UND.has((lang ?? "").trim().toLowerCase());

/** Le titre annonce un sous-titre forcé (forced, forcé(s), forzado…). */
export function titleSaysForced(title: string | undefined): boolean {
  return /(?<![\p{L}\p{N}])for(?:ced|c[eé]e?s?|zados?|zadas?)(?![\p{L}\p{N}])/iu.test((title ?? "").normalize("NFC"));
}

const word = (alternatives: string, flags = "iu") =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, flags);

// Mots-clés alignés sur le backend (`is_forced_or_sdh_title`, `is_commentary_or_ad_title` dans Rust),
// pour que l'avertissement et le choix automatique de la piste par défaut disent la même chose.
const SDH_RE = word("sdh|cc|sourds?|malentendants?|hearing|closed[\\s-]?captions?");
const COMMENTARY_RE = word("commentary|commentaires?|comentarios?|kommentar");
const AUDIO_DESCRIPTION_RE = word("audio[\\s-]?descri(?:ption|ptive|pci[oó]n)|descriptive|malvoyants?|visually[\\s-]impaired|ad");

const norm = (title: string | undefined) => (title ?? "").normalize("NFC");

/** Le titre annonce un sous-titre pour sourds et malentendants (SDH, CC, « sourds »…). */
export function titleSaysSdh(title: string | undefined): boolean {
  return SDH_RE.test(norm(title));
}

/** Le titre annonce un commentaire (commentary, commentaire, comentario…). */
export function titleSaysCommentary(title: string | undefined): boolean {
  return COMMENTARY_RE.test(norm(title));
}

/** Le titre annonce une audiodescription (audio description, audiodescription, « AD »…). */
export function titleSaysAudioDescription(title: string | undefined): boolean {
  return AUDIO_DESCRIPTION_RE.test(norm(title));
}

const noun = (kind: "audio" | "subtitle", n: number) =>
  kind === "audio" ? (n > 1 ? "pistes audio" : "piste audio") : (n > 1 ? "sous-titres" : "sous-titre");

/** « Une piste audio est intitulée… » / « 3 sous-titres sont intitulés… » (accord en genre et en nombre). */
function titledSubject(kind: "audio" | "subtitle", n: number): string {
  const f = kind === "audio";
  if (n === 1) return `${f ? "Une" : "Un"} ${noun(kind, 1)} est intitulé${f ? "e" : ""}`;
  return `${n} ${noun(kind, n)} sont intitulé${f ? "e" : ""}s`;
}

/**
 * Avertissements d'un type de piste. `tracks` = les pistes de la SORTIE de ce type
 * (déjà filtrées sur l'inclusion), dans l'ordre d'affichage.
 */
export function trackWarnings(
  kind: "audio" | "subtitle",
  tracks: readonly WarnTrack[],
  langLabel: (code: string) => string,
  opts: WarnOptions = {},
): TrackWarning[] {
  const out: TrackWarning[] = [];
  if (tracks.length === 0) return out;

  const automatic = opts.defaultIsAutomatic === true;
  // Une piste « par défaut » désignée à la main devient la SEULE (le backend retire le flag aux autres).
  const manualPick = tracks.some((t) => t.isDefault && t.defaultManual);
  const defaultKnown = !automatic || manualPick;
  const effectiveDefault = (t: WarnTrack) => (manualPick ? t.isDefault && !!t.defaultManual : t.isDefault);

  // 1. Aucune piste par défaut (audio : un lecteur choisira au hasard la piste lue).
  if (kind === "audio" && !automatic && !tracks.some((t) => t.isDefault)) {
    out.push({
      code: "no_default",
      indexes: [],
      message: "Aucune piste audio par défaut : le lecteur choisira à votre place.",
    });
  }

  // 1b. Plusieurs pistes « par défaut » dans la même catégorie (audio, sous-titres).
  if (defaultKnown) {
    const defaults = tracks.filter(effectiveDefault);
    if (defaults.length >= 2) {
      out.push({
        code: "multiple_default",
        indexes: defaults.map((t) => t.index),
        message:
          kind === "audio"
            ? `${defaults.length} pistes audio sont marquées « par défaut » : le lecteur n'en retiendra qu'une.`
            : `${defaults.length} sous-titres sont marqués « par défaut » : le lecteur n'en retiendra qu'un.`,
      });
    }

    // 1c. Piste « commentaire » ou « audiodescription » définie par défaut (drapeau OU titre).
    const risky = defaults
      .map((t) => ({
        t,
        commentary: !!t.isCommentary || titleSaysCommentary(t.title),
        ad: kind === "audio" && (!!t.isVisualImpaired || titleSaysAudioDescription(t.title)),
      }))
      .filter((r) => r.commentary || r.ad);
    if (risky.length > 0) {
      const n = risky.length;
      const parts = [
        ...(risky.some((r) => r.commentary) ? ["« commentaire »"] : []),
        ...(risky.some((r) => r.ad) ? ["« audiodescription »"] : []),
      ].join(" ou ");
      const f = kind === "audio";
      const subject = n === 1
        ? `${f ? "Une" : "Un"} ${noun(kind, 1)} ${parts} est défini${f ? "e" : ""} par défaut`
        : `${n} ${noun(kind, n)} ${parts} sont défini${f ? "e" : ""}s par défaut`;
      out.push({
        code: "default_commentary_or_ad",
        indexes: risky.map((r) => r.t.index),
        message: `${subject} : ${f ? "la piste principale risque de ne pas être lue" : "le sous-titre principal risque de ne pas être affiché"} par défaut.`,
      });
    }
  }

  // 2. Deux pistes forcées (ou plus) dans la même langue.
  const forcedByLang = new Map<string, WarnTrack[]>();
  for (const t of tracks) {
    if (!t.isForced) continue;
    const key = isUnd(t.lang) ? "und" : t.lang.trim().toLowerCase();
    forcedByLang.set(key, [...(forcedByLang.get(key) ?? []), t]);
  }
  for (const [lang, list] of forcedByLang) {
    if (list.length < 2) continue;
    out.push({
      code: "duplicate_forced",
      indexes: list.map((t) => t.index),
      message: `${list.length} pistes forcées en ${langLabel(lang)} : une seule sera utilisée par le lecteur.`,
    });
  }

  // 2b. Sous-titre à la fois SDH et forcé : le forcé ne porte que les répliques étrangères, le SDH
  //     tout le dialogue et les bruitages — les deux drapeaux s'excluent.
  if (kind === "subtitle") {
    const both = tracks.filter((t) => t.isHearingImpaired && t.isForced);
    if (both.length > 0) {
      out.push({
        code: "sdh_and_forced",
        indexes: both.map((t) => t.index),
        message:
          both.length === 1
            ? "Un sous-titre est à la fois SDH et Forcé : ces deux drapeaux s'excluent (le forcé ne porte que les répliques étrangères)."
            : `${both.length} sous-titres sont à la fois SDH et Forcé : ces deux drapeaux s'excluent (le forcé ne porte que les répliques étrangères).`,
      });
    }
  }

  // 3. Piste de langue inconnue incluse.
  const und = tracks.filter((t) => isUnd(t.lang));
  if (und.length > 0) {
    out.push({
      code: "undefined_language",
      indexes: und.map((t) => t.index),
      message:
        und.length === 1
          ? "Une piste n'indique pas sa langue : choisissez-la pour que votre lecteur la propose sous le bon nom."
          : `${und.length} pistes n'indiquent pas leur langue : choisissez-la pour que votre lecteur les propose sous le bon nom.`,
    });
  }

  // 4. Titre qui annonce un attribut dont le drapeau n'est pas posé.
  if (kind === "subtitle") {
    const unmarked = tracks.filter((t) => !t.isForced && titleSaysForced(t.title));
    if (unmarked.length > 0) {
      out.push({
        code: "unmarked_forced",
        indexes: unmarked.map((t) => t.index),
        message:
          unmarked.length === 1
            ? "Un sous-titre est intitulé « forcé » mais n'a pas le drapeau Forcé."
            : `${unmarked.length} sous-titres sont intitulés « forcé » sans avoir le drapeau Forcé.`,
      });
    }

    const sdh = tracks.filter((t) => !t.isHearingImpaired && titleSaysSdh(t.title));
    if (sdh.length > 0) {
      out.push({
        code: "unmarked_sdh",
        indexes: sdh.map((t) => t.index),
        message: sdh.length === 1
          ? `${titledSubject(kind, 1)} « SDH » mais n'a pas le drapeau SDH.`
          : `${titledSubject(kind, sdh.length)} « SDH » sans avoir le drapeau SDH.`,
      });
    }
  }

  if (kind === "audio") {
    const ad = tracks.filter((t) => !t.isVisualImpaired && titleSaysAudioDescription(t.title));
    if (ad.length > 0) {
      out.push({
        code: "unmarked_audio_description",
        indexes: ad.map((t) => t.index),
        message: ad.length === 1
          ? `${titledSubject(kind, 1)} « audiodescription » mais n'a pas le drapeau Audiodescription.`
          : `${titledSubject(kind, ad.length)} « audiodescription » sans avoir le drapeau Audiodescription.`,
      });
    }
  }

  const commentary = tracks.filter((t) => !t.isCommentary && titleSaysCommentary(t.title));
  if (commentary.length > 0) {
    out.push({
      code: "unmarked_commentary",
      indexes: commentary.map((t) => t.index),
      message: commentary.length === 1
        ? `${titledSubject(kind, 1)} « commentaire » mais n'a pas le drapeau Commentaire.`
        : `${titledSubject(kind, commentary.length)} « commentaire » sans avoir le drapeau Commentaire.`,
    });
  }

  return out;
}
