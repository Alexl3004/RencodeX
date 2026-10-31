<!-- SettingsNotificationsWindow.svelte — Paramètres › Notifications : trois vues (Application / Windows / Alertes codec).

     Seconde exception « sous-navigation » après Discord (`WindowRequest.sub`, NAV_ALLOWED.settingsNotifications) : la section
     était une seule page très haute (récapitulatif, synthèse, rapport, alertes HEVC / AV1, puis les notifications Windows).
     Les vues la découpent sans changer de fenêtre : la palette et la recherche de réglages ouvrent directement la bonne vue.
     Hauteur : la fenêtre a la hauteur de son contenu ; le panneau a une hauteur minimale commune aux trois vues pour que la
     fenêtre ne saute pas d'une vue à l'autre. -->
<script lang="ts">
  import { Tabs } from "#components/base";
  import { NOTIFICATIONS_TABS } from "#lib/ui/windowTabs";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import WindowBody from "./WindowBody.svelte";
  import NotificationsTab from "#components/setting/NotificationsTab.svelte";
  import { navMemory } from "#lib/stores/app/nav.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";

  type NotificationsView = (typeof NOTIFICATIONS_TABS)[number]["id"];
  /** Préfixe des ids DOM de la liste d'onglets et de son panneau (ARIA : tab ↔ tabpanel). */
  const TABS_ID = "notifications-tabs";

  // Vue demandée à l'ouverture (`windows.open({ id, sub })`, déjà validée par le modèle), sinon la dernière utilisée.
  const requested = windows.current?.id === "settings-notifications" ? windows.current.sub : undefined;
  let view = $state<NotificationsView>((requested ?? navMemory.settingsNotifications) as NotificationsView);
  $effect(() => { navMemory.settingsNotifications = view; });
  // Déclare la vue affichée au store : `open({ sub })` ne remonte la fenêtre que si la vue demandée diffère.
  $effect(() => { windows.reportSub(view); });
</script>

<WindowBody dense>
  {#snippet header()}
    <div class="notif-tabs">
      <Tabs
        tabs={NOTIFICATIONS_TABS}
        activeId={view}
        onChange={(id) => (view = id as NotificationsView)}
        label="Vues Notifications"
        idPrefix={TABS_ID}
      />
    </div>
  {/snippet}

  <div class="notif-panel" role="tabpanel" id={panelDomId(TABS_ID, view)} aria-labelledby={tabDomId(TABS_ID, view)}>
    <NotificationsTab {view} />
  </div>
</WindowBody>

<style>
  /* Liste d'onglets (base/Tabs) : en-tête de WindowBody, hors du défilement ; marge latérale alignée sur le contenu. */
  .notif-tabs { flex-shrink: 0; padding: var(--sp-2) var(--win-search-px, 16px) 0; }
  /* Hauteur commune aux trois vues (≈ la plus haute : Alertes codec) : pas de saut de la fenêtre au changement d'onglet. */
  .notif-panel { min-height: 340px; }
</style>
