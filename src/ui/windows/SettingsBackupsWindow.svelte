<!-- SettingsBackupsWindow.svelte — Paramètres › Sauvegardes : sauvegardes, export et import de la configuration.
     « Restaurer » passe par configTransfer.svelte.ts (confirmation native, puis import). -->
<script lang="ts">
  import BackupsPanel from "#components/setting/BackupsPanel.svelte";
  import { restoreBackupJson } from "#lib/actions/configTransfer.svelte";
</script>

<BackupsPanel onRestore={restoreBackupJson} />
