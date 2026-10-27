// ─────────────────────────────────────────────────────────────────────────────
// libraryWizardModel.ts — assistant de CONFIGURATION de la bibliothèque (Paramètres › Bibliothèque).
// Pur (aucune dépendance Svelte / Tauri) : testable seul. Même esprit que presetWizardModel.ts, avec deux différences :
//
//   1. L'assistant travaille sur un BROUILLON (copie de la config). Rien n'est appliqué avant « Terminer » :
//      fermer la fenêtre en cours de route n'abandonne que le brouillon, sans confirmation à demander.
//   2. Deux modes :
//        - « setup » : première configuration (ou « Reprendre pas à pas »). Seule la 1re étape est visitée ;
//          « Terminer » exige d'avoir tout vu, puis ACTIVE le tri ;
//        - « edit »  : modification d'un point depuis le résumé. Toutes les étapes sont déjà visitées (on peut passer de
//          l'une à l'autre librement) ; « Enregistrer » ne change pas l'état Activé / Désactivé.
//
// 6 étapes, une question par étape :
//   Emplacement · Contenus · Dossiers (PAR TYPE : film, série, animé… chacun sa structure) · Cas particuliers · Contrôle · Récapitulatif.
//
// Règles de validité (seules les 2 premières bloquent « Suivant ») :
//   - Emplacement : une racine absolue (globale, ou propre à CHAQUE type coché) ;
//   - Contenus    : au moins un type coché.
// Les autres étapes ont toutes une valeur par défaut raisonnable : on peut les passer d'un clic.
// ─────────────────────────────────────────────────────────────────────────────

import type { LibraryExistsPolicy, LibraryProfile, LibraryReviewMode, LibrarySortConfig, NoSeasonPolicy, TitleSource } from "../types";
import {
  EXISTS_OPTIONS, LIBRARY_PROFILES, LIBRARY_PROFILE_LABELS, NO_SEASON_OPTIONS, REVIEW_OPTIONS,
  cleanLibraryDir, cloneLibrarySortConfig, detectLibraryLayout, profileHasSeason, sanitizeLibrarySortConfig, withLibraryLayout,
  LIBRARY_LAYOUTS,
  type LibraryLayoutId,
} from "../encoding/librarySort";

// ─── Étapes ──────────────────────────────────────────────────────────────────

export interface LibraryWizardStep {
  readonly id: string;
  /** Libellé court de la barre de progression. */
  readonly label: string;
  /** La question posée à l'utilisateur. */
  readonly title: string;
  /** Une phrase d'aide, en langage courant. */
  readonly help: string;
}

export const LIBRARY_STEPS = [
  { id: "root",    label: "Emplacement", title: "Où se trouve votre bibliothèque ?",
    help: "C'est le dossier qui contient (ou contiendra) tous vos films et séries. Les fichiers encodés y seront rangés." },
  { id: "types",   label: "Contenus",    title: "Que faut-il ranger ?",
    help: "Cochez les types de contenu à classer automatiquement. Les autres restent dans le dossier de sortie." },
  { id: "layout",  label: "Dossiers",    title: "Comment organiser les dossiers de chaque type ?",
    help: "Chaque type (film, série, animé…) a sa propre organisation. Choisissez un onglet, puis un schéma ; vous pouvez l'ajuster et lui donner son propre dossier racine." },
  { id: "cases",   label: "Cas particuliers", title: "Et si quelque chose manque ou existe déjà ?",
    help: "Trois situations qui arrivent. Les choix par défaut conviennent à la plupart des bibliothèques." },
  { id: "control", label: "Contrôle",    title: "Voulez-vous contrôler avant de déplacer ?",
    help: "Pour éviter toute surprise, RencodeX peut vous montrer où chaque fichier ira avant de le ranger." },
  { id: "recap",   label: "Terminer",    title: "Récapitulatif",
    help: "Vérifiez le résultat sur un exemple réel, puis terminez." },
] as const satisfies readonly LibraryWizardStep[];

export const LIBRARY_LAST = LIBRARY_STEPS.length - 1;

/** Index des étapes par identifiant (le résumé ouvre l'assistant « sur la bonne étape »). */
export type LibraryStepId = (typeof LIBRARY_STEPS)[number]["id"];
export const libraryStepIndex = (id: LibraryStepId): number => LIBRARY_STEPS.findIndex((s) => s.id === id);

export type LibraryWizardMode = "setup" | "edit";

