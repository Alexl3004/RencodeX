// streamPlan.ts — décisions PURES du lecteur à la demande (aperçu du calage par Media Source Extensions).
// Le moteur (`streamEngine.ts`) lit l'état du tampon et du lecteur, ce module dit quoi faire :
//   · relancer le flux ffmpeg ailleurs (saut hors du tampon, ou fin d'une plage déjà lue sans flux qui la prolonge) ;
//   · mettre le flux en pause (assez d'avance, ou le lecteur est dans une autre plage) ou le reprendre ;
//   · purger le tampon loin de la position (le navigateur limite sa taille).
// Tous les temps sont en secondes, dans le temps du média (= temps réel de la vidéo d'origine).

export interface Range { start: number; end: number }

/** Tolérance au début d'une plage : la première image d'un flux tombe quelques ms après la position demandée. */
export const START_TOLERANCE = 0.12;
/** Le flux redémarre un peu AVANT la position demandée : reculer d'une image ne relance rien. */
export const LEAD_IN = 0.5;
/** Avance au-delà de laquelle on met le flux en pause, et en deçà de laquelle on le reprend. */
export const AHEAD_HIGH = 60;
export const AHEAD_LOW = 30;
/** Délai minimal entre deux relances : un glisser sur la frise ne lance pas un ffmpeg par pixel. */
export const RESTART_GAP_MS = 250;
/** Copie directe : données reçues depuis ce délai sans rien de lisible à la position → la WebView ne sait pas la lire. */
export const COPY_STALL_MS = 3000;
/** Fin de plage proche (sans flux qui la prolonge) : on relance le flux à sa fin. */
export const REFILL = 5;
/** Ce qu'on garde derrière et devant la position quand on purge le tampon. */
export const KEEP_BEHIND = 60;
export const KEEP_AHEAD = 180;
/** Un flux qui vient de démarrer couvre bientôt cette fenêtre : inutile de le relancer pour un saut proche. */
const ARRIVING = 8;

export function toRanges(b: { length: number; start(i: number): number; end(i: number): number }): Range[] {
  const out: Range[] = [];
  for (let i = 0; i < b.length; i++) out.push({ start: b.start(i), end: b.end(i) });
  return out;
}

/** Plage qui contient `t` (début tolérant, fin exclue), ou `null`. */
export function rangeAt(ranges: readonly Range[], t: number): Range | null {
  return ranges.find((r) => t >= r.start - START_TOLERANCE && t < r.end) ?? null;
}

export interface TickInput {
  ranges: readonly Range[];
  /** Position du lecteur. */
  cur: number;
  /** Début du flux en cours (temps du média), `null` s'il n'y a pas de flux. */
  streamStart: number | null;
  /** Le flux en cours produit encore (ni fini, ni en erreur). */
  streamLive: boolean;
  paused: boolean;
  /** Fin du média. */
  total: number;
  /** Avance maximale (s) ; `AHEAD_HIGH` par défaut, moins pour une copie directe à haut débit. */
  aheadHigh?: number;
}

export interface TickPlan {
  /** Relancer le flux à cette position (déjà reculée de `LEAD_IN` quand il le faut), ou `null`. */
  restartAt: number | null;
  /** État de pause voulu pour le flux en cours. */
  pause: boolean;
}

export function planTick(i: TickInput): TickPlan {
  const here = rangeAt(i.ranges, i.cur);
  const head = i.streamStart === null ? null : rangeAt(i.ranges, i.streamStart);
  const feeding = i.streamLive && i.streamStart !== null;

  if (!here) {
    // Position non tamponnée : le flux en cours y arrive-t-il bientôt ?
    const arriving = feeding && i.streamStart! <= i.cur + START_TOLERANCE && i.cur <= (head ? head.end : i.streamStart!) + ARRIVING;
    if (arriving) return { restartAt: null, pause: false };
    return { restartAt: Math.max(0, i.cur - LEAD_IN), pause: false };
  }

  const inHead = head !== null && here.start === head.start;
  if (inHead && feeding) {
    const ahead = here.end - i.cur;
    const high = i.aheadHigh ?? AHEAD_HIGH;
    return { restartAt: null, pause: ahead > (i.paused ? high * (AHEAD_LOW / AHEAD_HIGH) : high) };
  }
  // Plage déjà lue (le flux, s'il y en a un, remplit ailleurs) : on le prolonge quand on approche de sa fin.
  const nearEnd = here.end - i.cur < REFILL && here.end < i.total - 0.5;
  if (nearEnd) return { restartAt: Math.max(0, here.end - 0.5), pause: false };
  return { restartAt: null, pause: feeding && head !== null };
}

/** Portion du tampon à retirer (une à la fois), ou `null`. */
export function planEvict(ranges: readonly Range[], cur: number, total: number): Range | null {
  if (ranges.length === 0) return null;
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  if (first.start < cur - KEEP_BEHIND - 1) return { start: first.start, end: cur - KEEP_BEHIND };
  if (last.end > cur + KEEP_AHEAD + 1) return { start: cur + KEEP_AHEAD, end: Math.max(total, last.end) };
  return null;
}
