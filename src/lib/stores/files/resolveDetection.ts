/**
 * Résolveur UNIQUE du type de contenu d'un fichier : film / série / animé + « animation ».
 *
 * Pur (aucune dépendance Svelte / Tauri), synchrone : le verdict de la base distante n'est jamais
 * « cherché » ici, il est lu sur le fichier (`remote_kind`, posé par le store à l'arrivée de
 * l'événement `kind-lookup-result`). Tous les détecteurs de l'application (`detectContentKind`,
 * `isAnimationContent`, `isAnimeContent`, `detectProfileKey`) passent par `resolveDetection` ;
 * c'est le seul module qui appelle `scoreAnime` / `scoreAnimation`.
 *
 * Priorité, appliquée séparément au TYPE (`kind`) et à l'ANIMATION (`animation`) :
 *  1. correction manuelle (`content_kind_override` / `animation_override`)        → source `override`
 *  2. base, confiance « exacte » : décisive                                       → source `remote`
 *  3. base, confiance « proche » : pèse ±4 dans le score d'animation et sert de
 *     garde-fou négatif pour « animé » (jamais de bonus : un animé exige une base exacte
 *     ou l'heuristique)                                                           → source `remote`
 *  4. heuristique de la phase 1 (`scoreAnime` / `scoreAnimation`)                 → source `heuristic`
 * Verdict absent, « ambiguë », « aucune » ou base injoignable (`remote_state === "unreachable"`) :
 * comme s'il n'y avait pas de verdict (heuristique, comportement de la phase 1).
 *
 * Règles de la base « exacte » :
 *  - pas d'animation                       → jamais animé (veto : drama live japonais, piste jpn comprise) ;
 *  - animation + langue d'origine `ja`     → animé, même sans piste japonaise (VF seule) ;
 *  - animation + autre langue (donghua, manhwa, Disney, Bluey…) → PAS animé : film / série, `animation: true`.
 */
import type { DetectionSource, MediaKind, RemoteConfidence, RemoteKindResult } from "../types";
import {
  ANIME_THRESHOLD,
  ANIMATION_THRESHOLD,
  isMediaKind,
  scoreAnime,
  scoreAnimation,
  type KindInput,
} from "./mediaKind";

/** Poids du verdict « proche » dans le score d'animation (et malus de garde-fou pour « animé »). */
export const REMOTE_CLOSE_WEIGHT = 4;

export interface Detection {
  kind: MediaKind;
  /** Animation (hors animé japonais) : ne sert qu'au choix du profil de préréglage (`detectProfileKey`). */
  animation: boolean;
  /**
   * D'où vient le résultat : `override` si l'utilisateur a corrigé le type OU l'animation, sinon `remote`
   * si le verdict de la base a participé (exact, ou proche pris en compte), sinon `heuristic`.
   */
  source: DetectionSource;
  /** Confiance du verdict distant stocké sur le fichier (même s'il est ignoré), `null` sans verdict ou injoignable. */
  confidence: RemoteConfidence | null;
  /** Raisons lisibles, dans l'ordre de décision (débogage, infobulle, Inspector). */
  reasons: string[];
}

type Level = "exact" | "close";
interface Verdict {
  level: Level;
  r: RemoteKindResult;
}

/** Le verdict stocké sur le fichier, s'il est exploitable (exact / proche, base joignable). */
function usableVerdict(file: KindInput): Verdict | null {
  const r = file.remote_kind;
  if (!r || file.remote_state === "unreachable") return null;
  return r.confidence === "exact" || r.confidence === "close" ? { level: r.confidence, r } : null;
}

/**
 * Œuvre japonaise ? `true` / `false` d'après la langue d'origine (seul `ja` compte, voir Q2), `null` si
 * la base ne la donne pas (on se rabat alors sur le pays d'origine, sinon inconnu).
 */
function isJapanese(r: RemoteKindResult): boolean | null {
  if (r.original_language) return r.original_language.toLowerCase() === "ja";
  if (r.origin_country.length > 0) return r.origin_country.some((c) => c.toUpperCase() === "JP");
  return null;
}

const label = (r: RemoteKindResult): string => `« ${r.title} »${r.year ? ` (${r.year})` : ""}`;