export interface LibraryWizardState {
  readonly mode: LibraryWizardMode;
  /** Index de l'étape affichée (0-based). */
  readonly step: number;
  /** `visited[i]` : l'étape i a été atteinte au moins une fois. */
  readonly visited: readonly boolean[];
}

/** Assistant tout neuf. `setup` : on part de l'étape 1 ; `edit` : tout est visité, on arrive sur `startStep`. */
export function initialLibraryWizard(mode: LibraryWizardMode = "setup", startStep = 0): LibraryWizardState {
  const step = Math.min(Math.max(Number.isInteger(startStep) ? startStep : 0, 0), LIBRARY_LAST);
  if (mode === "edit") return { mode, step, visited: LIBRARY_STEPS.map(() => true) };
  return { mode, step: 0, visited: LIBRARY_STEPS.map((_, i) => i === 0) };
}

// ─── Validité ────────────────────────────────────────────────────────────────

/** Chemin complet : `D:\…`, `D:/…`, partage réseau `\\serveur\…` ou chemin POSIX `/…`. */
export function isAbsoluteLibraryPath(raw: string | null | undefined): boolean {
  const p = cleanLibraryDir(raw);
  if (!p) return false;
  return /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\/]/.test(p) || p.startsWith("/");
}

/** Types de contenu actuellement rangés. */
export const enabledProfiles = (c: LibrarySortConfig): LibraryProfile[] => LIBRARY_PROFILES.filter((p) => c[p].enabled);

/** Pourquoi l'emplacement est inutilisable ; `null` s'il est bon. */
export function rootProblem(c: LibrarySortConfig): string | null {
  // Une racine propre à un type, si elle est renseignée, doit être complète elle aussi.
  for (const p of enabledProfiles(c)) {
    const own = cleanLibraryDir(c[p].root);
    if (own && !isAbsoluteLibraryPath(own)) return `Racine de « ${LIBRARY_PROFILE_LABELS[p]} » : le chemin doit être complet.`;
  }
  const global = cleanLibraryDir(c.root);
  if (global) {
    return isAbsoluteLibraryPath(global) ? null : "Le chemin doit être complet, par exemple D:\\Médias.";
  }
  // Pas de racine globale : acceptable seulement si CHAQUE type rangé a la sienne (réglage avancé).
  const on = enabledProfiles(c);
  if (on.length > 0 && on.every((p) => isAbsoluteLibraryPath(c[p].root))) return null;
  return "Indiquez le dossier principal de votre bibliothèque.";
}

/** Pourquoi la sélection de types est inutilisable ; `null` si elle est bonne. */
export const typesProblem = (c: LibrarySortConfig): string | null =>
  enabledProfiles(c).length > 0 ? null : "Cochez au moins un type de contenu.";

/** Problème bloquant de l'étape `index` ; `null` si on peut la quitter vers l'avant. */
export function stepProblem(index: number, c: LibrarySortConfig): string | null {
  if (index === 0) return rootProblem(c);
  if (index === 1) return typesProblem(c);
  return null;
}

export const stepValid = (index: number, c: LibrarySortConfig): boolean => stepProblem(index, c) === null;

/** La configuration est-elle utilisable ? (décide « résumé » ou « assistant » à l'ouverture de la fenêtre). */
export const isLibraryConfigured = (c: LibrarySortConfig): boolean => rootProblem(c) === null && typesProblem(c) === null;

// ─── Navigation ──────────────────────────────────────────────────────────────

export const canGoPrev = (s: LibraryWizardState): boolean => s.step > 0;

export const canGoNext = (s: LibraryWizardState, c: LibrarySortConfig): boolean =>
  s.step < LIBRARY_LAST && stepValid(s.step, c);

export const isLastStep = (s: LibraryWizardState): boolean => s.step === LIBRARY_LAST;

function visit(s: LibraryWizardState, index: number): LibraryWizardState {
  return { ...s, step: index, visited: s.visited.map((v, i) => v || i === index) };
}

/** « Suivant » : valide l'étape courante et marque la suivante comme visitée. Refusé → même objet. */
export function goNext(s: LibraryWizardState, c: LibrarySortConfig): LibraryWizardState {
  return canGoNext(s, c) ? visit(s, s.step + 1) : s;
}

/** « Précédent » : toujours permis sauf en étape 1. */
export function goPrev(s: LibraryWizardState): LibraryWizardState {
  return canGoPrev(s) ? { ...s, step: s.step - 1 } : s;
}

