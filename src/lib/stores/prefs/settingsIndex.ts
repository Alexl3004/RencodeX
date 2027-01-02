// settingsIndex.ts
// Index de recherche des Paramètres : une entrée par réglage / section visible, rattachée à UNE fenêtre (`window`).
// Pur (aucune dépendance Svelte / Tauri) → testable seul. Lecteurs : la palette « Aller à » et la recherche locale
// de chaque fenêtre (windowSearch.ts).
//
// Quand un réglage est ajouté ou renommé dans une fenêtre, penser à mettre à jour cette liste.
// `anchor` = texte à retrouver dans la fenêtre pour scroller et surligner la ligne (défaut : `label`).

import type { WindowId } from "../app/windowsModel";

export type DiscordSubTab = "overview" | "encoding" | "calendar" | "settings" | "journal";
export type NotificationsSubTab = "app" | "windows" | "codec";

export interface SettingsEntry {
  /** Fenêtre de section qui porte ce réglage (`settings-paths` pour Chemins, etc.). */
  window:    WindowId;
  /** Vue de la fenêtre (Discord : Vue d'ensemble / Encodage / Calendrier / Connexion et accès / Journal ; Notifications : Messages de l'app / Windows / Alertes de codec). */
  sub?:      DiscordSubTab | NotificationsSubTab;
  label:     string;
  /** Fil d'Ariane affiché sous le libellé : « Bot Discord › Encodage ». */
  section:   string;
  /** Mots-clés supplémentaires (synonymes, termes anglais…). */
  keywords?: string;
  anchor?:   string;
}

const AP = "Apparence";
const AP_THEME = `${AP} › Thème`;
const AP_SIZE  = `${AP} › Taille et textes`;
const ANIM = "Animations";
const AP_QUEUE = `${AP} › File d'attente`;
const N = "Notifications et Windows";
const BATCH = "Déroulement du lot";
const N_WIN = "Notifications et Windows › Windows";
const N_APP = "Notifications et Windows › Messages de l'app";
const N_COD = "Notifications et Windows › Alertes de codec";
const D_VUE = "Bot Discord › Vue d'ensemble";
const D_REG = "Bot Discord › Connexion et accès";
const D_LOG = "Bot Discord › Journal";
const D_ENC = "Bot Discord › Encodage";

const BK = "Sauvegardes et réinitialisation";

