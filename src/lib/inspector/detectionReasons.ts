// detectionReasons.ts — les raisons de la détection (`resolveDetection`), traduites en français courant pour l'onglet
// Détection. Logique pure : aucune décision n'est prise ici, le calcul et ses libellés d'origine ne changent pas (ils
// restent lisibles dans « Détails »). Une raison inconnue est rendue telle quelle.

export interface ReasonLine {
  text: string;
  /** L'indice va contre le type retenu par le score (points négatifs). */
  against: boolean;
}

export interface ReasonsView {
  /** « 4 points, seuil 3 » ; "" quand le type ne vient pas d'un score. */
  score: string;
  lines: ReasonLine[];
}

const HINTS: Record<string, string> = {
  "piste japonaise": "Une piste audio japonaise",
  "japonais en première piste": "Le japonais en première piste audio",
  "japonais sans anglais": "Pas d'audio anglais",
  "épisode sans saison": "Des épisodes numérotés sans saison",
  "mention OVA / ONA / anime": "« OVA », « ONA » ou « anime » dans le nom",
  "groupe de fansub en tête de nom": "Un nom de groupe de fansub en tête du fichier",
  "durée d'épisode d'animé": "Une durée d'épisode d'animé",
  "épisode long (série live)": "Une durée longue pour un épisode d'animé",
  "mention « animation » dans le nom": "Le mot « animation » dans le nom",
  "studio d'animation dans le nom": "Un studio d'animation dans le nom",
  "mention « Movie » avec indice animé": "« Movie » dans le nom, avec d'autres indices d'animé",
};
const KINDS: Record<string, string> = { anime: "Animé", series: "Série", movie: "Film" };

function hint(raw: string): string {
  if (HINTS[raw]) return HINTS[raw];
  const m = /^(dossier d'animation connu|dossier|titre d'animation connu|tag) (« .+)$/.exec(raw);
  if (!m) return raw;
  if (m[1] === "tag") return `Une étiquette du fichier : ${m[2]}`;
  return m[1] === "titre d'animation connu" ? `Un titre d'animation connu : ${m[2]}` : `Le dossier ${m[2]}`;
}

/** Une raison → sa phrase ; `null` si elle ne fait que répéter une autre ligne ou annoncer le score. */
function explain(reason: string, all: readonly string[]): ReasonLine | null {
  if (/^score (animé|animation) /.test(reason)) return null;
  const scored = /^heuristique (?:animé|animation) : ([+-]?\d+) (.+)$/.exec(reason);
  if (scored) return { text: hint(scored[2]), against: scored[1].startsWith("-") };

  const forced = /^type forcé manuellement : (\w+)$/.exec(reason);
  if (forced) return { text: `Vous avez choisi le type « ${KINDS[forced[1]] ?? forced[1]} »`, against: false };
  const anim = /^animation forcée manuellement : (oui|non)$/.exec(reason);
  if (anim) return all.some((r) => r.startsWith("type forcé")) ? null : { text: `Vous avez indiqué ${anim[1] === "oui" ? "une animation" : "que ce n'est pas une animation"}`, against: false };

  const exact = /^base \(exacte\) (« .+? »(?: \(\d+\))?) : (.+)$/.exec(reason);
  if (exact) {
    const what = exact[2].startsWith("pas d'animation") ? "n'est pas une animation"
      : exact[2].startsWith("animation d'origine japonaise") ? "est une animation japonaise" : "est une animation, mais pas japonaise";
    return { text: `La fiche TMDB ${exact[1]} ${what}`, against: false };
  }
  if (/^base \(exacte\) : /.test(reason))
    return all.some((r) => /^base \(exacte\) «/.test(r)) ? null : { text: reason.endsWith("animation") ? "La fiche TMDB est une animation" : "La fiche TMDB n'est pas une animation", against: false };
  const close = /^([+-]\d+) base \(proche\) (« .+? »(?: \(\d+\))?) : (.+)$/.exec(reason);
  if (close) {
    const what = close[3] === "animation" ? "est une animation" : close[3] === "pas d'origine japonaise" ? "n'est pas japonaise" : "n'est pas une animation";
    return { text: `La fiche TMDB la plus proche, ${close[2]}, ${what}`, against: close[1].startsWith("-") };
  }
  if (reason.startsWith("base injoignable")) return { text: "TMDB injoignable : type déduit du nom et des pistes", against: false };
  if (reason.startsWith("verdict de la base ignoré")) return { text: "Fiche TMDB trop incertaine pour décider du type", against: false };
  return { text: reason, against: false };
}

export function explainReasons(reasons: readonly string[]): ReasonsView {
  const score = (what: string) => {
    const m = reasons.map((r) => new RegExp(`^score ${what} (-?\\d+) \\(seuil (\\d+)\\) → (\\w+)$`).exec(r)).find(Boolean);
    return m ? { pts: Number(m[1]), min: Number(m[2]), to: m[3] } : null;
  };
  const anime = score("animé");
  const animation = score("animation");
  const isAnime = anime?.to === "anime";
  const won = isAnime ? anime : animation?.to === "oui" ? animation : null;

  const lines: ReasonLine[] = [];
  // Ni animé, ni type imposé : c'est le numéro d'épisode qui sépare une série d'un film.
  if (anime && !isAnime) lines.push({ text: anime.to === "series" ? "Un numéro d'épisode dans le nom" : "Pas de numéro d'épisode dans le nom", against: false });
  for (const r of reasons) {
    // Animé retenu : les indices d'animation occidentale n'ont pas joué.
    if (isAnime && r.startsWith("heuristique animation")) continue;
    const l = explain(r, reasons);
    if (l && !lines.some((x) => x.text === l.text)) lines.push(l);
  }
  const plural = (n: number) => `${n} point${Math.abs(n) > 1 ? "s" : ""}`;
  return {
    score: won ? `${plural(won.pts)}, seuil ${won.min}` : anime ? `animé écarté : ${plural(anime.pts)}, seuil ${anime.min}` : "",
    lines,
  };
}
