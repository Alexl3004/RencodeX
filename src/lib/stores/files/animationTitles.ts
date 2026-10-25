/**
 * Titres d'animation (hors animé japonais) connus : indice fort quand le nom du fichier ne contient
 * aucun mot-clé (« Le.Roi.Lion.1994.MULTi.1080p.mkv »).
 *
 * Liste VOLONTAIREMENT courte et facile à étendre : une entrée par ligne.
 *  - « Titre »           → correspond quelle que soit l'année ;
 *  - « Titre (1994) »    → exige la même année dans le nom (titres ambigus avec un film live :
 *                          « Soul », « Up », « Cars »…). Sans année dans le nom, l'entrée est ignorée.
 * Casse, accents et ponctuation sont ignorés. Titres français ET originaux.
 *
 * Œuvres d'origine JAPONAISE : écrites `{ title: "…", origin: "jp" }`. Elles restent des titres
 * d'animation connus (même effet qu'une chaîne simple dans `isKnownAnimationTitle`), mais
 * `isJapaneseAnimationTitle` les signale pour qu'on ne les confonde pas avec de l'animation
 * occidentale. Sans piste japonaise (VF seule), le score ne les classe PAS « Animé » : la
 * langue des pistes est le seul indice « animé » ; elles ressortent « Film d'animation ».
 */
export type AnimationOrigin = "jp";
export interface AnimationTitleEntry { title: string; origin?: AnimationOrigin }

export const ANIMATION_TITLES: readonly (string | AnimationTitleEntry)[] = [
  // Films — Disney / Pixar
  "Le Roi Lion", "The Lion King", "La Reine des neiges", "Frozen", "Toy Story", "Le Monde de Nemo",
  "Finding Nemo", "Les Indestructibles", "The Incredibles", "Ratatouille", "WALL-E", "Vice-Versa",
  "Inside Out", "Coco (2017)", "Soul (2020)", "Up (2009)", "Cars (2006)", "Luca (2021)",
  "Rebelle (2012)", "Brave (2012)", "Encanto", "Vaiana", "Moana", "Raiponce", "Tangled",
  "La Belle et la Bête (1991)", "Aladdin (1992)", "La Petite Sirène (1989)", "Le Livre de la jungle (1967)",
  "Les Aristochats", "Mulan (1998)", "Tarzan (1999)", "Zootopie", "Zootopia", "Les Nouveaux Héros", "Big Hero 6",
  // Films — DreamWorks / Illumination / autres
  "Shrek", "Madagascar", "Kung Fu Panda", "Dragons", "How to Train Your Dragon", "Les Croods", "Le Chat Potté",
  "Puss in Boots", "Moi, moche et méchant", "Despicable Me", "Les Minions", "Minions", "Comme des bêtes",
  "The Secret Life of Pets", "Sing (2016)", "L'Âge de glace", "Ice Age", "Rio (2011)", "Happy Feet",
  "Les Lapins crétins", "Spider-Man New Generation", "Spider-Man: Into the Spider-Verse", "Arcane",
  { title: "Le Voyage de Chihiro", origin: "jp" }, { title: "Spirited Away", origin: "jp" },
  { title: "Princesse Mononoké", origin: "jp" }, { title: "Mon voisin Totoro", origin: "jp" },
  { title: "Ponyo sur la falaise", origin: "jp" },
  // Films tirés d'animés (sans année : titres sans ambiguïté avec un film live). Le titre nettoyé doit être
  // IDENTIQUE à l'entrée (articles, casse et ponctuation mis à part) : une variante de nom = une entrée.
  { title: "Black Clover - Sword of the Wizard King", origin: "jp" },
  { title: "Blue Lock The Movie Episode Nagi", origin: "jp" }, { title: "Blue Lock Episode Nagi", origin: "jp" },
  { title: "The Quintessential Quintuplets Movie", origin: "jp" },
  { title: "Toaru Majutsu no Index - The Miracle of Endymion", origin: "jp" },
  { title: "A Certain Magical Index: The Miracle of Endymion", origin: "jp" },
  "Wallace et Gromit", "Wallace & Gromit", "Chicken Run", "Les Pirates !", "Coraline (2009)", "Kubo et l'armure magique",
  "Persepolis", "Ernest et Célestine", "Kirikou et la sorcière", "Astérix et Obélix", "Astérix : Le Domaine des dieux",
  // Séries
  "Bluey", "Les Simpson", "The Simpsons", "South Park", "Family Guy", "Les Griffin", "Futurama", "Rick and Morty",
  "Bob l'éponge", "SpongeBob SquarePants", "Peppa Pig", "Pat' Patrouille", "PAW Patrol", "Adventure Time",
  "Gravity Falls", "Phinéas et Ferb", "Phineas and Ferb", "Avatar : Le Dernier Maître de l'air",
  "Avatar: The Last Airbender", "La Légende de Korra", "Star Wars: The Clone Wars", "Star Wars: Rebels",
  "Bojack Horseman", "Archer (2009)", "Les Razmoket", "Scooby-Doo", "Tom et Jerry", "Tom and Jerry",
  "Les Looney Tunes", "Invincible (2021)", "Love, Death & Robots", "Castlevania", "Primal", "Big Mouth",
  "Bob's Burgers", "American Dad", "Les Schtroumpfs", "Miraculous", "Ladybug", "Code Lyoko", "Totally Spies",
  "Kaeloo", "Oggy et les cafards", "Les Lapins crétins : invasion", "Trolls", "Hilda", "Arcane", "Pocoyo",
];