const SETTINGS_RAW: SettingsEntry[] = [
  // ── Apparence (ex-Interface) ───────────────────────────────────────────
  // Anciens libellés « Interface » / « Animations » conservés en mots-clés : la recherche d'avant la fusion marche toujours.
  // `anchor` = texte VISIBLE de l'écran (titre de groupe ou de ligne) : voir settingsIndex.test.ts.
  { window: "settings-appearance", label: "Apparence : sombre / clair", section: AP_THEME, anchor: "Mode", keywords: "interface mode thème dark light nuit jour" },
  { window: "settings-appearance", label: "Thèmes prédéfinis",       section: AP_THEME, anchor: "Thèmes", keywords: "interface palettes combinaisons couleurs preset" },
  { window: "settings-appearance", label: "Couleur primaire",        section: AP_THEME, keywords: "interface accent couleur hexadécimal personnalisée" },
  { window: "settings-appearance", label: "Couleur de fond",         section: AP_THEME, anchor: "Fond", keywords: "interface background arrière-plan hexadécimal personnalisée" },
  { window: "settings-appearance", label: "Mes thèmes",              section: AP_THEME, anchor: "Nouveau thème", keywords: "interface personnalisé enregistrer exporter importer partager thème" },
  { window: "settings-appearance", label: "Taille de l'interface",   section: AP_SIZE, keywords: "interface zoom échelle agrandir réduire texte police grande petite" },
  { window: "settings-appearance", label: "Taille du texte",         section: AP_SIZE, keywords: "interface police texte agrandir réduire lisibilité petit grand caractères taille" },
  { window: "settings-appearance", label: "Densité",                 section: AP_SIZE, keywords: "interface compact confortable espacement hauteur lignes marges" },
  { window: "settings-appearance", label: "Lignes de la liste",      section: AP_QUEUE, keywords: "liste fichiers une ligne deux lignes détails compact explorateur densité hauteur nom source" },
  { window: "settings-appearance", label: "Éléments par ligne",      section: AP_QUEUE, keywords: "grille vignettes colonnes nombre par ligne file d'attente cartes" },
  { window: "settings-appearance", label: "Taille des éléments",     section: AP_QUEUE, keywords: "grille vignettes taille curseur agrandir réduire cartes file d'attente" },
  { window: "settings-appearance", label: "Affichage de la file",    section: AP_QUEUE, anchor: "Vue réglée", keywords: "liste grille colonnes vignettes cartes aperçu personnaliser file d'attente" },
  { window: "settings-appearance", label: "Colonnes",                section: AP_QUEUE, keywords: "liste colonnes taille audio sous-titres résolution durée préréglage masquer afficher" },
  { window: "settings-appearance", label: "Infos de la sous-ligne",  section: AP_QUEUE, keywords: "liste deux lignes détails type épisode résolution codec durée conteneur audio" },
  { window: "settings-appearance", label: "Miniature",               section: AP_QUEUE, keywords: "liste image capture affiche poster tmdb vignette ligne" },
  { window: "settings-appearance", label: "Lignes alternées",        section: AP_QUEUE, keywords: "liste zébrage zebra fond une ligne sur deux lisibilité" },
  { window: "settings-appearance", label: "Progression",             section: AP_QUEUE, keywords: "liste barre ligne remplie encodage en cours avancement" },
  { window: "settings-appearance", label: "Infos sous l'image",      section: AP_QUEUE, keywords: "grille vignettes taille état gain langues infos" },
  { window: "settings-appearance", label: "Image",                   section: AP_QUEUE, keywords: "grille capture affiche poster 16:9 2:3 tmdb format" },
  { window: "settings-appearance", label: "Badges sur l'image",      section: AP_QUEUE, keywords: "grille durée résolution codec pastilles vignette" },
  { window: "settings-appearance", label: "Espacement",              section: AP_QUEUE, keywords: "grille écart serré normal aéré marge vignettes" },
  { window: "settings-appearance", label: "Arrondi des coins",       section: AP_SIZE, keywords: "interface rayon radius carré arrondi bordures style" },
  { window: "settings-appearance", label: "Polices",                 section: AP_SIZE, anchor: "Police de l'interface", keywords: "interface font typographie texte monospace code" },
  { window: "settings-appearance", label: "Couleurs d'état",         section: AP_THEME, keywords: "interface succès erreur avertissement vert rouge orange danger warning pastille" },
  { window: "settings-appearance", label: "Page Calendrier",         section: AP_SIZE, keywords: "sorties calendrier masquer cacher afficher rail icône films séries" },

  // ── Animations (page à part depuis la sortie d'Apparence ; tout est déplié) ─────────────────────
  // Mot-clé « apparence » conservé : la recherche d'avant le déplacement marche toujours.
  { window: "settings-motion",     label: "Niveau d'animation",              section: ANIM, anchor: "Toutes", keywords: "animations apparence complet réduit aucun mouvement désactiver couper supprimer accessibilité processeur cpu léger" },
  { window: "settings-motion",     label: "Vitesse globale des animations",  section: ANIM, anchor: "Vitesse", keywords: "animations apparence rapide normale lente durée transitions accélérer ralentir multiplicateur motion scale" },
  { window: "settings-motion",     label: "Réglage de Windows (réduire les animations)", section: ANIM, anchor: "Réglage de Windows", keywords: "animations apparence suivre windows toujours animer accessibilité effets d'animation prefers-reduced-motion" },
  { window: "settings-motion",     label: "Défilement fluide",               section: ANIM, keywords: "animations apparence smooth scroll défilement animé liste fichiers recherche éditeur thème" },
  { window: "settings-motion",     label: "Animation des fenêtres (modales)", section: ANIM, anchor: "Ouverture des fenêtres", keywords: "animations apparence modale popup dialogue fondu zoom aucune ouverture" },
  { window: "settings-motion",     label: "Animation des menus contextuels",  section: ANIM, anchor: "Ouverture des menus", keywords: "animations apparence clic droit menu fondu zoom aucune sous-menu" },
  { window: "settings-motion",     label: "Effets de survol",                 section: ANIM, keywords: "animations apparence hover boutons lignes liens transitions immédiat instantané retours visuels" },
  { window: "settings-motion",     label: "Mise en évidence après une recherche", section: ANIM, anchor: "Réglage trouvé par la recherche", keywords: "animations apparence surlignage contour clignotement fixe fondu durée settings-hit résultat retours visuels" },
  { window: "settings-motion",     label: "Animation des listes et du tableau", section: ANIM, anchor: "File d'attente", keywords: "animations apparence listes tableau fichiers fondu glissement durée ajout retrait" },
  { window: "settings-motion",     label: "Barres de progression",            section: ANIM, keywords: "animations apparence largeur fluide instantanée encodage cpu mises à jour pourcentage" },

  { window: "settings-notifications", sub: "app", label: "Messages dans l'application : activer ou couper", section: N_APP, anchor: "Messages d'information", keywords: "toast notification interne bulle message flottant confirmation annuler couper désactiver" },
  { window: "settings-notifications", sub: "app", label: "Messages dans l'application : durée", section: N_APP, anchor: "Message simple", keywords: "toast durée secondes délai disparition rester affiché fermeture pause survol" },
  { window: "settings-notifications", sub: "app", label: "Messages dans l'application : position et apparence", section: N_APP, anchor: "Position", keywords: "toast position coin haut bas droite gauche centre largeur coche croix fermer tester exemple" },
  { window: "settings-notifications", sub: "windows", label: "Notification Windows : fin de lot", section: N_WIN, anchor: "À la fin d'un lot", keywords: "toast centre de notifications windows système bureau résumé lot terminé gain économisé annulation désactiver couper" },
  { window: "settings-notifications", sub: "windows", label: "Notification Windows : chaque fichier", section: N_WIN, anchor: "Pour chaque fichier", keywords: "toast centre de notifications windows système bureau fichier terminé échec ignoré annulé désactiver couper" },
  { window: "encoding-batch", label: "Revue avant le lot", section: BATCH, anchor: "Revue avant le lot", keywords: "récapitulatif avant encodage lancement estimation contrôles tri sources démarrage lot fenêtre automatique" },
  { window: "encoding-batch", label: "Lot en cours au lancement", section: BATCH, anchor: "Lot en cours au lancement", keywords: "progression avancement rendu encodage en cours tableau du lot bilan en direct aperçu afficher automatique" },
  { window: "encoding-batch", label: "Synthèse de fin de lot : ouverture automatique", section: BATCH, anchor: "Synthèse à la fin d'un lot", keywords: "récapitulatif résumé lot modale fenêtre automatique afficher fin encodage" },
  { window: "encoding-batch", label: "Rapport de fin de fichier : l'ouvrir automatiquement", section: BATCH, anchor: "Résumé de chaque fichier", keywords: "inspecteur infos résultat vérification rapport bascule onglet automatique fichier terminé fin encodage" },
  { window: "settings-notifications", sub: "codec", label: "Alertes HEVC / AV1 : activer ou désactiver", section: N_COD, anchor: "Alerter pour", keywords: "av1 hevc h265 h264 h.264 avertissement copie désactiver couper alerte source déjà encodée efficace" },
  { window: "settings-notifications", sub: "codec", label: "Alertes HEVC / AV1 : quand alerter",   section: N_COD, anchor: "Quand alerter", keywords: "faible débit toutes les sources portée copie recommandée hevc av1 h264 h.264 réencodage" },
  { window: "settings-notifications", sub: "codec", label: "Alertes HEVC / AV1 : seuil de faible débit", section: N_COD, anchor: "Seuil de faible débit", keywords: "bpp bits par pixel débit strict standard large copie hevc av1 h264" },
  { window: "settings-notifications", sub: "codec", label: "Alertes HEVC / AV1 : tableau et fenêtre d'infos", section: N_COD, anchor: "Dans le tableau de fichiers", keywords: "teinte badge ligne bandeau infos pastille hevc av1 passer en copie h264 h.264 réencoder" },

  // ── Notifications et Windows : Explorateur de fichiers ─────────────────────────────
  { window: "settings-notifications", sub: "windows", label: "Clic droit de l'Explorateur", section: N_WIN, anchor: "Clic droit de l'Explorateur", keywords: "menu contextuel windows ouvrir avec ajouter à rencodex intégration dossier vidéo à propos shell" },

  // ── FFmpeg ─────────────────────────────────────────────────────────────
  { window: "settings-ffmpeg", label: "Installer automatiquement les mises à jour", section: "FFmpeg", anchor: "Installer automatiquement", keywords: "mise à jour automatique ffmpeg build stable démarrage installer" },
  { window: "settings-ffmpeg", label: "Chemin vers ffmpeg.exe", section: "FFmpeg", anchor: "Emplacement", keywords: "binaire version vérifier parcourir path encodeur variable environnement env RENCODEX_FFMPEG_PATH surcharge" },

  // ── Sortie (Encodage) ────────────────────────────────────────────────────────────
  { window: "settings-paths", label: "Chemins de sortie",          section: "Sortie", anchor: "Dossiers de sortie", keywords: "dossier destination presets dropzone historique chemins" },
  { window: "settings-paths", label: "Dossier de sortie par défaut", section: "Sortie", anchor: "Dossiers de sortie", keywords: "dossiers et chemins téléchargements démarrage défaut" },
  { window: "settings-paths", label: "Si la sortie existe déjà", section: "Sortie", anchor: "Si la sortie existe déjà", keywords: "doublon écraser ignorer numéroter (1) existant remplacer collision même nom fichier existe déjà ancien onglet conteneur" },

  // ── Rangement (Encodage) ───────────────────────────────────────────────────────
  { window: "settings-library", label: "Tri automatique en bibliothèque", section: "Rangement", anchor: "Types de contenu", keywords: "ranger classer trier fichiers encodés série saison film animé dossier plex jellyfin emby médiathèque activer" },
  { window: "settings-library", label: "Racine de la bibliothèque", section: "Rangement", anchor: "Racine commune", keywords: "dossier principal destination chemin racine disque" },
  { window: "settings-library", label: "Organisation des dossiers (schéma)", section: "Rangement", anchor: "Créer un type", keywords: "schéma carte par catégorie sans saisons directement par titre arborescence structure dossiers films séries plex jellyfin" },
  { window: "settings-library", label: "Règles par type de contenu", section: "Rangement", anchor: "Créer un type", keywords: "film série animé animation modèle dossier titre année saison jeton {title} {year} {season} racine propre" },
  { window: "settings-library", label: "Si la saison est introuvable", section: "Rangement", anchor: "Si la saison est introuvable", keywords: "épisode absolu sans saison omettre saison 1 ne pas trier one piece" },
  { window: "settings-library", label: "Si le fichier existe déjà (bibliothèque)", section: "Rangement", anchor: "Si le fichier existe déjà", keywords: "doublon numéroter écraser ignorer existant" },
  { window: "settings-library", label: "Trier seulement si la vérification est OK", section: "Rangement", anchor: "Seulement si la vérification", keywords: "vérification avertissement échec sécurité" },
  { window: "settings-library", label: "Réutiliser un dossier de titre existant", section: "Rangement", anchor: "Réutiliser un dossier", keywords: "fusionner variantes doublon dossier casse accents année dark série même dossier" },
  { window: "settings-library", label: "Valider les déplacements avant le tri", section: "Rangement", anchor: "Valider les déplacements", keywords: "aperçu tableau fichier destination confirmer cases décocher récapitulatif avant lot avant de déplacer désactiver" },
  { window: "settings-library", label: "Source du titre (bibliothèque)", section: "Rangement", anchor: "Nom du dossier", keywords: "tmdb nom du fichier titre officiel année" },

  // ── Détection ──────────────────────────────────────────────────────────
  { window: "settings-detection", label: "Détection par base TMDB", section: "Détection (TMDB)", anchor: "Activée", keywords: "activer désactiver interrupteur type de contenu animation animé film série réseau en ligne opt-in" },
  { window: "settings-detection", label: "Clé API TMDB", section: "Détection (TMDB)", anchor: "Clé API TMDB", keywords: "tmdb themoviedb jeton token secret tester connexion enregistrer supprimer dpapi" },
  { window: "settings-detection", label: "Cache de détection", section: "Détection (TMDB)", anchor: "Titres déjà trouvés", keywords: "cache entrées taille durée de conservation ttl vider purger métadonnées hors ligne" },
  { window: "settings-detection", label: "Historique des requêtes TMDB", section: "Détection (TMDB)", anchor: "Voir les recherches", keywords: "journal requêtes envoyées réponses erreurs injoignable cache périmé diagnostic session" },
  { window: "settings-detection", label: "Attribution TMDB", section: "Détection (TMDB)", anchor: "This product uses", keywords: "tmdb crédits mention licence logo" },

  // ── OpenSubtitles ──────────────────────────────────────────────────────
  { window: "settings-opensubtitles", label: "Recherche de sous-titres OpenSubtitles", section: "OpenSubtitles", anchor: "Activée", keywords: "activer désactiver interrupteur srt télécharger sous-titres réseau en ligne opt-in" },
  { window: "settings-opensubtitles", label: "Identifiants OpenSubtitles", section: "OpenSubtitles", anchor: "Clé API", keywords: "clé api identifiant mot de passe compte tester connexion supprimer dpapi secret" },
  { window: "settings-opensubtitles", label: "Quota de téléchargements", section: "OpenSubtitles", anchor: "Téléchargements restants", keywords: "restant limite réinitialisation actualiser téléchargements par jour" },
  { window: "settings-opensubtitles", label: "Langues préférées des sous-titres", section: "OpenSubtitles", anchor: "Langues demandées", keywords: "français anglais langue ordre préférence filtre" },
  { window: "settings-opensubtitles", label: "Attribution OpenSubtitles", section: "OpenSubtitles", anchor: "Subtitles provided", keywords: "crédits mention licence logo" },

  // ── Raccourcis ─────────────────────────────────────────────────────────
  { window: "settings-shortcuts", label: "Raccourcis clavier", section: "Raccourcis", anchor: "Catégories", keywords: "touches bindings personnaliser modifier réinitialiser ctrl" },

  // ── Bot Discord ────────────────────────────────────────────────────────
  { window: "settings-discord", sub: "overview", label: "Bot Discord",              section: D_VUE, anchor: "Vos encodages", keywords: "statut connexion arrêté démarrer contrôle" },
  { window: "settings-discord", sub: "settings", label: "Connecter le bot",         section: D_REG, anchor: "Connexion", keywords: "identifiants credentials connexion inviter serveur" },
  { window: "settings-discord", sub: "settings", label: "Token du bot",             section: D_REG, keywords: "jeton secret clé api variable environnement env RENCODEX_DISCORD_TOKEN" },
  { window: "settings-discord", sub: "settings", label: "Salon de commandes",       section: D_REG, anchor: "Salon des commandes", keywords: "channel canal id variable environnement env RENCODEX_DISCORD_CMD_CHANNEL" },
  { window: "settings-discord", sub: "encoding", label: "Salon des messages",       section: D_ENC, keywords: "channel canal id logs journal variable environnement env RENCODEX_DISCORD_LOG_CHANNEL" },
  { window: "settings-discord", sub: "overview", label: "Contrôle encodage",        section: D_VUE, anchor: "Vos encodages", keywords: "pause reprendre annuler skip boutons" },
  { window: "settings-discord", sub: "encoding", label: "Commandes à taper dans Discord", section: D_ENC, keywords: "slash /panel /status /history /stats /fin historique statistiques veille arrêt aide liste commandes" },
  { window: "settings-discord", sub: "journal", label: "Journal du bot",           section: D_LOG, anchor: "Journal", keywords: "événements log" },
  { window: "settings-discord", sub: "settings", label: "Choisir qui peut piloter le bot", section: D_REG, anchor: "Qui peut piloter", keywords: "accès restreindre liste blanche utilisateurs autorisés" },
  { window: "settings-discord", sub: "settings", label: "Vérifier toute la configuration du bot", section: D_REG, anchor: "Vérification", keywords: "diagnostic tester token salons panneau accès" },

  // ── Bot Discord › Encodage ────────────────────────────────────────────
  { window: "settings-discord", sub: "encoding", label: "Messages du bot Discord",  section: D_ENC, anchor: "Messages", keywords: "notifications alertes embed" },
  { window: "settings-discord", sub: "encoding", label: "Message : début du lot",   section: D_ENC, anchor: "Début du lot", keywords: "notification démarrage encodage lancement" },
  { window: "settings-discord", sub: "encoding", label: "Message : fichier terminé", section: D_ENC, anchor: "Fichier terminé", keywords: "notification après chaque fichier" },
  { window: "settings-discord", sub: "encoding", label: "Message : avancement",     section: D_ENC, anchor: "Avancement",  keywords: "notification progression mise à jour périodique intervalle" },
  { window: "settings-discord", sub: "encoding", label: "Message : fin du lot",     section: D_ENC, anchor: "Fin du lot",  keywords: "notification résumé bilan de session global" },
  { window: "settings-discord", sub: "encoding", label: "Message : erreur",         section: D_ENC, anchor: "Erreur",      keywords: "notification échec" },
  { window: "settings-discord", sub: "encoding", label: "Champs et notes personnalisées", section: D_ENC, anchor: "Contenu du message", keywords: "variables embed champs note message" },
  { window: "settings-discord", sub: "encoding", label: "Envoyer un exemple de message", section: D_ENC, anchor: "Envoyer un exemple", keywords: "test envoi" },

  // ── Export et import (portés par la fenêtre Sauvegardes et par Sauvegardes ▸ du menu) ──
  { window: "settings-backups", label: "Exporter la configuration",  section: BK, anchor: "Emporter cette configuration", keywords: "sauvegarde backup json fichier chemins locaux" },
  { window: "settings-backups", label: "Importer une configuration", section: BK, anchor: "Reprendre une configuration", keywords: "restaurer json fichier synchroniser machines" },

  // ── Sauvegardes ────────────────────────────────────────
  { window: "settings-backups", label: "Sauvegarde automatique",    section: BK, keywords: "backup périodique activer désactiver" },
  { window: "settings-backups", label: "Fréquence",                 section: BK, keywords: "heures jours semaine intervalle backup" },
  { window: "settings-backups", label: "Sauvegarder maintenant",    section: BK, anchor: "Sauvegardes disponibles", keywords: "créer backup manuelle dossier ouvrir" },
  { window: "settings-backups", label: "Sauvegardes disponibles",   section: BK, keywords: "restaurer supprimer liste date taille raison" },
  { window: "settings-backups", label: "Réinitialiser une partie des réglages", section: BK, anchor: "Ce qui reviendra", keywords: "remise à zéro valeurs d'origine par défaut reset préréglages raccourcis nommage apparence" },
  { window: "settings-backups", label: "Réinitialiser toute l'application", section: BK, anchor: "Toute l'application", keywords: "remise à zéro complète valeurs d'origine par défaut reset redémarrer tout effacer" },
];

export const SETTINGS_INDEX: readonly SettingsEntry[] = SETTINGS_RAW;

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
/** Mots d'un texte déjà normalisé, sans ponctuation (« (cq) » → « cq »). */
const words = (s: string): string[] => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function searchEntries<T extends SearchableEntry>(
  query: string,
  index: readonly T[],
  limit = 8,
): T[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  const scored: { e: T; score: number; i: number }[] = [];
  index.forEach((e, i) => {
    const label = norm(e.label);
    const hay = `${label} ${norm(e.section)} ${norm(e.keywords ?? "")}`;
    if (!terms.every((t) => hay.includes(t))) return;
    // Un mot entier passe avant un début de mot, un mot-clé entier avant un simple morceau.
    const labelWords = words(label);
    const keyWords = words(norm(e.keywords ?? ""));
    let score = 0;
    for (const t of terms) {
      if (labelWords.includes(t)) score += 4;
      else if (labelWords.some((w) => w.startsWith(t))) score += 3;
      else if (keyWords.includes(t)) score += 2.5;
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