/** Barre de progression : uniquement vers une étape déjà visitée, et jamais en passant à côté d'une étape invalide. */
export function goTo(s: LibraryWizardState, index: number, c: LibrarySortConfig): LibraryWizardState {
  if (!Number.isInteger(index) || index < 0 || index > LIBRARY_LAST || !s.visited[index] || index === s.step) return s;
  // Revenir en arrière est toujours permis ; avancer exige que les étapes sautées soient valides.
  for (let i = s.step; i < index; i++) if (!stepValid(i, c)) return s;
  return { ...s, step: index };
}

/** Étapes jamais atteintes. */
export const unvisitedSteps = (s: LibraryWizardState): number[] =>
  LIBRARY_STEPS.flatMap((_, i) => (s.visited[i] ? [] : [i]));

/** « Terminer » / « Enregistrer » : tout a été vu et les étapes bloquantes sont valides. */
export const canFinish = (s: LibraryWizardState, c: LibrarySortConfig): boolean =>
  unvisitedSteps(s).length === 0 && stepValid(0, c) && stepValid(1, c);

/** Pourquoi « Terminer » est grisé (infobulle) ; `null` si possible. */
export function finishBlockedReason(s: LibraryWizardState, c: LibrarySortConfig): string | null {
  const missing = unvisitedSteps(s);
  if (missing.length > 0) {
    return `Étape${missing.length > 1 ? "s" : ""} à voir : ${missing.map((i) => LIBRARY_STEPS[i].label).join(", ")}.`;
  }
  return stepProblem(0, c) ?? stepProblem(1, c);
}

/** Libellé du bouton final selon le mode. */
export const finishLabel = (s: LibraryWizardState): string => (s.mode === "setup" ? "Activer le tri" : "Enregistrer");

// ─── Brouillon ───────────────────────────────────────────────────────────────

/** Brouillon de départ : copie profonde (jamais partagé avec le store). */
export const draftFrom = (c: LibrarySortConfig): LibrarySortConfig => cloneLibrarySortConfig(c);

/** Config à enregistrer à la fin : assainie ; le mode « setup » ACTIVE le tri, « edit » conserve son état. */
export function commitDraft(draft: LibrarySortConfig, mode: LibraryWizardMode): LibrarySortConfig {
  const next = sanitizeLibrarySortConfig(draft);
  // Guillemets de « Copier en tant que chemin » et espaces superflus : retirés une fois, à l'enregistrement.
  next.root = cleanLibraryDir(next.root) ?? "";
  for (const p of LIBRARY_PROFILES) next[p] = { ...next[p], root: cleanLibraryDir(next[p].root) ?? "" };
  if (mode === "setup") next.enabled = true;
  return next;
}

/** Brouillon avec un type coché / décoché. */
export function withProfileEnabled(c: LibrarySortConfig, profile: LibraryProfile, enabled: boolean): LibrarySortConfig {
  const next = cloneLibrarySortConfig(c);
  next[profile] = { ...next[profile], enabled };
  return next;
}

/** Brouillon avec le schéma d'organisation `id` (les racines et politiques ne changent pas). */
export const withLayout = (c: LibrarySortConfig, id: LibraryLayoutId): LibrarySortConfig => withLibraryLayout(c, id);

// ─── Réglages PAR TYPE (chaque type a sa structure de dossiers et, au besoin, sa racine) ───────────────────

/** Schéma (parmi les 3 cartes) dont le modèle correspond à celui de `profile`, sinon « custom ». */
export function detectProfileLayout(c: LibrarySortConfig, profile: LibraryProfile): LibraryLayoutId | "custom" {
  return LIBRARY_LAYOUTS.find((l) => l.templates[profile] === c[profile].template)?.id ?? "custom";
}

/** `c` avec le schéma `id` appliqué à CE type seulement. */
export function withProfileLayout(c: LibrarySortConfig, profile: LibraryProfile, id: LibraryLayoutId): LibrarySortConfig {
  const layout = LIBRARY_LAYOUTS.find((l) => l.id === id);
  return layout ? withProfileTemplate(c, profile, layout.templates[profile]) : cloneLibrarySortConfig(c);
}

/** `c` avec le modèle de dossier de CE type remplacé (les autres types ne bougent pas). */
export function withProfileTemplate(c: LibrarySortConfig, profile: LibraryProfile, template: string): LibrarySortConfig {
  const next = cloneLibrarySortConfig(c);
  next[profile] = { ...next[profile], template };
  return next;
}