/** Minuscules, sans accents ni ponctuation, espaces simples. */
export function normalizeTitle(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Retire un article initial (« le roi lion » → « roi lion ») pour tolérer « Roi Lion, Le » / « Le Roi Lion ». */
function stripArticle(s: string): string {
  return s.replace(/^(?:le|la|les|l|the|un|une)\s+/u, "");
}

/** « v2 », « v10 » en fin de titre normalisé. */
const VERSION_SUFFIX = /\s+v\d{1,2}$/u;

const YEAR_IN_ENTRY = /\s*\((\d{4})\)\s*$/;

interface Entry { key: string; year?: string }

function parse(raw: string): Entry {
  const m = YEAR_IN_ENTRY.exec(raw);
  const year = m?.[1];
  return { key: stripArticle(normalizeTitle(raw.replace(YEAR_IN_ENTRY, ""))), year };
}

/** Index clé → années exigées (`null` = toutes les années acceptées). */
type TitleIndex = Map<string, Set<string> | null>;

function buildIndex(titles: readonly (string | AnimationTitleEntry)[], only?: AnimationOrigin): TitleIndex {
  const idx: TitleIndex = new Map();
  for (const e of titles) {
    const raw = typeof e === "string" ? e : e.title;
    if (only && (typeof e === "string" || e.origin !== only)) continue;
    const { key, year } = parse(raw);
    if (!key) continue;
    if (!year) { idx.set(key, null); continue; }
    const cur = idx.get(key);
    if (cur === null) continue;           // déjà accepté pour toutes les années
    (cur ?? idx.set(key, new Set()).get(key)!).add(year);
  }
  return idx;
}

const INDEX = buildIndex(ANIMATION_TITLES);
const JP_INDEX = buildIndex(ANIMATION_TITLES, "jp");

/**
 * Le titre (ou un nom de dossier) figure-t-il dans la liste ?
 * `year` : année lue dans le nom du fichier (vide si absente).
 */
export function isKnownAnimationTitle(candidate: string, year = "", index: TitleIndex = INDEX): boolean {
  const withoutYear = candidate.replace(/[([]?\b(?:19|20)\d{2}\b[)\]]?/g, " ");
  const base = stripArticle(normalizeTitle(withoutYear));
  // Numéro de version de release en fin de nom (« … Nagi v2 ») : ignoré, sans quoi chaque « v2 » rate la liste.
  const key = index.has(base) ? base : base.replace(VERSION_SUFFIX, "");
  if (!key || !index.has(key)) return false;
  const years = index.get(key)!;
  return years === null || (year !== "" && years.has(year));
}

/**
 * Le titre est-il une œuvre d'animation JAPONAISE de la liste (Ghibli…) ? Toujours inclus dans
 * `isKnownAnimationTitle` ; ce signal sert aux étapes qui distinguent l'origine (phase 2).
 */
export function isJapaneseAnimationTitle(candidate: string, year = ""): boolean {
  return isKnownAnimationTitle(candidate, year, JP_INDEX);
}
