<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.

  Structure : en-tête (badge « N sélectionnés ») · liste d'onglets · panneau (tabpanel).
  Onglets, ordre figé : Infos, Pistes, Chapitre, Commande, Aperçu, Configuration.
  Lot A1 : seuls les onglets Pistes (TrackPanel existant, tel quel) et le cadre sont réels ;
  les 5 autres sont des stubs (lot B).
-->
<script lang="ts">
  import { Info, ListMusic, Flag, Terminal, Image, Settings2 } from "@lucide/svelte";
  import { Badge, Tabs } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import {
    INSPECTOR_TABS, INSPECTOR_TAB_LABELS, isInspectorTab, type InspectorTab,
  } from "$lib/inspector/inspectorModel";
  import { panelDomId, tabDomId } from "$lib/ui/tabsModel";
  import { resultSummaryKind } from "$lib/stores/encoding/resultSummary";
  import TrackPanel from "$components/fileTable/TrackPanel.svelte";
  import ResultSummary from "$components/fileTable/ResultSummary.svelte";
  import InfosTab from "./InfosTab.svelte";
  import ChapitreTab from "./ChapitreTab.svelte";
  import CommandeTab from "./CommandeTab.svelte";
  import ApercuTab from "./ApercuTab.svelte";
  import ConfigurationTab from "./ConfigurationTab.svelte";

  const ID_PREFIX = "inspector";
  /**
   * Largeur sous laquelle seul l'onglet actif garde son libellé. Les 6 libellés + icônes demandent
   * ≈ 460 px : à 320 ET 380 px (largeurs par défaut) ils ne tiennent pas côte à côte → on reste en
   * mode compact sur toute la plage 280–480 du séparateur. (Spec A1 : 340 — voir rapport.)
   */
  const COMPACT_BELOW = 480;

  const ICONS = { infos: Info, pistes: ListMusic, chapitre: Flag, commande: Terminal, apercu: Image, configuration: Settings2 } as const;

  let hasTargets = $derived(inspector.targets.length >= 1);
  let multi = $derived(inspector.targets.length > 1);

  // Onglets désactivés (visuellement et au clic) tant qu'aucun fichier n'est ciblé.
  let tabs = $derived(
    INSPECTOR_TABS.map((id) => ({
      id, label: INSPECTOR_TAB_LABELS[id], icon: ICONS[id], disabled: !hasTargets,
    })),
  );

  // Fichier dont le panneau de pistes est affiché. A1 (pas de vue multi : lot C) : le fichier focalisé
  // s'il fait partie des cibles, sinon la première cible.
  let activePath = $derived(
    inspector.focusedPath && inspector.targets.includes(inspector.focusedPath)
      ? inspector.focusedPath
      : (inspector.targets[0] ?? null),
  );
  let activeFile = $derived(activePath ? (encoder.files.find((f) => f.path === activePath) ?? null) : null);

  function onChange(id: string) {
    if (isInspectorTab(id)) inspector.setActiveTab(id);
  }

  const tab = $derived<InspectorTab>(inspector.activeTab);
</script>

<aside class="flex h-full min-h-0 shrink-0 flex-col bg-content" aria-label="Inspecteur" style:width="{inspector.width}px">
  <!-- Ligne d'en-tête : à gauche, invite « Sélectionnez un fichier » tant qu'aucun fichier n'est ciblé ;
       à droite, badge « N sélectionnés » en multi. -->
  <div class="flex h-7 shrink-0 items-center justify-between gap-2 bg-panel px-3">
    {#if !hasTargets}
      <span class="text-subtext text-meta">Sélectionnez un fichier</span>
    {:else}
      <span></span>
    {/if}
    {#if multi}
      <Badge tone="muted" pill>{inspector.targets.length} sélectionnés</Badge>
    {/if}
  </div>

  <Tabs
    {tabs}
    activeId={tab}
    {onChange}
    label="Sections de l'inspecteur"
    idPrefix={ID_PREFIX}
    compactBelow={COMPACT_BELOW}
  />

  <div
    class="min-h-0 flex-1 overflow-auto"
    role="tabpanel"
    id={panelDomId(ID_PREFIX, tab)}
    aria-labelledby={tabDomId(ID_PREFIX, tab)}
    tabindex={hasTargets && tab === "pistes" ? undefined : 0}
  >
    {#if !hasTargets}
      <!-- Aucune cible : onglets désactivés, invite dans l'en-tête ; rien dans le corps. -->
    {:else if tab === "pistes"}
      <!-- TrackPanel existant, TEL QUEL (réécriture compacte = B2). Fichier terminé / en erreur : le
           résumé du résultat, comme dans l'ancienne expansion de ligne (aucune régression d'accès). -->
      {#if activeFile}
        <div class="p-2">
          {#key activeFile.path}
            {#if resultSummaryKind(activeFile)}
              <ResultSummary file={activeFile} />
            {:else}
              <TrackPanel file={activeFile} readonly={activeFile.status !== "ready"} />
            {/if}
          {/key}
        </div>
      {/if}
    {:else if tab === "infos"}
      <InfosTab />
    {:else if tab === "chapitre"}
      <ChapitreTab />
    {:else if tab === "commande"}
      <CommandeTab />
    {:else if tab === "apercu"}
      <ApercuTab />
    {:else if tab === "configuration"}
      <ConfigurationTab />
    {/if}
  </div>
</aside>
