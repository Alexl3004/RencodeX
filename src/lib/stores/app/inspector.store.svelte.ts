// inspector.store.svelte.ts
// État de l'inspecteur (panneau de droite) : cibles, onglet actif, largeur, fichier focalisé.
// Lecture : InspectorPanel et ses onglets · Écriture : FileTable (focus), séparateur (largeur),
// liste d'onglets (onglet actif).
//
// - `focusedPath` : le « curseur » clavier, auparavant local à FileTable.svelte. Il est remonté
//   ici pour que l'inspecteur suive le fichier focalisé. (Le câblage de FileTable = lot A1.)
// - `targets` : union selectedForEncoding ∪ selectedForState si une sélection existe, sinon
//   le fichier focalisé. JAMAIS selectedForExtraction. Logique dans inspectorModel (pure, testée).
// - `activeTab` : non persisté ; démarre sur « pistes » (DEFAULT_INSPECTOR_TAB) à chaque lancement.
// - `width` : globale, persistée via inspectorPrefs (localStorage).
// - `autoOpenInfos` : réglage (Paramètres › Notifications) — bascule sur « Infos » à la fin du fichier
//   inspecté. Décision pure dans inspector/autoOpenInfos ; ici on ne fait que l'appliquer.

import { tick } from "svelte";
import { panelDomId } from "../../ui/tabsModel";
import { filesStore } from "../files/files.store.svelte";
import {
  DEFAULT_INSPECTOR_TAB, computeInspectorTargets, inspectorMode, isInspectorTab,
  type InspectorMode, type InspectorTab,
} from "../../inspector/inspectorModel";
import {
  clampInspectorWidth, loadInspectorPrefs, resolveInspectorWidth,
  saveInspectorPrefs, type InspectorPrefs,
} from "../../inspector/inspectorPrefs";
import { inspectorPanel } from "./inspectorPanel.svelte";
import { decideAutoOpenInfos, probeDocument, type AutoOpenDecision, type BusyReason } from "../../inspector/autoOpenInfos";

/** Id DOM du préfixe des onglets de l'inspecteur (doit rester celui d'InspectorPanel). */
const INSPECTOR_ID_PREFIX = "inspector";
/** Éléments focalisables au clavier (hors tabindex négatif, hors désactivés). */
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Largeur de fenêtre supposée tant que la page n'a rien déclaré (défaut Tauri : 1366). */
const ASSUMED_VIEWPORT = 1366;

export class InspectorStore {
  /** Fichier focalisé dans la table (clavier / dernier clic). */
  focusedPath = $state<string | null>(null);
  /** Onglet actif — mémoire du lancement uniquement. */
  activeTab = $state<InspectorTab>(DEFAULT_INSPECTOR_TAB);
  /**
   * Piste (index de flux) sur laquelle l'onglet Pistes doit se concentrer, posée par un clic sur un
   * avertissement (Avancé › Fichier source). `null` = aucun filtre. B1 ne fait que POSER ce filtre : l'onglet
   * Pistes (TrackPanel, tel quel) ne le lit pas encore — branchement prévu en B2.
   */
  trackFilter = $state<number | null>(null);
  /** Largeur de la fenêtre (px), déclarée par la page ; sert au plafond de largeur (50 %). */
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

