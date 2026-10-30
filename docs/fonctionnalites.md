[← Documentation](README.md)

# Fonctionnalités

| Fonctionnalité                                                                                                                                    | Statut                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Ajout par dialogue, glisser-déposer (fichiers **et dossiers**), scan récursif (profondeur 32, `jwalk`) — extensions `mp4` `mkv` `avi` `mov` `flv` | ✅                                                       |
| Analyse ffprobe concurrente (de 2 à 8 analyses selon les cœurs logiques)                                                                          | ✅                                                       |
| Onglet **Infos** de l'inspecteur : détails par piste (profil, pix_fmt, profondeur, débit, canaux, ratio…), Dolby Vision (profil/niveau/RPU), chapitres et tags globaux du conteneur | ✅ |
| Éditeur de chapitres (onglet **Chapitre** de l'inspecteur) : renommer, supprimer, ajouter un chapitre à un timecode précis, décaler un début (double-clic sur le timecode), fusionner avec le suivant, importer / exporter en fichier texte (format OGM de MKVToolNix ; l'import lit aussi `0:00 Titre`), ou générer un chapitre toutes les N minutes quand il n'y en a pas ; relus par FFmpeg via un fichier FFMETADATA temporaire | ✅ |
| Analyse ffprobe robuste : message d'erreur explicite (stderr), durée de repli (flux / tag `DURATION`), fps correct en VFR (`avg_frame_rate`) | ✅ |
| Détection HDR10 / HDR10+ / HLG / Dolby Vision (nom de fichier d'abord ; sinon métadonnées ffprobe : `side_data_list`, profil DV, combinaisons `DV HDR10`, `DV HLG`…) | ✅ |
| Encodage H265 NVENC (`-cq`, preset p1–p7, `main10`, `p010le`), AQ spatiale/temporelle, multipass                                                  | ✅                                                       |
| Mode vidéo **copie** (remux sans réencodage)                                                                                                      | ✅                                                       |
| Préservation HDR (primaires, transfert, espace colorimétrique, `color_range tv`) et option Dolby Vision                                           | ✅                                                       |
| Conteneur MKV ou MP4                                                                                                                              | ✅                                                       |
| Règles audio par codec source (copie / AAC, AC3, Opus)                                                                                            | ✅                                                       |
| Règles sous-titres par codec source (copie / SRT, ASS, `mov_text`)                                                                                | ✅                                                       |
| Sous-titres externes `.srt` / `.ass` (ajout manuel par fichier)                                                                                   | ✅                                                       |
| Piste audio par défaut pilotée par règles ordonnées                                                                                               | ✅                                                       |
| Piste de sous-titres par défaut (langue, ou aucune)                                                                                               | ✅                                                       |
| Extraction de sous-titres **par lot** (plan avec chemins finaux, SRT/ASS, pause / skip / annulation, écriture `.part` puis renommage atomique) — [détails](utilisateur/extraction.md) | ✅ |
| 6 presets intégrés + presets d'encodage **personnalisés** + presets audio personnalisés                                                           | ✅                                                       |
| Comparaison de presets (`PresetCompare`)                                                                                                          | ✅                                                       |
| Préréglage d'encodage **par fichier** (menu contextuel, indication sur la ligne, multi-sélection)                                                  | ✅                                                       |
| Nommage par tags (15 tags, ordre et activation configurables) **ou** par template libre (film / série / anime)                                    | ✅                                                       |
| Tags de langue éditables (règles + alias + régions VFF/VFQ)                                                                                       | ✅                                                       |
| Listes personnalisables : groupes de release, tags techniques, providers, sources (+ alias)                                                       | ✅                                                       |
| Renommage par fichier (inline `F2`, fenêtre dédiée) avec aperçu                                                                                   | ✅                                                       |
| Détection des collisions de nom de sortie                                                                                                         | ✅                                                       |
| Pré-vérification d'espace disque + estimation taille/durée du lot                                                                                 | ✅                                                       |
| ETA par vitesse marginale (fenêtre glissante)                                                                                                     | ✅                                                       |
| Pause / reprise, skip, annulation avec suppression du partiel                                                                                     | ✅                                                       |
| Réordonnancement de la file, y compris pendant l'encodage (fichiers non démarrés)                                                                 | ✅                                                       |
| Mise en veille bloquée pendant un lot                                                                                                             | ✅                                                       |
| Récupération après crash (suppression du fichier partiel)                                                                                         | ✅                                                       |
| Restauration de la session de fichiers au démarrage                                                                                               | ✅                                                       |
| Fermeture protégée pendant un encodage                                                                                                            | ✅                                                       |
| Notifications Windows natives (fichier terminé, échec, annulé, ignoré, file terminée)                                                             | ✅                                                       |
| Onglet **Commande** : aperçu de la commande FFmpeg d'un fichier                                                                                                         | ✅                                                       |
| Onglet **Nommage** (ex-Aperçu, placé après Infos) : miniatures source / encodé multi-frames avec comparaison                                                                                          | ✅                                                       |
| Statistiques (encodage, extraction, historique des sessions, détail par fichier, records)                                                         | ✅                                                       |
| Export des sessions (CSV / JSON)                                                                                                                  | ✅                                                       |
| Export / import de configuration par section (schéma 2)                                                                                           | ✅                                                       |
| Notifications Discord riches (5 types, champs et notes configurables)                                                                             | ✅                                                       |
| Bot Discord (commandes `!…`, panneau à boutons, liste blanche, rate limit, reconnexion)                                                           | ✅                                                       |
| Interface **sombre uniquement**, 7 palettes, thèmes personnalisés (fond + accent), fenêtre sans cadre avec effet Mica                              | ✅ |
| Réglages d'apparence : zoom, densité, taille du texte, arrondi, polices, couleurs d'état                                         | ✅                                                       |
| Statut global dans la barre du haut (« 1 en cours · 2 en attente… »)                                                                              | ✅                                                       |
| Retours d'action dans le journal, sans bulle (erreurs expliquées avec piste d'action) ; annulation au clavier (Ctrl+Z)                            | ✅                                                       |
| Annulation / rétablissement (`Ctrl+Z`, `Ctrl+Maj+Z`) : « Vider la session », suppression de fichiers, pistes, chapitres                                                                    | ✅                                                       |
| Avertissement « source déjà AV1 / HEVC efficace » et suggestion du mode copie (configurable : codecs, portée, seuil, affichage)                   | ✅                                                       |
| Recherche et filtre par niveau dans les logs                                                                                                      | ✅                                                       |
| Recherche globale dans les réglages (Paramètres, Encodage, Nommage)                                                                               | ✅                                                       |
| Barre de menus (Encodage · Nommage · Statistiques · Paramètres · Aide) avec sous-menus rapides (Presets ▸, Règles audio ▸, Vérification ▸, Modèle ▸, Format ▸, Team ▸, Aperçu ▸, Affichage ▸, Notifications ▸, Bot Discord ▸, Sauvegardes ▸, À propos ▸) + palette « Aller à » ; une seule fenêtre d'outil à la fois | ✅ |
| Raccourcis clavier entièrement configurables                                                                                                      | ✅                                                       |
| Mise à jour avec confirmation + notes de version dans « À propos »                                                                                | ✅                                                       |
| Release GitHub Actions signée                                                                                                                     | ✅ (secrets requis)                                      |
| Inspecteur : **Infos · Détection · Nommage · Vérification · Pistes · Avancé** (Chapitre, Commande et Configuration sont regroupés sous « Avancé ») sur le fichier focalisé ou la sélection ; Vérification n'apparaît que pour un fichier terminé, Détection que pour un fichier analysé | ✅ |
| Inspecteur élargi : 540 px par défaut, de 420 px à 50 % de la fenêtre (largeur mémorisée) ; les onglets adaptent leur mise en page à la largeur de l'**inspecteur** (container query `inspector`) : tableau de pistes avec colonnes Canaux, Débit (> 520 px) et Détails (> 680 px), champs sur 2 colonnes dans Détection, Nommage, Vérification et Configuration | ✅ |
| Liste de fichiers à **une colonne** (nom + sous-ligne, pastilles Taille / Audio / Sous-titres, zone d'état), **tri** (Nom, Taille, Durée, Statut) et **groupement** repliable (Aucun, Saison, Série, Statut) — [détails](utilisateur/interface.md#tableau-et-barre-du-haut) | ✅ |
| **Vérification post-encodage** (22 critères, sévérité réglable par critère, export CSV / JSON / HTML) — [détails](utilisateur/verification.md)                  | ✅ (désactivée par défaut) |
| Score de qualité **VMAF / SSIM** avec seuil (avertissement ou échec)                                                                              | ✅ (désactivé par défaut ; VMAF : build FFmpeg avec `libvmaf`) |
| Contrôle du volume audio de la sortie (piste muette, écrêtage)                                                                                    | ✅ |
| Garde-fou « sortie ≥ source » (avertir ou supprimer la sortie)                                                                                    | ✅ (désactivé par défaut) |
| Action sur la source après vérification OK : déplacer (`_originals`) ou corbeille Windows                                                          | ✅ (désactivée par défaut) |
| Contrôles avant encodage (espace disque, collisions de noms) en pastille                                                                          | ✅ |
| Sauvegardes automatiques de la configuration (rotation, sauvegarde avant import / réinitialisation) + réinitialisation                            | ✅ |
| Assistant de premier lancement ; détection, téléchargement (SHA-256) et mise à jour de FFmpeg depuis l'application                                  | ✅ |
| Barre des tâches Windows : progression, clignotement en fin de lot, barre rouge en cas d'échec fenêtre inactive                                  | ✅ |
| Fenêtre : taille et position mémorisées (`tauri-plugin-window-state`), tailles des fenêtres d'outils mémorisées par fenêtre                       | ✅ |
| Encodage CPU (`libx265`)                                                                                                                          | ❌ NVENC uniquement                                      |
| Autres systèmes d'exploitation                                                                                                                    | ❌ Windows uniquement                                    |
| Détection automatique de sous-titres externes voisins                                                                                             | ❌ ajout manuel uniquement                               |
