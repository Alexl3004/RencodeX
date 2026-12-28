<!-- SettingsBackupsWindow.svelte — Paramètres › Sauvegardes : sauvegardes, export et import de la configuration.
     « Restaurer » passe par configTransfer.svelte.ts (confirmation native, puis import) ; plus de fenêtre « Export et import ». -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import BackupsPanel from "#components/setting/BackupsPanel.svelte";
  import { SettingPage } from "#components/base";
  import { restoreBackupJson } from "#lib/actions/configTransfer.svelte";
</script>

<WindowBody fit>
  <SettingPage title="Sauvegardes" nav heading description="Sauvegarde, export et restauration de toute la configuration : préréglages, modèles de nom, règles et réglages.">
    <BackupsPanel onRestore={restoreBackupJson} />
  </SettingPage>
</WindowBody>
