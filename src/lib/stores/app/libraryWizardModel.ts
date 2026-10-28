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

import type {
  LibraryAttachmentField, LibraryAttachmentRule, LibraryCustomType, LibraryCustomTypeId, LibraryExistsPolicy, LibraryProfile,
  LibraryReviewMode, LibraryRule, LibrarySortConfig, LibrarySortJob, LibraryTypeRef, NoSeasonPolicy, TitleSource,
} from "../types";
import {
  EXISTS_OPTIONS, LIBRARY_ATTACHMENT_RULES_MAX, LIBRARY_ATTACHMENT_VALUE_MAX, LIBRARY_CUSTOM_TYPES_MAX, LIBRARY_PROFILES,
  LIBRARY_PROFILE_LABELS, NO_SEASON_OPTIONS, REVIEW_OPTIONS,
  cleanLibraryDir, cloneLibrarySortConfig, createLibraryCustomType, detectLibraryLayout, findLibraryCustomType, libraryExampleFor,
  libraryTypeEntries, normalizeLibraryTypeName, profileHasSeason, sanitizeLibrarySortConfig, validateLibraryTypeName, withLibraryLayout,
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

/** Types rangés, intégrés PUIS personnalisés (ordre d'affichage). */
export const enabledTypes = (c: LibrarySortConfig): LibraryTypeEntryLite[] =>
  libraryTypeEntries(c).filter((e) => e.rule.enabled).map((e) => ({ ref: e.ref, label: e.label, builtin: e.builtin, rule: e.rule }));

/** Vue minimale d'un type rangé (intégré ou personnalisé). */
export interface LibraryTypeEntryLite { ref: LibraryTypeRef; label: string; builtin: boolean; rule: LibraryRule }

/** Pourquoi l'emplacement est inutilisable ; `null` s'il est bon. */
export function rootProblem(c: LibrarySortConfig): string | null {
  // Une racine propre à un type, si elle est renseignée, doit être complète elle aussi.
  for (const t of enabledTypes(c)) {
    const own = cleanLibraryDir(t.rule.root);
    if (own && !isAbsoluteLibraryPath(own)) return `Racine de « ${t.label} » : le chemin doit être complet.`;
  }
  const global = cleanLibraryDir(c.root);
  if (global) {
    return isAbsoluteLibraryPath(global) ? null : "Le chemin doit être complet, par exemple D:\\Médias.";
  }
  // Pas de racine globale : acceptable seulement si CHAQUE type rangé a la sienne (réglage avancé).
  const on = enabledTypes(c);
  if (on.length > 0 && on.every((t) => isAbsoluteLibraryPath(t.rule.root))) return null;
  return "Indiquez le dossier principal de votre bibliothèque.";
}

/** Pourquoi la sélection de types est inutilisable ; `null` si elle est bonne. */
export const typesProblem = (c: LibrarySortConfig): string | null =>
  enabledTypes(c).length > 0 ? null : "Cochez au moins un type de contenu.";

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
  // Types personnalisés : noms normalisés (espaces de bord / doubles retirés), racines nettoyées. `sanitize*` a déjà écarté
  // les noms vides ou en doublon ; on ne les « répare » pas ici (le brouillon a été validé à la saisie).
  next.custom_types = next.custom_types.map((t) => ({ ...t, name: normalizeLibraryTypeName(t.name), root: cleanLibraryDir(t.root) ?? "" }));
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

// ─── Types PERSONNALISÉS du brouillon ────────────────────────────────────────
// Toutes ces fonctions sont pures : elles renvoient un NOUVEAU brouillon (jamais le même objet modifié) et laissent
// `sanitize*` / la détection (phases 1–3) inchangés. Rien n'est enregistré avant `commitDraft` → un seul `setLibrarySort`.

export type CustomTypeResult =
  | { ok: true; config: LibrarySortConfig; id: LibraryCustomTypeId }
  | { ok: false; error: "empty" | "duplicate" | "limit" | "unknown"; message: string };

/** Types personnalisés du brouillon ; `null` si `ref` est un type intégré ou un id inconnu. */
export const customTypeOf = (c: LibrarySortConfig, ref: LibraryTypeRef): LibraryCustomType | null => findLibraryCustomType(c, ref) ?? null;

/** Règle (activé / racine / modèle) d'un type, intégré ou personnalisé ; `null` si inconnu. */
export function ruleOfType(c: LibrarySortConfig, ref: LibraryTypeRef): LibraryRule | null {
  return libraryTypeEntries(c).find((e) => e.ref === ref)?.rule ?? null;
}

/** Étiquette d'un type (« Film », « Documentaire »…) ; la référence brute si inconnu. */
export const typeLabel = (c: LibrarySortConfig, ref: LibraryTypeRef): string =>
  libraryTypeEntries(c).find((e) => e.ref === ref)?.label ?? ref;

/** Ajoute un type personnalisé (nom validé : non vide, unique — casse ignorée, 5 types intégrés compris). Schéma de départ au choix. */
export function addCustomType(c: LibrarySortConfig, rawName: string, layout: LibraryLayoutId = "by_category"): CustomTypeResult {
  if (c.custom_types.length >= LIBRARY_CUSTOM_TYPES_MAX) {
    return { ok: false, error: "limit", message: `Vous ne pouvez pas créer plus de ${LIBRARY_CUSTOM_TYPES_MAX} types personnalisés.` };
  }
  const v = validateLibraryTypeName(rawName, c.custom_types);
  if (!v.ok) return v;
  const next = cloneLibrarySortConfig(c);
  const created = createLibraryCustomType(v.name, layout, new Set(next.custom_types.map((t) => t.id)));
  next.custom_types.push(created);
  return { ok: true, config: next, id: created.id };
}

/** Renomme un type personnalisé (l'id ne change pas : les affectations manuelles restent valides). */
export function renameCustomType(c: LibrarySortConfig, id: LibraryCustomTypeId, rawName: string): CustomTypeResult {
  if (!customTypeOf(c, id)) return { ok: false, error: "unknown", message: "Ce type n'existe plus." };
  const v = validateLibraryTypeName(rawName, c.custom_types, id);
  if (!v.ok) return v;
  const next = cloneLibrarySortConfig(c);
  next.custom_types = next.custom_types.map((t) => (t.id === id ? { ...t, name: v.name } : t));
  return { ok: true, config: next, id };
}

/**
 * Supprime un type personnalisé du brouillon. Ses fichiers retombent sur les règles des autres types puis sur la
 * détection normale (une référence à un type absent est ignorée par `resolveLibraryType`, sans erreur).
 */
export function removeCustomType(c: LibrarySortConfig, id: LibraryCustomTypeId): LibrarySortConfig {
  const next = cloneLibrarySortConfig(c);
  next.custom_types = next.custom_types.filter((t) => t.id !== id);
  return next;
}

/** Ce que la suppression de `id` change, pour la demande de confirmation. `null` si le type n'existe pas. */
export function removalSummary(c: LibrarySortConfig, id: LibraryCustomTypeId): { name: string; ruleCount: number; message: string } | null {
  const t = customTypeOf(c, id);
  if (!t) return null;
  const rules = t.rules.length;
  return {
    name: t.name,
    ruleCount: rules,
    message: `Supprimer « ${t.name} » ? ${rules > 0 ? `Ses ${rules} règle${rules > 1 ? "s" : ""} de rattachement seront perdues. ` : ""}`
      + "Les fichiers qui lui étaient attribués reviennent à la détection normale ; rien n'est déplacé ni supprimé sur le disque. "
      + "La suppression ne sera appliquée qu'en terminant l'assistant.",
  };
}

const mapCustom = (c: LibrarySortConfig, id: LibraryCustomTypeId, f: (t: LibraryCustomType) => LibraryCustomType): LibrarySortConfig => {
  const next = cloneLibrarySortConfig(c);
  next.custom_types = next.custom_types.map((t) => (t.id === id ? f(t) : t));
  return next;
};

/** Active / désactive un type personnalisé (désactivé : invisible au rattachement, ses fichiers retombent sur la détection). */
export const withCustomTypeEnabled = (c: LibrarySortConfig, id: LibraryCustomTypeId, enabled: boolean): LibrarySortConfig =>
  mapCustom(c, id, (t) => ({ ...t, enabled }));

/** Déplace un type personnalisé d'un cran (`-1` = vers le haut). Le premier type dont une règle correspond gagne. */
export function moveCustomType(c: LibrarySortConfig, id: LibraryCustomTypeId, delta: -1 | 1): LibrarySortConfig {
  const from = c.custom_types.findIndex((t) => t.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= c.custom_types.length) return c;
  const next = cloneLibrarySortConfig(c);
  const [t] = next.custom_types.splice(from, 1);
  next.custom_types.splice(to, 0, t);
  return next;
}

// Réglages « activé / racine / modèle » valables pour N'IMPORTE QUEL type (intégré ou personnalisé).

/** Brouillon avec un type (intégré ou personnalisé) coché / décoché. */
export function withTypeEnabled(c: LibrarySortConfig, ref: LibraryTypeRef, enabled: boolean): LibrarySortConfig {
  return customTypeOf(c, ref) ? withCustomTypeEnabled(c, ref as LibraryCustomTypeId, enabled) : withProfileEnabled(c, ref as LibraryProfile, enabled);
}

/** Brouillon avec le modèle de dossier de CE type remplacé. */
export function withTypeTemplate(c: LibrarySortConfig, ref: LibraryTypeRef, template: string): LibrarySortConfig {
  return customTypeOf(c, ref) ? mapCustom(c, ref as LibraryCustomTypeId, (t) => ({ ...t, template })) : withProfileTemplate(c, ref as LibraryProfile, template);
}

/** Brouillon avec la racine propre à CE type (vide = racine de la bibliothèque). */
export function withTypeRoot(c: LibrarySortConfig, ref: LibraryTypeRef, root: string): LibrarySortConfig {
  return customTypeOf(c, ref) ? mapCustom(c, ref as LibraryCustomTypeId, (t) => ({ ...t, root })) : withProfileRoot(c, ref as LibraryProfile, root);
}

/** Schéma (parmi les 3 cartes) dont le modèle correspond à celui du type, sinon « custom ». Pour un type personnalisé : `customTemplate`. */
export function detectTypeLayout(c: LibrarySortConfig, ref: LibraryTypeRef): LibraryLayoutId | "custom" {
  const custom = customTypeOf(c, ref);
  if (!custom) return detectProfileLayout(c, ref as LibraryProfile);
  return LIBRARY_LAYOUTS.find((l) => l.customTemplate === custom.template)?.id ?? "custom";
}

/** `c` avec le schéma `id` appliqué à CE type seulement. */
export function withTypeLayout(c: LibrarySortConfig, ref: LibraryTypeRef, id: LibraryLayoutId): LibrarySortConfig {
  const custom = customTypeOf(c, ref);
  if (!custom) return withProfileLayout(c, ref as LibraryProfile, id);
  const layout = LIBRARY_LAYOUTS.find((l) => l.id === id);
  return layout ? withTypeTemplate(c, ref, layout.customTemplate) : cloneLibrarySortConfig(c);
}

/** Modèle d'un type personnalisé sans saison : le dossier de saison s'y ajoute-t-il ? (pour l'éditeur « par blocs »). */
export const typeHasSeason = (c: LibrarySortConfig, ref: LibraryTypeRef): boolean =>
  customTypeOf(c, ref) ? true : profileHasSeason(ref as LibraryProfile);

/** Types personnalisés DÉSACTIVÉS : absents des onglets et du résumé « rangés », mais toujours modifiables (réactivation, suppression). */
export const inactiveCustomTypes = (c: LibrarySortConfig): { ref: LibraryCustomTypeId; label: string }[] =>
  c.custom_types.filter((t) => !t.enabled).map((t) => ({ ref: t.id, label: t.name }));

/** Types rangés (intégrés puis personnalisés), un onglet chacun (étape « Dossiers »). */
export const typeTabs = (c: LibrarySortConfig): { id: LibraryTypeRef; label: string }[] =>
  enabledTypes(c).map((t) => ({ id: t.ref, label: t.label }));

/**
 * Onglet à afficher : `wanted` s'il est rangé, sinon le premier onglet disponible. Sert à ouvrir « le bon type » depuis
 * le résumé, et à retomber proprement quand le type affiché vient d'être supprimé ou décoché.
 */
export function resolveTypeTab(c: LibrarySortConfig, wanted: LibraryTypeRef | null | undefined): LibraryTypeRef | null {
  const tabs = typeTabs(c);
  if (wanted && tabs.some((t) => t.id === wanted)) return wanted;
  return tabs[0]?.id ?? null;
}

/** Type affiché après la suppression de `removed` : son voisin (celui d'avant, sinon d'après) parmi les onglets. */
export function tabAfterRemoval(before: LibrarySortConfig, after: LibrarySortConfig, removed: LibraryTypeRef): LibraryTypeRef | null {
  const tabs = typeTabs(before).map((t) => t.id);
  const i = tabs.indexOf(removed);
  const neighbours = [...tabs.slice(0, Math.max(i, 0)).reverse(), ...tabs.slice(i + 1)];
  return neighbours.find((r) => typeTabs(after).some((t) => t.id === r)) ?? resolveTypeTab(after, null);
}

// ─── Règles de rattachement (par type personnalisé) ──────────────────────────
// Deux gabarits proposés à l'utilisateur ; le premier type (et la première règle d'un type) qui correspond gagne.

export type AttachmentRuleKind = "name" | "folder";

export const ATTACHMENT_RULE_KINDS: readonly { id: AttachmentRuleKind; label: string; field: LibraryAttachmentField; placeholder: string; desc: string }[] = [
  { id: "name",   label: "Mot-clé dans le nom", field: "filename", placeholder: "ex. documentaire",
    desc: "Le nom du fichier contient ce texte (casse ignorée)." },
  { id: "folder", label: "Motif du dossier source", field: "path", placeholder: "ex. \\Documentaires\\",
    desc: "Le chemin complet du fichier contient ce texte (dossiers compris ; « \\ » et « / » sont équivalents)." },
];

/** Gabarit d'une règle existante (`null` : règle plus fine — autre champ ou opérateur — conservée telle quelle). */
export function attachmentKindOf(r: LibraryAttachmentRule): AttachmentRuleKind | null {
  if (r.base !== undefined || r.op !== "contains") return null;
  return ATTACHMENT_RULE_KINDS.find((k) => k.field === r.field)?.id ?? null;
}

/** Pourquoi une valeur de règle est refusée ; `null` si elle est bonne. */
export function attachmentValueProblem(raw: string): string | null {
  if (!raw.trim()) return "La valeur ne peut pas être vide.";
  if (Array.from(raw).length > LIBRARY_ATTACHMENT_VALUE_MAX) return `${LIBRARY_ATTACHMENT_VALUE_MAX} caractères au plus.`;
  return null;
}

/** Règles du type personnalisé `id` (liste vide si inconnu). */
export const rulesOfType = (c: LibrarySortConfig, id: LibraryCustomTypeId): readonly LibraryAttachmentRule[] => customTypeOf(c, id)?.rules ?? [];

/**
 * Ajoute une règle. Une valeur vide est TOUJOURS acceptée ici (la ligne vient d'être ajoutée et attend sa saisie) ; elle
 * est écartée par `sanitize*` à l'enregistrement, et `attachmentValueProblem` la signale d'ici là.
 */
export function addAttachmentRule(c: LibrarySortConfig, id: LibraryCustomTypeId, kind: AttachmentRuleKind = "name", value = ""): LibrarySortConfig {
  const t = customTypeOf(c, id);
  if (!t || t.rules.length >= LIBRARY_ATTACHMENT_RULES_MAX) return c;
  const field = ATTACHMENT_RULE_KINDS.find((k) => k.id === kind)?.field ?? "filename";
  return mapCustom(c, id, (x) => ({ ...x, rules: [...x.rules, { field, op: "contains", value }] }));
}

/** Modifie la règle `index` (valeur et / ou gabarit). */
export function updateAttachmentRule(
  c: LibrarySortConfig, id: LibraryCustomTypeId, index: number, patch: { value?: string; kind?: AttachmentRuleKind },
): LibrarySortConfig {
  const t = customTypeOf(c, id);
  if (!t || index < 0 || index >= t.rules.length) return c;
  const kind = patch.kind ? ATTACHMENT_RULE_KINDS.find((k) => k.id === patch.kind) : undefined;
  return mapCustom(c, id, (x) => ({
    ...x,
    rules: x.rules.map((r, i) => (i !== index ? r : {
      ...r,
      ...(kind ? { field: kind.field, op: "contains" as const } : {}),
      ...(patch.value !== undefined ? { value: patch.value } : {}),
    })),
  }));
}

export function removeAttachmentRule(c: LibrarySortConfig, id: LibraryCustomTypeId, index: number): LibrarySortConfig {
  const t = customTypeOf(c, id);
  if (!t || index < 0 || index >= t.rules.length) return c;
  return mapCustom(c, id, (x) => ({ ...x, rules: x.rules.filter((_, i) => i !== index) }));
}

/** Déplace la règle `index` d'un cran (`-1` = vers le haut) : la première règle qui correspond gagne. */
export function moveAttachmentRule(c: LibrarySortConfig, id: LibraryCustomTypeId, index: number, delta: -1 | 1): LibrarySortConfig {
  const t = customTypeOf(c, id);
  const to = index + delta;
  if (!t || index < 0 || index >= t.rules.length || to < 0 || to >= t.rules.length) return c;
  return mapCustom(c, id, (x) => {
    const rules = x.rules.slice();
    [rules[index], rules[to]] = [rules[to], rules[index]];
    return { ...x, rules };
  });
}

// ─── Aperçu réel d'un type (intégré ou personnalisé) ─────────────────────────

/**
 * Job d'exemple pour `preview_library_path` (jamais envoyé à l'encodeur). Un type personnalisé reçoit son id comme
 * `profile` (Rust le résout dans `config.custom_types`) et l'exemple générique `LIBRARY_CUSTOM_EXAMPLE`.
 */
export function exampleJobForType(ref: LibraryTypeRef, config: LibrarySortConfig): { job: LibrarySortJob; fileName: string } {
  const ex = libraryExampleFor(ref);
  return {
    fileName: ex.file,
    job: {
      config: cloneLibrarySortConfig(config),
      profile: ref,
      title: ex.title,
      year: ex.year,
      season_episode: ex.season_episode,
      file_mode: "auto",
      custom_dir: "",
    },
  };
}

// ─── Questions conditionnelles ───────────────────────────────────────────────

/** « Si la saison est introuvable » n'a de sens que si un type rangé a des saisons (pas pour les seuls films). */
export const asksAboutSeason = (c: LibrarySortConfig): boolean =>
  enabledProfiles(c).some(profileHasSeason) || c.custom_types.some((t) => t.enabled && /\{season(_n)?\}/.test(t.template));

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
  perType: { profile: LibraryTypeRef; label: string; layout: string; root: string; custom?: true; /** Types personnalisés : nombre de règles de rattachement. */ rules?: number }[];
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
  const on = enabledTypes(c);
  const layoutId = detectLibraryLayout(c);
  const layout = layoutId === "custom" ? "Personnalisée" : (LIBRARY_LAYOUTS.find((l) => l.id === layoutId)?.label ?? layoutId);
  return {
    root: cleanLibraryDir(c.root) ?? "Non définie",
    types: on.length === 0 ? "Aucun"
      : on.length === LIBRARY_PROFILES.length + c.custom_types.length ? "Tous les types"
      : on.map((t) => t.label).join(", "),
    layout,
    perType: on.map((t) => {
      const id = detectTypeLayout(c, t.ref);
      return {
        profile: t.ref, label: t.label,
        layout: id === "custom" ? "Personnalisée" : (LIBRARY_LAYOUTS.find((l) => l.id === id)?.label ?? id),
        root: cleanLibraryDir(t.rule.root) ?? "",
        ...(t.builtin ? {} : { custom: true as const, rules: customTypeOf(c, t.ref)?.rules.length ?? 0 }),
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
