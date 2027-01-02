<!-- SettingsDetectionWindow.svelte — Paramètres › Détection (TMDB) : état et interrupteur en tête, puis deux onglets (réglages,
     recherches : gardées ou de cette session). Pas de barre d'enregistrement : les interrupteurs s'appliquent tout de suite et
     la clé s'enregistre par son propre bouton. -->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { ScanSearch } from "@lucide/svelte";
  import { Button, Segmented } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import DetectionSettings from "#components/setting/detection/DetectionSettings.svelte";
  import DetectionRequests from "#components/setting/detection/DetectionRequests.svelte";
  import KeptSearches from "#components/setting/detection/KeptSearches.svelte";
  import { formatAgo } from "#components/setting/bot/botModel";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { formatTitle } from "#lib/stores/prefs/detectionHistory";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { DETECTION_TABS, type DetectionTabId } from "#lib/ui/windowTabs";

  const KEY_ID = "detection-tmdb-key";
  let tab = $state<DetectionTabId>("settings");
  type Shown = "kept" | "session";
  let shown = $state<Shown>("kept");
  const SHOWN: { id: Shown; label: string }[] = [{ id: "kept", label: "Gardées" }, { id: "session", label: "Cette session" }];
  const ON = [{ id: "on", label: "Activée" }, { id: "off", label: "Coupée" }] as const;
  // Réglage choisi dans la palette, la recherche ou le menu : tous sont dans « Réglages ».
  $effect(() => {
    if (windows.pendingAnchor?.id === "settings-detection" && windows.pendingAnchor.anchor) untrack(() => (tab = "settings"));
  });

  let now = $state(Date.now());
  onMount(() => {
    void d.load();
    const t = setInterval(() => (now = Date.now()), 15_000);
    return () => clearInterval(t);
  });

  const missing = $derived(d.loaded && d.enabled && !d.hasKey);
  const failed = $derived(d.testResult && !d.testResult.ok ? d.testResult.message : null);
  const last = $derived(detectionHistory.entries[0]);
  const title = $derived(!d.loaded ? "Détection" : d.active ? "La détection est active" : missing ? "La détection attend une clé" : "La détection est coupée");
  const detail = $derived(
    !d.loaded ? ""
    : d.testResult?.ok ? d.testResult.message
    : d.active ? (last ? `Dernière requête : ${formatTitle(last)}, ${formatAgo(last.at, Math.max(now, last.at))}` : "Aucune requête depuis l'ouverture de l'app")
    : missing ? "Les types viennent du nom et des pistes" : "Les types viennent du nom et des pistes. Aucune requête ne part.",
  );
  async function typeKey() {
    tab = "settings";
    await tick();
    document.getElementById(KEY_ID)?.focus();
  }
</script>

<ServicePage label="Détection (TMDB)" tabs={DETECTION_TABS} {tab} ontab={(id) => (tab = id)} idPrefix="detection" example={tab === "settings"}>
  {#snippet header()}
    <ServiceHeader instant {title} {detail} detailOk={!!d.testResult?.ok} color="var(--color-{d.active ? 'success' : missing ? 'warning' : 'subtext'})"
      alert={missing && d.keyDraft.trim() === "" ? { title: "Il manque la clé TMDB.", text: "Elle est gratuite, sur themoviedb.org.", tone: "warning" }
        : failed ? { title: "Le test a échoué.", text: failed, tone: "danger" } : null}>
      {#snippet mark()}<ScanSearch class="ico" />{/snippet}
      {#snippet actions()}<Segmented label="Détection" options={ON} value={d.enabled ? "on" : "off"} disabled={!d.loaded || d.saving} onchange={(v) => void d.setEnabled(v === "on")} /><Button variant="secondary" busy={d.testing} disabled={d.keyDraft.trim() === "" && !d.hasKey} onclick={() => d.testConnection()}>Tester la connexion</Button>{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={typeKey}>{missing ? "Saisir la clé" : "Changer la clé"}</Button>{/snippet}
    </ServiceHeader>
  {/snippet}
  {#if tab === "settings"}<DetectionSettings keyId={KEY_ID} onopen={() => { shown = "kept"; tab = "searches"; }} />
  {:else}
    <ServiceGrid cols="stack">
      <ServicePanel title="Recherches" note={shown === "kept" ? "Gardées sur ce PC. En supprimer une la fera redemander à TMDB" : "Les 100 dernières, effacées à la fermeture de l'app"}>
        {#snippet actions()}<Segmented label="Recherches affichées" options={SHOWN} value={shown} onchange={(v) => (shown = v)} />{/snippet}
        {#if shown === "kept"}<KeptSearches />{:else}<DetectionRequests />{/if}
      </ServicePanel>
    </ServiceGrid>
  {/if}
</ServicePage>
