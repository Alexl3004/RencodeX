// settingsIndex.ts
// Index de recherche des Paramètres : une entrée par réglage / section visible.
// Pur (aucune dépendance Svelte / Tauri) → testable seul. Lecture : SettingsSearch.
//
// Quand un réglage est ajouté ou renommé dans un onglet, penser à mettre à jour
// cette liste. `anchor` = texte à retrouver dans la page pour scroller et
// surligner la ligne après navigation (défaut : `label`).

export type SettingsTabId =
  | "interface" | "navigation" | "animations" | "notifications"
  | "ffmpeg" | "presets" | "shortcuts"
  | "discord" | "env" | "transfer" | "about";

export type DiscordSubTab = "bot" | "notifs";

export interface SettingsEntry {
  tab:       SettingsTabId;
  sub?:      DiscordSubTab;
  label:     string;
  /** Fil d'Ariane affiché sous le libellé : « Discord › Notifications ». */
  section:   string;
  /** Mots-clés supplémentaires (synonymes, termes anglais…). */
  keywords?: string;
  anchor?:   string;
}

const I = "Apparence";
const NAV = "Navigation";
const ANIM = "Animations";
const NOTIF = "Notifications";
const D_BOT = "Discord › Connexion";
const D_NOT = "Discord › Notifications";

export const SETTINGS_INDEX: SettingsEntry[] = [
  // ── Navigation ─────────────────────────────────────────────────────────
  { tab: "navigation", label: "Navigation globale",      section: NAV, keywords: "menu onglets barre verticale horizontale disposition layout" },
  { tab: "navigation", label: "Navigation des pages",    section: NAV, keywords: "sous-menu latéral sidebar verticale horizontale disposition layout" },

  // ── Apparence ──────────────────────────────────────────────────────────
  { tab: "interface", label: "Apparence : sombre / clair", section: I, anchor: "Apparence", keywords: "mode thème dark light nuit jour" },
  { tab: "interface", label: "Thèmes prédéfinis",       section: I, anchor: "Thèmes", keywords: "palettes combinaisons couleurs preset" },
  { tab: "interface", label: "Couleur primaire",        section: I, keywords: "accent couleur hexadécimal personnalisée" },
  { tab: "interface", label: "Couleur de fond",         section: I, keywords: "background arrière-plan hexadécimal personnalisée" },
  { tab: "interface", label: "Taille de l'interface",   section: I, keywords: "zoom échelle agrandir réduire texte police grande petite" },
  { tab: "interface", label: "Taille du texte",       section: I, keywords: "police texte agrandir réduire lisibilité petit grand caractères taille" },
  { tab: "interface", label: "Densité",                 section: I, keywords: "compact confortable espacement hauteur lignes marges" },
  { tab: "interface", label: "Arrondi des coins",       section: I, keywords: "rayon radius carré arrondi bordures style" },
  { tab: "interface", label: "Barre latérale",          section: I, keywords: "largeur sidebar description onglets menu" },
  { tab: "interface", label: "Polices",                 section: I, keywords: "font typographie texte monospace code" },
  { tab: "interface", label: "Couleurs d'état",         section: I, keywords: "succès erreur avertissement vert rouge orange danger warning" },
  { tab: "interface", label: "Mes thèmes",              section: I, keywords: "personnalisé enregistrer exporter importer partager thème" },

  // ── Animations ─────────────────────────────────────────────────────────
  { tab: "animations", label: "Mouvement de l'application",        section: ANIM, anchor: "Mouvement", keywords: "animations transitions windows effets d'animation réduire toujours animer suivre accessibilité prefers-reduced-motion" },
  { tab: "animations", label: "Notifications : animations",        section: ANIM, anchor: "Animation d'entrée", keywords: "toast entrée sortie fondu glissement zoom rebond flou balayage vitesse mouvement" },

  // ── Notifications ──────────────────────────────────────────────────────
  { tab: "notifications", label: "Notifications : position",         section: NOTIF, anchor: "Position", keywords: "toast bulle alerte coin haut bas gauche droite centre emplacement" },
  { tab: "notifications", label: "Notifications : durée d'affichage", section: NOTIF, anchor: "Durée d'affichage", keywords: "toast temps secondes disparition persistant" },
  { tab: "notifications", label: "Notifications : largeur et nombre", section: NOTIF, anchor: "Largeur", keywords: "toast taille empilement maximum visibles compact large" },
  { tab: "notifications", label: "Notifications : barre et survol",   section: NOTIF, anchor: "barre de compte à rebours", keywords: "toast progression pause survol filet couleur" },

  // ── FFmpeg ─────────────────────────────────────────────────────────────
  { tab: "ffmpeg", label: "Chemin vers ffmpeg.exe", section: "FFmpeg", keywords: "binaire version vérifier parcourir path encodeur" },

  // ── Chemins ────────────────────────────────────────────────────────────
  { tab: "presets", label: "Chemins de sortie",          section: "Chemins", keywords: "dossier destination presets dropzone historique" },
  { tab: "presets", label: "Dossier de sortie par défaut", section: "Chemins", anchor: "Chemins de sortie", keywords: "téléchargements démarrage défaut" },

  // ── Raccourcis ─────────────────────────────────────────────────────────
  { tab: "shortcuts", label: "Raccourcis clavier", section: "Raccourcis", keywords: "touches bindings personnaliser modifier réinitialiser ctrl" },

  // ── Discord › Connexion ────────────────────────────────────────────────
  { tab: "discord", sub: "bot", label: "Bot Discord",              section: D_BOT, keywords: "statut connexion arrêté démarrer contrôle" },
  { tab: "discord", sub: "bot", label: "Identifiants du bot",      section: D_BOT, keywords: "credentials connexion" },
  { tab: "discord", sub: "bot", label: "Token du bot",             section: D_BOT, keywords: "jeton secret clé api" },
  { tab: "discord", sub: "bot", label: "Salon de commandes",       section: D_BOT, keywords: "channel canal id" },
  { tab: "discord", sub: "bot", label: "Salon de logs",            section: D_BOT, keywords: "channel canal id journal" },
  { tab: "discord", sub: "bot", label: "Contrôle encodage",        section: D_BOT, keywords: "pause reprendre annuler skip boutons" },
  { tab: "discord", sub: "bot", label: "Commandes Discord disponibles", section: D_BOT, keywords: "!panel aide liste commandes" },
  { tab: "discord", sub: "bot", label: "Journal du bot",           section: D_BOT, anchor: "Journal", keywords: "événements log" },

  // ── Discord › Notifications ────────────────────────────────────────────
  { tab: "discord", sub: "notifs", label: "Notifications Discord",    section: D_NOT, keywords: "alertes messages embed" },
  { tab: "discord", sub: "notifs", label: "Notification : démarrage", section: D_NOT, anchor: "Démarrage",   keywords: "début encodage lancement" },
  { tab: "discord", sub: "notifs", label: "Notification : fichier terminé", section: D_NOT, anchor: "Fichier", keywords: "après chaque fichier" },
  { tab: "discord", sub: "notifs", label: "Notification : progression", section: D_NOT, anchor: "Progression", keywords: "mise à jour périodique intervalle" },
  { tab: "discord", sub: "notifs", label: "Notification : résumé",    section: D_NOT, anchor: "Résumé",      keywords: "bilan de session global" },
  { tab: "discord", sub: "notifs", label: "Notification : erreur",    section: D_NOT, anchor: "Erreur",      keywords: "échec" },
  { tab: "discord", sub: "notifs", label: "Champs et notes personnalisées", section: D_NOT, keywords: "variables embed champs note message" },
  { tab: "discord", sub: "notifs", label: "Tester la notification",   section: D_NOT, anchor: "Tester", keywords: "test envoi" },

  // ── Environnement / Transfert / À propos ───────────────────────────────
  { tab: "env", label: "Variables d'environnement", section: "Environnement", keywords: "système env variables" },
  { tab: "transfer", label: "Exporter la configuration",  section: "Transfert", keywords: "sauvegarde backup json fichier" },
  { tab: "transfer", label: "Importer une configuration", section: "Transfert", keywords: "restaurer json fichier synchroniser machines" },
  { tab: "about", label: "À propos",          section: "À propos", keywords: "version rencodex runtime tauri hevc nvenc" },
  { tab: "about", label: "Mises à jour",      section: "À propos", keywords: "update vérifier version téléchargement" },
  { tab: "about", label: "Notes de version",  section: "À propos", keywords: "changelog nouveautés release" },
];

