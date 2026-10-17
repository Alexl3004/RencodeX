// trackWarnings.ts
// Avertissements du panneau « Pistes » : incohérences qui provoquent de mauvaises surprises
// sur un lot de fichiers (aucune piste par défaut, deux forcées dans la même langue,
// piste « Indéfini » incluse, sous-titre forcé non marqué forcé).
// Pur (aucune dépendance Svelte / Tauri) → testable seul. Ne bloque rien : informatif.

export type TrackWarningCode =
  | "no_default"
  | "duplicate_forced"
  | "undefined_language"
  | "unmarked_forced";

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
   * savoir ici laquelle sera retenue, donc pas d'avertissement « aucune par défaut ».
   */
  defaultIsAutomatic?: boolean;
}

const UND = new Set(["", "und", "undefined", "unk"]);
const isUnd = (lang: string) => UND.has((lang ?? "").trim().toLowerCase());

/** Le titre annonce un sous-titre forcé (forced, forcé(s), forzado…). */
export function titleSaysForced(title: string | undefined): boolean {
  return /(?<![\p{L}\p{N}])for(?:ced|c[eé]e?s?|zados?|zadas?)(?![\p{L}\p{N}])/iu.test((title ?? "").normalize("NFC"));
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

  // 1. Aucune piste par défaut (audio : un lecteur choisira au hasard la piste lue).
  if (kind === "audio" && !opts.defaultIsAutomatic && !tracks.some((t) => t.isDefault)) {
    out.push({
      code: "no_default",
      indexes: [],
      message: "Aucune piste audio par défaut : le lecteur choisira à votre place.",
    });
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

  // 3. Piste « Indéfini » incluse.
  const und = tracks.filter((t) => isUnd(t.lang));
  if (und.length > 0) {
    out.push({
      code: "undefined_language",
      indexes: und.map((t) => t.index),
      message:
        und.length === 1
          ? "Une piste de langue « Indéfini » est incluse : attribuez-lui une langue."
          : `${und.length} pistes de langue « Indéfini » sont incluses : attribuez-leur une langue.`,
    });
  }

  // 4. Sous-titre dont le titre dit « forcé » mais dont le drapeau ne l'est pas.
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
  }

  return out;
}
