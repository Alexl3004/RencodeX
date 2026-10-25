[← Documentation](../README.md)

# Notes techniques

- **Sécurité du token** : chiffré avec **DPAPI** (`CryptProtectData`, préfixe `dpapi:`) avant écriture dans `config.json` ; lié à l'utilisateur et à la machine. Un ancien token en clair est lu puis chiffré à la prochaine sauvegarde. Jamais exporté, jamais recopié dans l'environnement.
- **CSP Tauri** : `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' asset: https://asset.localhost data:; connect-src 'self'` + `discord.com`, `discordapp.com`, `api.github.com`, `github.com`. Les appels updater, notes de version et Discord passent par le backend Rust.
- **Permissions** (`capabilities/default.json`, fenêtre `main`) : `core:default`, fenêtre (set-theme, show, start-dragging, minimize / maximize / unmaximize / toggle-maximize / is-maximized, close, set-progress-bar, request-user-attention), zoom webview, `shell:allow-open`, dialog, fs (`fs:default`, lecture de fichier, lecture/écriture de texte), notification, updater, `process:allow-restart`.
- **Fenêtre** : sans cadre (`decorations: false`), transparente, effet **Mica** (`micaDark`), thème natif forcé sombre ; la barre de titre est celle de l'application. L'état de fenêtre (`tauri-plugin-window-state`) exclut la visibilité et les décorations pour ne pas faire réapparaître la barre native.
- **Concurrence** : atomiques lock-free (`CANCEL`, `SKIP`, `PAUSE`, `ENCODING`, PID FFmpeg, progression) pour la boucle chaude ; `Mutex` pour les métadonnées stables (`META`) et la file en attente. Le stderr de FFmpeg est conservé dans un tampon circulaire (500 lignes). Les écritures des listes de nommage sont sérialisées avec rollback mémoire/disque.
- **TLS** : `rustls` avec le provider `ring`, magasin de certificats Windows ; aucun OpenSSL.
- **Processus** : `CREATE_NO_WINDOW` sur tous les appels FFmpeg/ffprobe.
- **Fermeture** : le frontend sauvegarde les préférences et la session ; si un encodage est actif, le backend affiche la confirmation, tue FFmpeg, supprime le partiel et efface le marqueur de crash.
- **Démarrage** : fenêtre créée cachée, affichée par le frontend quand l'interface est prête (filet de sécurité : affichage forcé après 5 s). Une erreur fatale avant l'ouverture de la fenêtre est écrite dans `startup-error.log` (dossier de config) et affichée dans une boîte de dialogue (`startup_error.rs`).
- **Exécutions FFmpeg supplémentaires** : après chaque fichier, la vérification relit la sortie avec ffprobe, puis (si activés) le volume audio (`volumedetect`, une exécution par piste) et le score VMAF / SSIM (seconde exécution FFmpeg). Elles ne font jamais échouer l'encodage.
- **Installation de FFmpeg** : build BtbN téléchargée par le backend, SHA-256 vérifié par `certutil`, archive extraite par `tar.exe` (repli PowerShell `Expand-Archive`) dans `%APPDATA%\RenCodeX\ffmpeg` ; un FFmpeg externe n'est jamais modifié.
- **Extraction de sous-titres** : un seul processus FFmpeg par fichier, écriture en `.part` puis renommage atomique ; une seule extraction à la fois (garde `RUNNING`).
- **Scan** : `jwalk` sur thread bloquant, profondeur 32, fichiers cachés inclus, résultats triés.
- **Dolby Vision** : nécessite une build FFmpeg qui transmet les side-data DV et une source DV valide (profil 5, 7 ou 8) ; MKV recommandé. Le flag est inoffensif sur une source sans DV.
- **CPU** : passer à `libx265` ne se limite pas à remplacer `hevc_nvenc` : `-preset pN`, `-cq`, `-spatial-aq`, `-temporal-aq`, `-aq-strength` et `-multipass` sont propres à NVENC (non supporté officiellement).
