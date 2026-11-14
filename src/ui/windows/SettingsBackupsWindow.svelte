<!-- SettingsBackupsWindow.svelte — Paramètres › Sauvegardes : sauvegardes, export et import de la configuration.
     « Restaurer » passe par configTransfer.svelte.ts (confirmation native, puis import) ; plus de fenêtre « Export et import ». -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import BackupsPanel from "#components/setting/BackupsPanel.svelte";
  import { SettingPage } from "#components/base";
  import { restoreBackupJson } from "#lib/actions/configTransfer.svelte";
</script>

<WindowBody fit>
  <SettingPage title="Sauvegardes" fit cols={2}>
    <BackupsPanel onRestore={restoreBackupJson} />
  </SettingPage>
</WindowBody>
