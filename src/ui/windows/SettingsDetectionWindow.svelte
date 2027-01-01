<!-- SettingsDetectionWindow.svelte — Paramètres › Détection : état en tête, puis trois onglets (vue d'ensemble, recherches
     gardées, requêtes) qui occupent toute la fenêtre. Pas de barre d'enregistrement : les interrupteurs s'appliquent tout de
     suite et la clé s'enregistre par son propre bouton. -->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { ScanSearch } from "@lucide/svelte";
  import { Button, Tabs } from "#components/base";
  import WindowBody from "./WindowBody.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import DetectionOverview from "#components/setting/detection/DetectionOverview.svelte";
  import DetectionRequests from "#components/setting/detection/DetectionRequests.svelte";
  import KeptSearches from "#components/setting/detection/KeptSearches.svelte";
  import TmdbAttribution from "#components/setting/TmdbAttribution.svelte";
  import { formatAgo } from "#components/setting/bot/botModel";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { formatTitle } from "#lib/stores/prefs/detectionHistory";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { DETECTION_TABS, type DetectionTabId } from "#lib/ui/windowTabs";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";

  const KEY_ID = "detection-tmdb-key";
  let tab = $state<DetectionTabId>("overview");
  // Réglage choisi dans la palette, la recherche ou le menu : tous sont dans la vue d'ensemble.
  $effect(() => {
    if (windows.pendingAnchor?.id === "settings-detection" && windows.pendingAnchor.anchor) untrack(() => (tab = "overview"));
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
  const title = $derived(!d.loaded ? "Détection" : d.active ? "La détection est active" : missing ? "La détection attend une clé" : "La détection est désactivée");
  const detail = $derived(
    !d.loaded ? ""
    : d.testResult?.ok ? d.testResult.message
    : d.active ? (last ? `Dernière requête : ${formatTitle(last)}, ${formatAgo(last.at, Math.max(now, last.at))}` : "Aucune requête depuis l'ouverture de l'app")
    : missing ? "Les types viennent du nom et des pistes" : "Les types viennent du nom et des pistes. Aucune requête ne part.",
  );
  async function typeKey() {
    tab = "overview";
    await tick();
    document.getElementById(KEY_ID)?.focus();
  }
</script>

<WindowBody>
  {#snippet header()}
    <ServiceHeader {title} {detail} detailOk={!!d.testResult?.ok} color="var(--color-{d.active ? 'success' : missing ? 'warning' : 'subtext'})"
      alert={missing && d.keyDraft.trim() === "" ? { title: "Il manque la clé TMDB.", text: "Elle est gratuite, sur themoviedb.org.", tone: "warning" }
        : failed ? { title: "Le test a échoué.", text: failed, tone: "danger" } : null}>
      {#snippet mark()}<ScanSearch class="ico" />{/snippet}
      {#snippet actions()}<Button variant="secondary" busy={d.testing} disabled={d.keyDraft.trim() === "" && !d.hasKey} onclick={() => d.testConnection()}>Tester la connexion</Button>{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={typeKey}>{missing ? "Saisir la clé" : "Changer la clé"}</Button>{/snippet}
    </ServiceHeader>
    <div class="tabs"><Tabs tabs={DETECTION_TABS} activeId={tab} onChange={(id) => (tab = id as DetectionTabId)} label="Détection" idPrefix="detection" /></div>
  {/snippet}
  <div class="page" id={panelDomId("detection", tab)} role="tabpanel" aria-labelledby={tabDomId("detection", tab)}>
    {#if tab === "overview"}<DetectionOverview keyId={KEY_ID} onopen={(id) => (tab = id)} />
    {:else}<div class="card">{#if tab === "kept"}<KeptSearches />{:else}<DetectionRequests />{/if}</div>{/if}
    <TmdbAttribution inline />
  </div>
</WindowBody>

<style>
  .tabs { padding: 0 var(--sp-6); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); }
  .tabs :global(.tabs) { border-bottom: 0; }
  .tabs :global(.tab) { height: var(--ctl-h-lg); font-size: var(--fs-body-lg); }
  /* Les panneaux descendent jusqu'en bas de la fenêtre ; trop petite, la page défile. */
  .page { box-sizing: border-box; min-height: 100%; display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-6); }
  .card { flex: 1 0 auto; display: flex; flex-direction: column; min-width: 0; padding: var(--sp-6) var(--sp-7); background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card); }
</style>