/** `c` avec la racine propre à CE type (vide = racine de la bibliothèque). */
export function withProfileRoot(c: LibrarySortConfig, profile: LibraryProfile, root: string): LibrarySortConfig {
  const next = cloneLibrarySortConfig(c);
  next[profile] = { ...next[profile], root };
  return next;
}

/** Types rangés, dans l'ordre d'affichage (onglets de l'étape « Dossiers »). */
export const profileTabs = (c: LibrarySortConfig): { id: LibraryProfile; label: string }[] =>
  enabledProfiles(c).map((p) => ({ id: p, label: LIBRARY_PROFILE_LABELS[p] }));

// ─── Questions conditionnelles ───────────────────────────────────────────────

/** « Si la saison est introuvable » n'a de sens que si un type rangé a des saisons (pas pour les seuls films). */
export const asksAboutSeason = (c: LibrarySortConfig): boolean => enabledProfiles(c).some(profileHasSeason);

// ─── Textes du langage courant ───────────────────────────────────────────────

export const TITLE_SOURCE_CHOICES: readonly { id: TitleSource; label: string; desc: string }[] = [
  { id: "file",       label: "Nom du fichier",
    desc: "Le titre est déduit du nom du fichier, nettoyé (points, qualité, team…). Rapide et sans internet." },
  { id: "tmdb_exact", label: "Titre officiel TMDB",
    desc: "Le titre et l'année de la base TMDB quand elle reconnaît le fichier avec certitude ; sinon le nom du fichier." },
  { id: "tmdb_close", label: "Titre officiel TMDB, même approché",
    desc: "Comme au-dessus, et aussi quand la correspondance est proche mais pas exacte. Plus de titres officiels, un peu plus de risque d'erreur." },
];

/** Sens d'une réponse « oui / non » dans le résumé. */
export const yesNo = (v: boolean): string => (v ? "Oui" : "Non");

export interface LibrarySummary {
  /** « D:\Médias » ou « Non définie ». */
  root: string;
  /** « Films, Séries » · « Tous les types » · « Aucun ». */
  types: string;
  /** Libellé du schéma commun à tous les types, ou « Personnalisée » (voir `perType` pour le détail). */
  layout: string;
  /** Une entrée par type rangé : son schéma (ou « Personnalisée ») et sa racine propre (vide = racine globale). */
  perType: { profile: LibraryProfile; label: string; layout: string; root: string }[];
  noSeason: string;
  ifExists: string;
  titleSource: string;
  review: string;
  mergeVariants: string;
  onlyIfVerified: string;
}

const labelOf = <T extends string>(opts: readonly { id: T; label: string }[], id: T): string =>
  opts.find((o) => o.id === id)?.label ?? id;

/** Les réponses de la config, une ligne chacune (résumé affiché une fois la bibliothèque configurée). */
export function summarizeLibrary(c: LibrarySortConfig): LibrarySummary {
  const on = enabledProfiles(c);
  const layoutId = detectLibraryLayout(c);
  const layout = layoutId === "custom" ? "Personnalisée" : (LIBRARY_LAYOUTS.find((l) => l.id === layoutId)?.label ?? layoutId);
  return {
    root: cleanLibraryDir(c.root) ?? "Non définie",
    types: on.length === 0 ? "Aucun" : on.length === LIBRARY_PROFILES.length ? "Tous les types" : on.map((p) => LIBRARY_PROFILE_LABELS[p]).join(", "),
    layout,
    perType: on.map((p) => {
      const id = detectProfileLayout(c, p);
      return {
        profile: p, label: LIBRARY_PROFILE_LABELS[p],
        layout: id === "custom" ? "Personnalisée" : (LIBRARY_LAYOUTS.find((l) => l.id === id)?.label ?? id),
        root: cleanLibraryDir(c[p].root) ?? "",
      };
    }),
    noSeason: labelOf<NoSeasonPolicy>(NO_SEASON_OPTIONS, c.no_season),
    ifExists: labelOf<LibraryExistsPolicy>(EXISTS_OPTIONS, c.if_exists),
    titleSource: TITLE_SOURCE_CHOICES.find((t) => t.id === c.title_source)?.label ?? c.title_source,
    review: labelOf<LibraryReviewMode>(REVIEW_OPTIONS, c.review),
    mergeVariants: yesNo(c.merge_variants),
    onlyIfVerified: yesNo(c.only_if_verified),
  };
}