export function resolveDetection(file: KindInput): Detection {
  const reasons: string[] = [];
  const verdict = usableVerdict(file);

  const stored = file.remote_kind && file.remote_state !== "unreachable" ? file.remote_kind : null;
  const confidence: RemoteConfidence | null = stored ? stored.confidence : null;
  if (file.remote_state === "unreachable") {
    reasons.push("base injoignable : heuristique conservée");
  } else if (stored && !verdict) {
    reasons.push(`verdict de la base ignoré (confiance « ${stored.confidence} »)`);
  }

  const episode = !!file.cleaned?.season_episode;
  const plainKind: MediaKind = episode ? "series" : "movie";
  let usedOverride = false;
  let usedRemote = false;

  // ── Type de contenu ──────────────────────────────────────────────────────
  let kind: MediaKind;
  if (isMediaKind(file.content_kind_override)) {
    kind = file.content_kind_override;
    usedOverride = true;
    reasons.push(`type forcé manuellement : ${kind}`);
  } else if (verdict?.level === "exact") {
    const r = verdict.r;
    usedRemote = true;
    const jp = isJapanese(r);
    if (!r.is_animation) {
      kind = plainKind;
      const jpn = file.audio_langs.includes("jpn") ? " (piste japonaise ignorée : prise de vue réelle)" : "";
      reasons.push(`base (exacte) ${label(r)} : pas d'animation → jamais animé${jpn}`);
    } else if (jp === true) {
      kind = "anime";
      const noJpn = file.audio_langs.includes("jpn") ? "" : ", sans piste japonaise";
      reasons.push(`base (exacte) ${label(r)} : animation d'origine japonaise → animé${noJpn}`);
    } else {
      kind = plainKind;
      const lang = r.original_language ?? "inconnue";
      reasons.push(`base (exacte) ${label(r)} : animation non japonaise (langue d'origine ${lang}) → pas animé`);
    }
  } else {
    const a = scoreAnime(file);
    let score = a.score;
    reasons.push(...a.reasons.map((x) => `heuristique animé : ${x}`));
    if (verdict?.level === "close") {
      const r = verdict.r;
      const against = !r.is_animation || isJapanese(r) === false;
      if (against) {
        score -= REMOTE_CLOSE_WEIGHT;
        usedRemote = true;
        reasons.push(`-${REMOTE_CLOSE_WEIGHT} base (proche) ${label(r)} : ${r.is_animation ? "pas d'origine japonaise" : "pas d'animation"}`);
      }
    }
    kind = score >= ANIME_THRESHOLD ? "anime" : plainKind;
    reasons.push(`score animé ${score} (seuil ${ANIME_THRESHOLD}) → ${kind}`);
  }

  // ── Animation (hors animé japonais) ──────────────────────────────────────
  let animation: boolean;
  if (typeof file.animation_override === "boolean") {
    animation = file.animation_override;
    usedOverride = true;
    reasons.push(`animation forcée manuellement : ${animation ? "oui" : "non"}`);
  } else if (verdict?.level === "exact") {
    animation = verdict.r.is_animation;
    usedRemote = true;
    reasons.push(`base (exacte) : ${animation ? "animation" : "prise de vue réelle"}`);
  } else {
    const a = scoreAnimation(file);
    let score = a.score;
    reasons.push(...a.reasons.map((x) => `heuristique animation : ${x}`));
    if (verdict?.level === "close") {
      const w = verdict.r.is_animation ? REMOTE_CLOSE_WEIGHT : -REMOTE_CLOSE_WEIGHT;
      score += w;
      usedRemote = true;
      reasons.push(`${w > 0 ? "+" : ""}${w} base (proche) ${label(verdict.r)} : ${verdict.r.is_animation ? "animation" : "pas d'animation"}`);
    }
    animation = score >= ANIMATION_THRESHOLD;
    reasons.push(`score animation ${score} (seuil ${ANIMATION_THRESHOLD}) → ${animation ? "oui" : "non"}`);
  }

  const source: DetectionSource = usedOverride ? "override" : usedRemote ? "remote" : "heuristic";
  return { kind, animation, source, confidence, reasons };
}

// ── Enveloppes minces (anciens points d'entrée) ───────────────────────────────

/** Type de contenu effectif : correction manuelle > base > heuristique. */
export function detectContentKind(file: KindInput): MediaKind {
  return resolveDetection(file).kind;
}

/** Animation effective (hors animé japonais) : correction manuelle > base > heuristique. */
export function isAnimationContent(file: KindInput): boolean {
  return resolveDetection(file).animation;
}

/** Le fichier est-il classé « animé » ? */
export function isAnimeContent(file: KindInput): boolean {
  return resolveDetection(file).kind === "anime";
}
