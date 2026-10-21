// profileOverrides.ts — passerelle « ProfileKey ↔ corrections utilisateur ».
//
// Le sélecteur « Type de média » (onglet Configuration) expose les 5 clés de ProfileKey,
// mais le fichier ne stocke que DEUX champs : `content_kind_override` (movie|series|anime)
// et `animation_override` (true|false). `detectProfileKey` relit ces deux champs :
//   anime                 ← content_kind_override = anime (l'animation n'y change rien)
//   animation_movie/series← animation effective ET type movie/series
//   movie / series        ← type movie/series ET animation écartée
// Choisir « Film » doit donc FORCER animation = false : sinon un fichier rangé dans un
// dossier « Animation » resterait « Film d'animation » malgré le choix de l'utilisateur.
//
// Pur (aucune dépendance Svelte / Tauri). Aucun nouveau champ AppFile.

import type { MediaKind } from "../stores/types";
import { PROFILE_KEYS, PROFILE_LABELS, type ProfileKey } from "../stores/encoding/contentProfiles";

export interface ProfileOverrides {
  content_kind_override: MediaKind | null;
  animation_override: boolean | null;
}

/** « Automatique » : aucune correction, `detectProfileKey` décide. */
export const AUTO_OVERRIDES: Readonly<ProfileOverrides> = Object.freeze({
  content_kind_override: null,
  animation_override: null,
});

const OVERRIDES_BY_KEY: Readonly<Record<ProfileKey, Readonly<ProfileOverrides>>> = {
  movie:            { content_kind_override: "movie",  animation_override: false },
  series:           { content_kind_override: "series", animation_override: false },
  // Animation non épinglée : sans effet sur le profil d'un animé, on ne force rien.
  anime:            { content_kind_override: "anime",  animation_override: null },
  animation_movie:  { content_kind_override: "movie",  animation_override: true },
  animation_series: { content_kind_override: "series", animation_override: true },
};

/** Corrections à écrire pour obtenir ce profil (copie : modifiable sans effet de bord). */
export function overridesFromProfileKey(key: ProfileKey): ProfileOverrides {
  return { ...OVERRIDES_BY_KEY[key] };
}

/**
 * Profil imposé par ces corrections, ou `null` s'il dépend de la détection automatique
 * (type non corrigé, ou film/série sans correction d'animation) : dans ce cas, utiliser
 * `detectProfileKey(file)` sur le fichier.
 */
export function profileKeyFromOverrides(
  o: { content_kind_override?: MediaKind | null; animation_override?: boolean | null },
): ProfileKey | null {
  const kind = o.content_kind_override ?? null;
  const anim = o.animation_override;
  if (kind === "anime") return "anime";
  if ((kind === "movie" || kind === "series") && typeof anim === "boolean") {
    if (kind === "movie") return anim ? "animation_movie" : "movie";
    return anim ? "animation_series" : "series";
  }
  return null;
}

/** Options du sélecteur « Type de média », dans l'ordre de `PROFILE_KEYS`. */
export function profileSelectOptions(): { value: ProfileKey; label: string }[] {
  return PROFILE_KEYS.map((value) => ({ value, label: PROFILE_LABELS[value] }));
}
