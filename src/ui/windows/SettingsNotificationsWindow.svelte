<!-- SettingsNotificationsWindow.svelte — Paramètres › Notifications : page « desktop » en trois colonnes
     (Application · Windows · Alertes codec), sans onglets. La sous-vue demandée (`WindowRequest.sub`,
     NAV_ALLOWED.settingsNotifications) reste suivie par la navigation, mais toutes les vues sont visibles. -->
<script lang="ts">
  import { NOTIFICATIONS_TABS } from "#lib/ui/windowTabs";
  import WindowBody from "./WindowBody.svelte";
  import NotificationsTab from "#components/setting/NotificationsTab.svelte";
  import { navMemory } from "#lib/stores/app/nav.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";

  type NotificationsView = (typeof NOTIFICATIONS_TABS)[number]["id"];

  // Les trois vues sont affichées côte à côte ; la vue demandée (palette, recherche) reste mémorisée et déclarée au
  // store pour que la navigation garde le même comportement.
  // Vue demandée à l'ouverture (`windows.open({ id, sub })`, déjà validée par le modèle), sinon la dernière utilisée.
  const requested = windows.current?.id === "settings-notifications" ? windows.current.sub : undefined;
  const view = (requested ?? navMemory.settingsNotifications) as NotificationsView;
  $effect(() => { navMemory.settingsNotifications = view; });
  // Déclare la vue affichée au store : `open({ sub })` ne remonte la fenêtre que si la vue demandée diffère.
  $effect(() => { windows.reportSub(view); });
</script>

<WindowBody dense fit>
  <NotificationsTab />
</WindowBody>
