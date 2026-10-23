<!-- SettingsNotificationsWindow.svelte — Paramètres › Notifications : UNE section, sans coquille de navigation (voir windowsModel.ts, WINDOWS_CONTENT). -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import NotificationsTab from "$components/setting/NotificationsTab.svelte";
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="settings-notifications" />{/snippet}
  <NotificationsTab />
</WindowBody>
