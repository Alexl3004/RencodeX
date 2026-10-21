// inspector.store.svelte.ts
// État de l'inspecteur (panneau de droite) : cibles, onglet actif, largeur, fichier focalisé.
// Lecture : InspectorPanel et ses onglets · Écriture : FileTable (focus), séparateur (largeur),
// liste d'onglets (onglet actif).
//
// - `focusedPath` : le « curseur » clavier, auparavant local à FileTable.svelte. Il est remonté
//   ici pour que l'inspecteur suive le fichier focalisé. (Le câblage de FileTable = lot A1.)
// - `targets` : union selectedForEncoding ∪ selectedForState si une sélection existe, sinon
//   le fichier focalisé. JAMAIS selectedForExtraction. Logique dans inspectorModel (pure, testée).
// - `activeTab` : par session (mémoire du lancement), non persisté.
// - `width` : globale, persistée via inspectorPrefs (localStorage).

import { filesStore } from "../files/files.store.svelte";
import {
  DEFAULT_INSPECTOR_TAB, computeInspectorTargets, inspectorMode, isInspectorTab,
  type InspectorMode, type InspectorTab,
} from "../../inspector/inspectorModel";
import {
  clampInspectorWidth, loadInspectorPrefs, resolveInspectorWidth,
  saveInspectorPrefs, type InspectorPrefs,
} from "../../inspector/inspectorPrefs";

/** Largeur de fenêtre supposée tant que la page n'a rien déclaré (défaut Tauri : 1366). */
const ASSUMED_VIEWPORT = 1366;

export class InspectorStore {
  /** Fichier focalisé dans la table (clavier / dernier clic). */
  focusedPath = $state<string | null>(null);
  /** Onglet actif — mémoire du lancement uniquement. */
  activeTab = $state<InspectorTab>(DEFAULT_INSPECTOR_TAB);
  /**
   * Piste (index de flux) sur laquelle l'onglet Pistes doit se concentrer, posée par un clic sur un
   * avertissement (onglet Infos). `null` = aucun filtre. B1 ne fait que POSER ce filtre : l'onglet
   * Pistes (TrackPanel, tel quel) ne le lit pas encore — branchement prévu en B2.
   */
  trackFilter = $state<number | null>(null);
  /** Largeur de la fenêtre (px), déclarée par la page ; sert aux seuils 320 / 380. */
  viewportWidth = $state<number>(ASSUMED_VIEWPORT);

  #prefs = $state<InspectorPrefs>(loadInspectorPrefs());

  /** Cibles : chemins dans l'ordre de la file, sans doublon, sans fichier supprimé. */
  targets = $derived(
    computeInspectorTargets({
      selectedForEncoding: filesStore.selectedForEncoding,
      selectedForState: filesStore.selectedForState,
      focusedPath: this.focusedPath,
      order: filesStore.files.map((f) => f.path),
    }),
  );

  /** vide / mono (1 cible) / multi (≥ 2). */
  mode: InspectorMode = $derived(inspectorMode(this.targets));

  /** Largeur effective (px) : réglage utilisateur borné, sinon défaut selon la fenêtre. */
  width = $derived(resolveInspectorWidth(this.#prefs, this.viewportWidth));

  setFocusedPath(path: string | null) {
    this.focusedPath = path;
  }

  /**
   * Réduit les cibles à UN fichier (« Éditer ce fichier » de la vue multi de l'onglet Pistes).
   * `targets` est DÉRIVÉ (sélection ∪ fichier focalisé) : seule voie pour la réduire = vider la
   * sélection de la table puis focaliser le fichier. Effet de bord assumé : les cases cochées de
   * la table sont décochées. La sélection d'extraction n'est pas touchée. Chemin inconnu : ignoré.
   */
  focusSingle(path: string) {
    if (!filesStore.files.some((f) => f.path === path)) return;
    filesStore.clearEncodeSelection();
    this.focusedPath = path;
  }

  /** Onglet inconnu : ignoré. */
  setActiveTab(tab: InspectorTab) {
    if (isInspectorTab(tab)) this.activeTab = tab;
  }

  /** Bascule sur l'onglet Pistes, filtré sur une piste (index de flux) ; sans argument, sans filtre. */
  showTracks(trackIndex: number | null = null) {
    this.trackFilter = trackIndex;
    this.activeTab = "pistes";
  }

  /** Efface le filtre de piste (fermeture du filtre, changement de cibles…). */
  clearTrackFilter() {
    this.trackFilter = null;
  }

  setViewportWidth(px: number) {
    if (Number.isFinite(px) && px > 0) this.viewportWidth = px;
  }

  /** Largeur choisie au séparateur : bornée pour la fenêtre courante, persistée. */
  setWidth(px: number) {
    this.#prefs = { width: clampInspectorWidth(px, this.viewportWidth) };
    saveInspectorPrefs(this.#prefs);
  }

  /** Revient au défaut (380 / 320 selon la fenêtre). */
  resetWidth() {
    this.#prefs = { width: null };
    saveInspectorPrefs(this.#prefs);
  }
}

export const inspector = new InspectorStore();

