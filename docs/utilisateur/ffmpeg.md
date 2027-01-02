[← Documentation](../README.md)

# Configuration FFmpeg

Le chemin est résolu dans cet ordre (le premier qui existe gagne) :

1. variable d'environnement `RENCODEX_FFMPEG_PATH` ;
2. `ffmpeg_path` dans `%APPDATA%\RenCodeX\config.json` (modifiable dans Paramètres → FFmpeg) ;
3. `C:\Outil\ffmpeg\bin\ffmpeg.exe` ;
4. `ffmpeg` dans le `PATH`.

`ffprobe.exe` est cherché à côté de `ffmpeg`, sinon dans le `PATH`. Au tout premier lancement, un **assistant de configuration** en 6 étapes (votre PC, vos vidéos, qualité, langues, apparence, résumé) s'ouvre ; il ne s'affiche pas pour un utilisateur ayant déjà choisi un préréglage ou un dossier, et reste rouvrable depuis Aide → À propos (« Relancer l'assistant de configuration »). Paramètres → FFmpeg annonce en tête si FFmpeg est prêt, puis montre le programme et sa mise à jour. Le test des encodeurs est dans Paramètres → **Matériel** : **Tester** (`test_encoder`, un bouton par codec) encode 1 s de mire en `hevc_nvenc` main10 ou `h264_nvenc` (sortie jetée) et explique l'échec courant (pilote NVIDIA absent ou trop ancien, FFmpeg sans NVENC, session refusée). La page FFmpeg propose aussi de **mettre à jour** FFmpeg : `check_ffmpeg_update` compare la version (`major.minor`) du FFmpeg utilisé (chemin configuré, où qu'il soit, sinon l'installation `%APPDATA%\RenCodeX\ffmpeg`) à la dernière build stable BtbN listée dans `checksums.sha256`, sans rien télécharger. L'installation réutilise `download_ffmpeg` (SHA-256 vérifié) : la build stable est placée dans `%APPDATA%\RenCodeX\ffmpeg` et le chemin configuré y est basculé ; un FFmpeg externe n'est jamais modifié. Le bouton « Voir les nouveautés » (`fetch_ffmpeg_changelog`) affiche les entrées du `Changelog` officiel FFmpeg entre votre version et la stable. Une vérification discrète (ligne de log) a lieu ~20 s après le démarrage. Une build `master` ou à numéro non reconnu est signalée « non comparable » mais peut être réinstallée en stable. Au démarrage, l'application vérifie FFmpeg (`check_ffmpeg`) et écrit la version ou un avertissement dans les logs.

## Variables d'environnement

| Variable                       | Rôle                   | Priorité                                                              |
| ------------------------------ | ---------------------- | --------------------------------------------------------------------- |
| `RENCODEX_FFMPEG_PATH`         | Chemin de ffmpeg       | **Prioritaire** sur la config UI                                      |
| `RENCODEX_DISCORD_TOKEN`       | Token du bot           | Repli si le champ est vide dans l'UI (active aussi `discord_enabled`) |
| `RENCODEX_DISCORD_LOG_CHANNEL` | Salon de notifications | Repli si vide dans l'UI                                               |
| `RENCODEX_DISCORD_CMD_CHANNEL` | Salon de commandes     | Repli si vide dans l'UI                                               |

Quand une de ces variables prend effet, Paramètres → FFmpeg et Discord › Connexion affichent une note « Surchargé par… » / « Champ vide : … vient de… » sous le champ concerné. L'application ne recopie jamais le token dans une variable d'environnement.
