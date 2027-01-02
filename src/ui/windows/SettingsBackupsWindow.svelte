<!-- SettingsBackupsWindow.svelte — Paramètres › Sauvegardes et réinitialisation (voir BackupsPanel).
     « Restaurer » passe par configTransfer.svelte.ts (confirmation native, puis import). -->
<script lang="ts">
  import BackupsPanel from "#components/setting/BackupsPanel.svelte";
  import { restoreBackupJson } from "#lib/actions/configTransfer.svelte";
</script>

<BackupsPanel onRestore={restoreBackupJson} />