  /** Bascule automatique sur « Infos » à la fin du fichier inspecté (réglage persistant, activé par défaut). */
  autoOpenInfos = $derived(this.#prefs.autoOpenInfos);

  /** Largeur effective (px) : réglage utilisateur borné, sinon défaut selon la fenêtre. */
  width = $derived(resolveInspectorWidth(this.#prefs, this.viewportWidth));

  setFocusedPath(path: string | null) {
    this.focusedPath = path;
    this.#followed = null;
  }

  /** Fichier montré parce qu'il était en cours d'encodage ; `null` dès que l'utilisateur en choisit un autre. */
  #followed: string | null = null;

  /**
   * L'encodage passe au fichier `path`. Premier fichier du lot : l'inspecteur le montre. Ensuite, il suit le lot tant que
   * l'utilisateur n'a pas choisi un fichier lui-même. Lot lancé par sélection : le suivi reste dans la sélection, et se voit
   * quand elle est vidée en fin de lot. Jamais hors d'une autre sélection, ni pendant une saisie.
   */
  followEncoding(path: string, first: boolean, busy: BusyReason | null = probeDocument()) {
    const picked = filesStore.selectedForEncoding;
    if (busy || (picked.size > 0 ? !picked.has(path) : this.targets.length > 1)) return;
    if (!first && this.#followed === null) return;
    this.focusedPath = path;
    this.#followed = path;
  }

  /** Demandes de retour au Résumé (fin d'un fichier) : l'inspecteur referme le détail à chaque incrément. */
  summaryNonce = $state(0);

  /**
   * Réduit les cibles à UN fichier (« Éditer ce fichier » de la vue multi de l'onglet Pistes).
   * `targets` est DÉRIVÉ (sélection ∪ fichier focalisé) : seule voie pour la réduire = vider la
   * sélection de la table puis focaliser le fichier. Effet de bord assumé : les cases cochées de
   * la table sont décochées. La sélection d'extraction n'est pas touchée. Chemin inconnu : ignoré.
   */
  focusSingle(path: string) {
    if (!filesStore.files.some((f) => f.path === path)) return;
    filesStore.clearEncodeSelection();
    this.setFocusedPath(path);
  }

  /** Cible UN fichier et ouvre Avancé › Fichier source (clic sur le titre du fichier en cours, barre de progression). Chemin inconnu : ignoré. */
  showFileInfos(path: string) {
    if (!filesStore.files.some((f) => f.path === path)) return;
    inspectorPanel.reveal();
    this.focusSingle(path);
    this.setActiveTab("infos");
  }

  /** Cible UN fichier et ouvre son onglet Vérification (badge de la table, menu contextuel, résumé de lot). Chemin inconnu : ignoré. */
  showVerification(path: string) {
    if (!filesStore.files.some((f) => f.path === path)) return;
    inspectorPanel.reveal();
    this.focusSingle(path);
    this.setActiveTab("verification");
  }

  /**
   * Demandes d'ouverture d'un onglet (état d'interface, direction Studio) : incrémenté à CHAQUE `setActiveTab`, même
   * vers l'onglet déjà actif. L'inspecteur « Résumé + détail » s'en sert pour ouvrir le panneau de détail demandé
   * (lien, raccourci, palette, fin d'encodage…) ; `activeTab` seul ne change pas quand l'onglet est déjà le bon.
   */
  navNonce = $state(0);

  /** Onglet inconnu : ignoré. */
  setActiveTab(tab: InspectorTab) {
    if (!isInspectorTab(tab)) return;
    this.activeTab = tab;
    this.navNonce++;
  }

  /**
   * Active l'onglet PUIS, si le focus est dans la table, dans l'inspecteur ou nulle part (corps de la page,
   * ex. après la palette de commandes), le déplace dans le contenu : premier élément focalisable, sinon le
   * panneau lui-même (tabindex -1 posé au besoin). Focus ailleurs (barre d'outils, champ…) : l'onglet change,
   * le focus ne bouge pas. Déjà dans le panneau de cet onglet : rien à faire (pas de bascule).
   * `setActiveTab` n'est pas modifié.
   */
  async focusTab(tab: InspectorTab) {
    if (!isInspectorTab(tab)) return;
    inspectorPanel.reveal();
    const active = typeof document !== "undefined" ? document.activeElement : null;
    const inZone =
      !active || active === document.body ||
      !!active.closest('table, aside[aria-label="Inspecteur"]');
    this.setActiveTab(tab);
    if (!inZone) return;
    await tick();
    // Un seul fichier : les sous-titres n'ont pas leur panneau, ils sont dans la liste des pistes.
    const panel = document.getElementById(panelDomId(INSPECTOR_ID_PREFIX, tab))
      ?? (tab === "soustitres" ? document.querySelector<HTMLElement>('aside[aria-label="Inspecteur"] [data-track-head="subtitle"]') : null);
    if (!panel || panel.contains(document.activeElement)) return;
    const first = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].find(
      (el) => el.getClientRects().length > 0,
    );
    if (first) { first.focus(); return; }
    if (!panel.hasAttribute("tabindex")) panel.setAttribute("tabindex", "-1");
    panel.focus();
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

  setAutoOpenInfos(on: boolean) {
    this.#prefs = { ...this.#prefs, autoOpenInfos: !!on };
    saveInspectorPrefs(this.#prefs);
  }

  /**
   * Un fichier vient de se terminer (`encode-file-done`, état déjà appliqué dans `filesStore`).
   * Ramène au Résumé (taille obtenue, actions) si — et seulement si — `decideAutoOpenInfos` l'autorise. Ne déplace JAMAIS
   * le focus clavier (pas de `focusTab`) : seul l'onglet visible change. `busy` est injectable pour
   * les tests ; par défaut, sonde le document.
   */
  onFileFinished(path: string, busy: BusyReason | null = probeDocument()): AutoOpenDecision {
    const status = filesStore.files.find((f) => f.path === path)?.status ?? "";
    const decision = decideAutoOpenInfos({
      enabled: this.#prefs.autoOpenInfos,
      path,
      status,
      targets: this.targets,
      activeTab: this.activeTab,
      trackFilter: this.trackFilter,
      busy,
    });
    if (decision.open) this.summaryNonce++;
    return decision;
  }

  setViewportWidth(px: number) {
    if (Number.isFinite(px) && px > 0) this.viewportWidth = px;
  }

  /** Largeur choisie au séparateur : bornée pour la fenêtre courante, persistée. */
  setWidth(px: number) {
    this.#prefs = { ...this.#prefs, width: clampInspectorWidth(px, this.viewportWidth) };
    saveInspectorPrefs(this.#prefs);
  }

  /** Revient au défaut (540 px, borné par la fenêtre). */
  resetWidth() {
    this.#prefs = { ...this.#prefs, width: null };
    saveInspectorPrefs(this.#prefs);
  }
}

export const inspector = new InspectorStore();

