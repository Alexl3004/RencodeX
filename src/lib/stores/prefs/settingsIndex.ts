// settingsIndex.ts
// Index de recherche des Paramètres : une entrée par réglage / section visible.
// Pur (aucune dépendance Svelte / Tauri) → testable seul. Lecture : SettingsSearch.
//
// Quand un réglage est ajouté ou renommé dans un onglet, penser à mettre à jour
// cette liste. `anchor` = texte à retrouver dans la page pour scroller et
// surligner la ligne après navigation (défaut : `label`).

import type { WindowId } from "../app/windowsModel";

export type SettingsTabId =
  | "appearance" | "notifications" | "ffmpeg" | "presets" | "shortcuts"
  | "discord" | "transfer";

export type DiscordSubTab = "bot" | "notifs";

/** Section = fenêtre : `settings-paths` porte l'onglet interne « presets » (ex-Chemins). Table unique, `window` en dérive. */
export const SETTINGS_WINDOW: Readonly<Record<SettingsTabId, WindowId>> = {
  appearance: "settings-appearance", notifications: "settings-notifications", ffmpeg: "settings-ffmpeg",
  presets: "settings-paths", shortcuts: "settings-shortcuts", discord: "settings-discord", transfer: "settings-transfer",
};

export interface SettingsEntry {
  /** Onglet interne de la page Paramètres existante (lu par Settings.svelte) : disparaît au prompt 2/2. */
  tab:       SettingsTabId;
  /** Fenêtre (une section = une fenêtre) qui porte ce réglage : cible de la palette « Aller à ». */
  window:    WindowId;
  sub?:      DiscordSubTab;
  label:     string;
  /** Fil d'Ariane affiché sous le libellé : « Discord › Notifications ». */
  section:   string;
  /** Mots-clés supplémentaires (synonymes, termes anglais…). */
  keywords?: string;
  anchor?:   string;
}

const AP = "Apparence";
const AP_THEME = `${AP} › Thème`;
const AP_SIZE  = `${AP} › Taille & densité`;
const AP_STATE = `${AP} › Couleurs d'état`;
const AP_ANIM  = `${AP} › Animations`;
const N = "Notifications";
const D_BOT = "Discord › Connexion";
const D_NOT = "Discord › Notifications";

