; hooks.nsh — crochets de l'installeur NSIS (tauri.conf.json › bundle.windows.nsis.installerHooks).

; Désinstallation : retire les entrées du clic droit de l'Explorateur (src-tauri/src/commands/explorer_menu.rs).
; Le fichier témoin %APPDATA%\RenCodeX\explorer_menu.flag est conservé : si une mise à jour passe par la
; désinstallation, l'app réécrit les clés au lancement suivant.
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.mp4\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.mkv\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.avi\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.mov\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.flv\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.m4v\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.webm\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.ts\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.m2ts\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.mts\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.wmv\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.mpg\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.mpeg\shell\RenCodeX"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\RenCodeX"
!macroend