/** Minuscules + sans accents. */
export function norm(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Forme minimale d'une entrée indexable (Paramètres, Encodage, Renommage…). */
export interface SearchableEntry {
  label:     string;
  section:   string;
  keywords?: string;
}

/**
 * Recherche : tous les mots saisis doivent apparaître (libellé, section ou
 * mots-clés), accents et casse ignorés. Tri : libellé qui commence par un mot
 * > libellé qui le contient > section / mots-clés, puis ordre de l'index.
 */
export function searchEntries<T extends SearchableEntry>(
  query: string,
  index: T[],
  limit = 8,
): T[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  const scored: { e: T; score: number; i: number }[] = [];
  index.forEach((e, i) => {
    const label = norm(e.label);
    const hay = `${label} ${norm(e.section)} ${norm(e.keywords ?? "")}`;
    if (!terms.every((t) => hay.includes(t))) return;
    let score = 0;
    for (const t of terms) {
      if (label.split(/[\s:]+/).some((w) => w.startsWith(t))) score += 3;
      else if (label.includes(t)) score += 2;
      else score += 1;
    }
    scored.push({ e, score, i });
  });

  return scored
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.e);
}

export function searchSettings(
  query: string,
  limit = 8,
  index: SettingsEntry[] = SETTINGS_INDEX,
): SettingsEntry[] {
  return searchEntries(query, index, limit);
}