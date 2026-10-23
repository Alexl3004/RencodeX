<!-- SettingsNotificationsWindow.svelte — Paramètres › Notifications : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import NotificationsTab from "$components/setting/NotificationsTab.svelte";
</script>

<WindowBody dense>
  <NotificationsTab />
</WindowBody>
