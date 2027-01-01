// startRecapUi.svelte.ts — état d'ouverture du récapitulatif de début de lot (store séparé, comme libraryReviewUi :
// le store d'encodage l'ouvre, la modale le rend, sans se connaître). `ask` attend la décision de l'utilisateur.

import type { BatchEstimateView } from "./diskSpace";
import { COLLISION_ITEM_IDS, DISK_ITEM_IDS, OUTPUT_ITEM_IDS, worstLevel, type PreflightItem, type PreflightItemId, type PreflightReport } from "./preflight";
import type { OutputExistsPolicy } from "../types";
import type { ReviewRow } from "./libraryReview";
import type { BatchOption, PresetInfo, StartDecision, StartRecapRow, TrackSummary } from "./startRecap";

/** Ce que les paramètres d'encodage actuels donnent pour un fichier de la revue. */
export interface LiveEncode {
  /** Empreinte des paramètres (`encodeKey`) : change = contrôles et estimation à refaire. */
  key: string;
  detail: string;
  outputName: string;
  outputDir: string;
  /** Dossier de bibliothèque imposé à ce fichier ; `null` = règles de la bibliothèque. */
  libraryDir: string | null;
  preset: PresetInfo | null;
}

/** Contrôles et estimation refaits ; `items` / `estimate` à `null` = indisponibles. */
export interface RecheckResult {
  items: PreflightItem[] | null;
  collisionsFor?: (policy: OutputExistsPolicy) => PreflightItem[];
  estimate: BatchEstimateView | null;
  /** Rangement en bibliothèque prévu pour chaque fichier (clé = chemin source ; absent = pas rangé). */
  library?: ReadonlyMap<string, ReviewRow>;
}

export interface OutputCheck {
  report: PreflightReport;
  collisionsFor: (policy: OutputExistsPolicy) => PreflightItem[];
}

export interface StartRecapInput {
  rows: StartRecapRow[];
  options: BatchOption[];
  /** `null` = contrôles indisponibles (on n'affirme rien). */
  preflight: PreflightReport | null;
  /**
   * Constats de collision recalculés pour une politique « Si la sortie existe » (sans nouvelle vérification du disque).
   * Absent = collisions non vérifiées : la revue garde les constats d'ouverture.
   */
  collisionsFor?: (policy: OutputExistsPolicy) => PreflightItem[];
  /** `null` = estimation indisponible. */
  estimate: BatchEstimateView | null;
  /** Nom du dossier de déplacement des sources (« _originals » par défaut), pour l'infobulle du choix « Déplacer ». */
  moveDir: string;
  /**
   * Pistes de chaque fichier d'après l'état actuel (clé = chemin source), lues de façon réactive : la colonne « Pistes »
   * suit les modifications faites dans l'inspecteur pendant la revue. Absent = pistes de `rows` (photo d'ouverture).
   */
  liveTracks?: () => ReadonlyMap<string, TrackSummary>;
  /** Idem pour les paramètres d'encodage : détail de la ligne, nom de sortie, préréglage. */
  liveEncode?: () => ReadonlyMap<string, LiveEncode>;
  /** Refait contrôles et estimation après un changement de paramètres pendant la revue. */
  recheck?: (policy: OutputExistsPolicy, choices?: DiskChoices) => Promise<RecheckResult>;
  /**
   * Constats d'espace disque (« disque », « sources illisibles ») recalculés pour les choix en cours de la revue :
   * une case de tri décochée, un fichier retiré ou un autre dossier de sortie changent le volume écrit. `null` =
   * contrôle impossible (la revue garde les constats affichés). Absent = constats d'ouverture, figés.
   */
  diskFor?: (choices: DiskChoices) => Promise<PreflightItem[] | null>;
  /** Noms et dossiers de sortie revérifiés pour les choix en cours (autre dossier, fichier retiré). `null` = impossible. */
  outputsFor?: (choices: DiskChoices, policy: OutputExistsPolicy) => Promise<OutputCheck | null>;
}

/** Choix de la revue qui changent l'espace disque nécessaire (et sur quel volume). */
export type DiskChoices = Pick<StartDecision, "libraryKept" | "excluded" | "outputDir" | "ownOutput">;

export interface StartRecapState extends StartRecapInput {
  /** Rangement recalculé par le dernier contrôle ; absent = celui de `rows` (ouverture). */
  library?: ReadonlyMap<string, ReviewRow>;
  /** Appelé une fois, à la fermeture : la décision, ou `null` si l'utilisateur annule le lot. */
  settle: (d: StartDecision | null) => void;
}

let current = $state<StartRecapState | null>(null);

/** Bouton « Lancer » de la barre du bas pendant la revue : la revue le fournit (libellé, état, action). */
export interface StartLauncher {
  label: string;
  disabled: boolean;
  run: () => void;
  /** Chiffres du lot à venir, montrés dans la barre du bas : place gagnée prévue (Mo) et heure de fin ; `null` = inconnu. */
  gainMb: number | null;
  endAt: number | null;
}
let launcher = $state<StartLauncher | null>(null);

