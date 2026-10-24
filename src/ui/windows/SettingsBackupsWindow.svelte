<!-- SettingsBackupsWindow.svelte — Paramètres › Sauvegardes : UNE section, sortie de Transfert.
     « Restaurer » passe par restoreBackup.ts (relais importHandoff → Transfert › Importer). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import BackupsPanel from "#components/setting/BackupsPanel.svelte";
  import { SettingPage } from "#components/base";
  import { restoreBackupIntoTransfer } from "#lib/actions/restoreBackup";
</script>

<WindowBody>
  <SettingPage title="Sauvegardes">
    <BackupsPanel onRestore={restoreBackupIntoTransfer} />
  </SettingPage>
</WindowBody>
