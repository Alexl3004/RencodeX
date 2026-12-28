// allLangs.ts — « Toutes les langues » : une liste de langues à garder (réglage commun, préréglage ou exception) peut
// contenir `ALL_LANGS` au lieu de codes. Elle est remplacée par les langues présentes dans le fichier avant tout usage
// (interface, nom de sortie, job) : le backend et les préréglages enregistrés ne voient que des listes de textes.

export const ALL_LANGS = "*";

export function keepsAllLangs(langs: Iterable<string>): boolean {
  for (const l of langs) if (l === ALL_LANGS) return true;
  return false;
}

/** Langues demandées, « toutes » remplacé par `present`. */
export function expandAllLangs(wanted: ReadonlySet<string>, present: Iterable<string>): Set<string> {
  return keepsAllLangs(wanted) ? new Set(present) : new Set(wanted);
}

/** Langues des pistes d'un type, corrections de langue comprises. */
export function presentLangsOf(
  streams: readonly { index: number; codec_type: string; language: string }[],
  kind: "audio" | "subtitle",
  langOverrides: Readonly<Record<string, string>> | undefined,
): Set<string> {
  return new Set(streams.filter((s) => s.codec_type === kind).map((s) => langOverrides?.[String(s.index)] ?? s.language));
}

/** Codes d'une liste pour un résumé (« fre, eng », « toutes ») ; `empty` si elle est vide. */
export function langCodesText(langs: readonly string[], empty: string, all = "toutes"): string {
  return keepsAllLangs(langs) ? all : langs.join(", ") || empty;
}
