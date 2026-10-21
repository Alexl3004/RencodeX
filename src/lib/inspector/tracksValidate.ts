// tracksValidate.ts — validation des SAISIES de langue et de titre de piste (lot B2b-1).
//
// Reproduit l'existant, sans règle inventée :
//  - langue : code à 3 lettres minuscules (même regex que `langTags.ts` / `defaultAudio.ts`, qui ne
//    l'exportent pas — dette : extraction commune à planifier hors B2b). « und » passe naturellement.
//    Les LECTURES tolèrent "" (≡ « und »), mais une SAISIE vide est refusée.
//  - titre : le backend (`sanitize_metadata_text`) retire les caractères de contrôle puis `trim`.
//    On ne rejette donc que les caractères de contrôle. "" est valide (un titre vide supprime le
//    tag) ; aucune longueur max n'existe dans le projet. Le placeholder « Sans titre » reste à l'UI.

export type Validation = { valid: boolean; message?: string };

const LANG_RE = /^[a-z]{3}$/;
// Même catégorie que `char::is_control` côté Rust (Unicode Cc).
const CONTROL_RE = /\p{Cc}/u;

/** Forme normalisée d'une saisie de langue (`trim` + minuscules) — celle à écrire si elle est valide. */
export const normalizeLangInput = (lang: string): string => lang.trim().toLowerCase();

export function validateLang(lang: string): Validation {
  const l = normalizeLangInput(lang);
  if (l === "") return { valid: false, message: "Choisissez une langue." };
  if (!LANG_RE.test(l)) return { valid: false, message: "Code de langue invalide : 3 lettres attendues (ex. fre, eng, jpn)." };
  return { valid: true };
}

export function validateName(name: string): Validation {
  if (CONTROL_RE.test(name)) return { valid: false, message: "Le titre ne peut pas contenir de caractères de contrôle." };
  return { valid: true };
}
