<!-- SettingsNotificationsWindow.svelte — Paramètres › Notifications et Windows : état en tête, puis trois onglets (messages de
     l'app, Windows, alertes de codec), pilotés aussi par la navigation (NAV_ALLOWED.settingsNotifications).
     La revue, la synthèse et le rapport sont dans Encodage › Déroulement du lot. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { Bell } from "@lucide/svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import AppMessages from "#components/setting/notifications/AppMessages.svelte";
  import CodecAlerts from "#components/setting/notifications/CodecAlerts.svelte";
  import WindowsIntegration from "#components/setting/notifications/WindowsIntegration.svelte";
  import { NOTIFICATIONS_TABS } from "#lib/ui/windowTabs";
  import { notificationsPage } from "#lib/ui/settingCells";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { navMemory } from "#lib/stores/app/nav.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";

  type NotificationsView = (typeof NOTIFICATIONS_TABS)[number]["id"];

  // Vue demandée à l'ouverture (`windows.open({ id, sub })`, déjà validée par le modèle), sinon la dernière utilisée.
  const requested = windows.current?.id === "settings-notifications" ? windows.current.sub : undefined;
  let view = $state((requested ?? navMemory.settingsNotifications) as NotificationsView);
  $effect(() => { navMemory.settingsNotifications = view; });
  // Déclare la vue affichée au store : `open({ sub })` ne remonte la fenêtre que si la vue demandée diffère.
  $effect(() => { windows.reportSub(view); });
  // Réglage cherché sans vue précisée : ouvre l'onglet qui le contient.
  $effect(() => {
    const p = windows.pendingAnchor;
    const page = p?.id === "settings-notifications" ? notificationsPage(p.anchor) : null;
    if (page) untrack(() => { view = page; });
  });

  const win = $derived([encoder.nativeNotifyBatch && "fin de lot", encoder.nativeNotifyFile && "chaque fichier"].filter(Boolean).join(" et "));
  const codecs = $derived([appearance.codecAlert.hevc && "HEVC", appearance.codecAlert.av1 && "AV1"].filter(Boolean).join(" et "));
  const app = $derived(appearance.notice.info || appearance.notice.withAction);
  const shownMs = $derived(appearance.notice.sticky ? "jusqu'à leur fermeture" : `${(appearance.notice.ms / 1000).toLocaleString("fr-FR")} s`);
  const title = $derived(win ? "Windows vous prévient" : "Windows ne vous prévient pas");
  const detail = $derived(`Messages de l'app ${app ? `affichés ${shownMs}` : "coupés"}. Alerte de codec : ${codecs || "aucune"}${win ? `. Windows : ${win}` : ""}`);
</script>

<ServicePage label="Notifications et Windows" tabs={NOTIFICATIONS_TABS} tab={view} ontab={(id) => (view = id)} idPrefix="notifications">
  {#snippet header()}
    <ServiceHeader {title} {detail} instant color="var(--color-{win ? 'success' : 'subtext'})">
      {#snippet mark()}<Bell class="ico" />{/snippet}
    </ServiceHeader>
  {/snippet}
  {#if view === "app"}<AppMessages />{:else if view === "windows"}<WindowsIntegration />{:else}<CodecAlerts />{/if}
</ServicePage>