export const startRecapUi = {
  get current() { return current; },
  get launcher() { return launcher; },
  /** La revue publie son bouton « Lancer » (`null` à sa fermeture). */
  setLauncher(l: StartLauncher | null) { launcher = l; },

  /** Ouvre le récap et attend. Résout avec la décision, ou `null` (lot annulé / fenêtre fermée). */
  ask(input: StartRecapInput): Promise<StartDecision | null> {
    current?.settle(null);
    return new Promise((resolve) => {
      current = { ...input, settle: (d) => { current = null; resolve(d); } };
    });
  },

  /**
   * Pose (ou remplace) un point d'attention pendant que la revue est ouverte, sans la réinitialiser : l'objet `current`
   * reste le même (la revue ne se ré-amorce que sur un nouvel objet). `null` retire le point. Sans revue ouverte : rien.
   */
  setPreflightItem(id: PreflightItemId, item: PreflightItem | null) {
    if (!current) return;
    const items = (current.preflight?.items ?? []).filter((i) => i.id !== id);
    if (item) items.push(item);
    current.preflight = { level: items.length ? worstLevel(items.map((i) => i.severity)) : "ok", items };
  },

  /**
   * Remplace les constats de collision par ceux de la nouvelle politique, à la place des anciens dans la liste, pour que
   * l'avis suive le choix (« sera numérotée » ne doit pas rester affiché quand on passe à « Écraser »).
   */
  setOutputExistsPolicy(policy: OutputExistsPolicy) {
    if (!current?.collisionsFor) return;
    const fresh = current.collisionsFor(policy);
    const old = current.preflight?.items ?? [];
    const at = old.findIndex((i) => COLLISION_ITEM_IDS.includes(i.id));
    const kept = old.filter((i) => !COLLISION_ITEM_IDS.includes(i.id));
    // Sans ancien constat de collision, on les place après le disque (même ordre que `buildPreflight`).
    const pos = at >= 0 ? at : kept.filter((i) => i.id === "disk" || i.id === "unreadable").length;
    const items = [...kept.slice(0, pos), ...fresh, ...kept.slice(pos)];
    current.preflight = { level: items.length ? worstLevel(items.map((i) => i.severity)) : "ok", items };
  },

  /**
   * Remplace les constats d'espace disque par ceux recalculés pour les choix en cours, à la place des anciens (en tête
   * de liste, comme `buildPreflight`, s'il n'y en avait pas). Liste vide = tout va bien : les constats disparaissent.
   */
  setDiskItems(fresh: readonly PreflightItem[]) {
    if (!current) return;
    const old = current.preflight?.items ?? [];
    const at = old.findIndex((i) => DISK_ITEM_IDS.includes(i.id));
    const kept = old.filter((i) => !DISK_ITEM_IDS.includes(i.id));
    const pos = at >= 0 ? at : 0;
    const items = [...kept.slice(0, pos), ...fresh, ...kept.slice(pos)];
    current.preflight = { level: items.length ? worstLevel(items.map((i) => i.severity)) : "ok", items };
  },

  /** Remplace les constats de noms et de dossiers de sortie par ceux du dossier choisi dans la revue. */
  setOutputItems(r: OutputCheck) {
    if (!current) return;
    current.collisionsFor = r.collisionsFor;
    const isOutput = (i: PreflightItem) => OUTPUT_ITEM_IDS.includes(i.id);
    const old = current.preflight?.items ?? [];
    const at = old.findIndex(isOutput);
    const kept = old.filter((i) => !isOutput(i));
    const pos = at >= 0 ? at : kept.filter((i) => DISK_ITEM_IDS.includes(i.id)).length;
    const items = [...kept.slice(0, pos), ...r.report.items.filter(isOutput), ...kept.slice(pos)];
    current.preflight = { level: items.length ? worstLevel(items.map((i) => i.severity)) : "ok", items };
  },

  /**
   * Pose le résultat d'un nouveau contrôle. Restent en place : l'espace disque (il dépend des choix de la revue, voir
   * `setDiskItems`) et le test de la carte graphique (`setPreflightItem`), qui ont leur propre mise à jour.
   */
  setRecheck(r: RecheckResult) {
    if (!current) return;
    current.estimate = r.estimate;
    if (r.library) current.library = r.library;
    if (!r.items) return;
    current.collisionsFor = r.collisionsFor;
    const own = (i: PreflightItem) => DISK_ITEM_IDS.includes(i.id) || i.id === "nvenc";
    const old = current.preflight?.items ?? [];
    const items = [
      ...old.filter((i) => DISK_ITEM_IDS.includes(i.id)), ...r.items.filter((i) => !own(i)), ...old.filter((i) => i.id === "nvenc"),
    ];
    current.preflight = { level: items.length ? worstLevel(items.map((i) => i.severity)) : "ok", items };
  },

  /** Ferme sans décision (équivaut à annuler le lot). */
  close() { current?.settle(null); },
};