const SETTINGS_RAW: Omit<SettingsEntry, "window">[] = [
  // ── Apparence (ex-Interface) ───────────────────────────────────────────
  // Anciens libellés « Interface » / « Animations » conservés en mots-clés : la recherche d'avant la fusion marche toujours.
  // `anchor` = texte VISIBLE de l'écran (titre de groupe ou de ligne) : voir settingsIndex.test.ts.
  { tab: "appearance", label: "Apparence : sombre / clair", section: AP_THEME, anchor: "Thème actuel", keywords: "interface mode thème dark light nuit jour" },
  { tab: "appearance", label: "Thèmes prédéfinis",       section: AP_THEME, anchor: "Thème", keywords: "interface palettes combinaisons couleurs preset" },
  { tab: "appearance", label: "Couleur primaire",        section: AP_THEME, keywords: "interface accent couleur hexadécimal personnalisée" },
  { tab: "appearance", label: "Couleur de fond",         section: AP_THEME, anchor: "Fond", keywords: "interface background arrière-plan hexadécimal personnalisée" },
  { tab: "appearance", label: "Mes thèmes",              section: AP_THEME, anchor: "Nouveau thème", keywords: "interface personnalisé enregistrer exporter importer partager thème" },
  { tab: "appearance", label: "Taille de l'interface",   section: AP_SIZE, keywords: "interface zoom échelle agrandir réduire texte police grande petite" },
  { tab: "appearance", label: "Taille du texte",         section: AP_SIZE, keywords: "interface police texte agrandir réduire lisibilité petit grand caractères taille" },
  { tab: "appearance", label: "Densité",                 section: AP_SIZE, keywords: "interface compact confortable espacement hauteur lignes marges" },
  { tab: "appearance", label: "Arrondi des coins",       section: AP_SIZE, keywords: "interface rayon radius carré arrondi bordures style" },
  { tab: "appearance", label: "Polices",                 section: AP_SIZE, keywords: "interface font typographie texte monospace code" },
  { tab: "appearance", label: "Couleurs d'état",         section: AP_STATE, keywords: "interface succès erreur avertissement vert rouge orange danger warning pastille" },

  // Animations : niveau, vitesse et réglage Windows toujours visibles ; le reste est dans « Réglages par famille » (replié,
  // déplié automatiquement par revealElement avant le scroll).
  { tab: "appearance", label: "Niveau d'animation",              section: AP_ANIM, keywords: "animations complet réduit aucun mouvement désactiver couper supprimer accessibilité processeur cpu léger" },
  { tab: "appearance", label: "Vitesse globale des animations",  section: AP_ANIM, anchor: "Vitesse globale", keywords: "animations rapide normale lente durée transitions accélérer ralentir multiplicateur motion scale" },
  { tab: "appearance", label: "Réglage de Windows (réduire les animations)", section: AP_ANIM, anchor: "Réglage de Windows", keywords: "animations suivre windows toujours animer accessibilité effets d'animation prefers-reduced-motion" },
  { tab: "appearance", label: "Animation de changement d'onglet", section: AP_ANIM, anchor: "Changement d'onglet", keywords: "animations page transition fondu glissement aucune navigation" },
  { tab: "appearance", label: "Animation de la barre latérale",  section: AP_ANIM, keywords: "animations réduire déplier menu largeur instantanée sidebar navigation" },
  { tab: "appearance", label: "Défilement fluide",               section: AP_ANIM, keywords: "animations smooth scroll défilement animé liste fichiers recherche éditeur thème" },
  { tab: "appearance", label: "Animation des fenêtres (modales)", section: AP_ANIM, anchor: "Ouverture des fenêtres", keywords: "animations modale popup dialogue fondu zoom aucune ouverture" },
  { tab: "appearance", label: "Animation des menus contextuels",  section: AP_ANIM, anchor: "Ouverture des menus contextuels", keywords: "animations clic droit menu fondu zoom aucune sous-menu" },
  { tab: "appearance", label: "Effets de survol",                 section: AP_ANIM, keywords: "animations hover boutons lignes liens transitions immédiat instantané retours visuels" },
  { tab: "appearance", label: "Mise en évidence après une recherche", section: AP_ANIM, keywords: "animations surlignage contour clignotement fixe fondu durée settings-hit résultat retours visuels" },
  { tab: "appearance", label: "Animation des listes et du tableau", section: AP_ANIM, anchor: "Tableau de fichiers", keywords: "animations listes tableau fichiers fondu glissement durée ajout retrait" },
  { tab: "appearance", label: "Barres de progression",            section: AP_ANIM, keywords: "animations largeur fluide instantanée encodage cpu mises à jour pourcentage" },
  { tab: "appearance", label: "Indicateurs pulsants",             section: AP_ANIM, keywords: "animations pulse point état battement clignotement encodage actif progression activité" },

  { tab: "notifications", label: "Synthèse de fin de lot : ouverture automatique", section: N, anchor: "Synthèse de fin de lot", keywords: "récapitulatif résumé lot modale fenêtre automatique afficher fin encodage" },
  { tab: "notifications", label: "Rapport de fin de fichier : ouvrir l'onglet Infos automatiquement", section: N, anchor: "Rapport de fin de fichier", keywords: "inspecteur infos résultat vérification rapport bascule onglet automatique fichier terminé fin encodage" },
  { tab: "notifications", label: "Alertes HEVC / AV1 : activer ou désactiver", section: N, anchor: "Sources déjà en HEVC / AV1", keywords: "av1 hevc h265 h264 h.264 avertissement copie désactiver couper alerte source déjà encodée efficace" },
  { tab: "notifications", label: "Alertes HEVC / AV1 : quand alerter",   section: N, anchor: "Quand alerter", keywords: "faible débit toutes les sources portée copie recommandée hevc av1 h264 h.264 réencodage" },
  { tab: "notifications", label: "Alertes HEVC / AV1 : seuil de faible débit", section: N, anchor: "Seuil de faible débit", keywords: "bpp bits par pixel débit strict standard large copie hevc av1 h264" },
  { tab: "notifications", label: "Alertes HEVC / AV1 : tableau et fenêtre d'infos", section: N, anchor: "Dans le tableau de fichiers", keywords: "teinte badge ligne bandeau infos pastille hevc av1 passer en copie h264 h.264 réencoder" },

  // ── FFmpeg ─────────────────────────────────────────────────────────────
  { tab: "ffmpeg", label: "Chemin vers ffmpeg.exe", section: "FFmpeg", keywords: "binaire version vérifier parcourir path encodeur variable environnement env RENCODEX_FFMPEG_PATH surcharge" },

  // ── Chemins ────────────────────────────────────────────────────────────
  { tab: "presets", label: "Chemins de sortie",          section: "Chemins", keywords: "dossier destination presets dropzone historique" },
  { tab: "presets", label: "Dossier de sortie par défaut", section: "Chemins", anchor: "Chemins de sortie", keywords: "téléchargements démarrage défaut" },
  { tab: "presets", label: "Si la sortie existe déjà", section: "Chemins", anchor: "Si la sortie existe déjà", keywords: "doublon écraser ignorer numéroter (1) existant remplacer collision même nom fichier existe déjà ancien onglet conteneur" },

  // ── Raccourcis ─────────────────────────────────────────────────────────
  { tab: "shortcuts", label: "Raccourcis clavier", section: "Raccourcis", keywords: "touches bindings personnaliser modifier réinitialiser ctrl" },

  // ── Discord › Connexion ────────────────────────────────────────────────
  { tab: "discord", sub: "bot", label: "Bot Discord",              section: D_BOT, keywords: "statut connexion arrêté démarrer contrôle" },
  { tab: "discord", sub: "bot", label: "Identifiants du bot",      section: D_BOT, keywords: "credentials connexion" },
  { tab: "discord", sub: "bot", label: "Token du bot",             section: D_BOT, keywords: "jeton secret clé api variable environnement env RENCODEX_DISCORD_TOKEN" },
  { tab: "discord", sub: "bot", label: "Salon de commandes",       section: D_BOT, keywords: "channel canal id variable environnement env RENCODEX_DISCORD_CMD_CHANNEL" },
  { tab: "discord", sub: "bot", label: "Salon de logs",            section: D_BOT, keywords: "channel canal id journal variable environnement env RENCODEX_DISCORD_LOG_CHANNEL" },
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

  // ── Transfert / À propos ───────────────────────────────
  { tab: "transfer", label: "Exporter la configuration",  section: "Transfert", keywords: "sauvegarde backup json fichier" },
  { tab: "transfer", label: "Importer une configuration", section: "Transfert", keywords: "restaurer json fichier synchroniser machines" },
];

export const SETTINGS_INDEX: SettingsEntry[] = SETTINGS_RAW.map((e) => ({ ...e, window: SETTINGS_WINDOW[e.tab] }));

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