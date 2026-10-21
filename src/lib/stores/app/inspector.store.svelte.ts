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

  /** Onglet inconnu : ignoré. */
  setActiveTab(tab: InspectorTab) {
    if (isInspectorTab(tab)) this.activeTab = tab;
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

