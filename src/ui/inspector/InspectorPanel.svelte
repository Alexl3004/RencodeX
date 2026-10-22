<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.
  Cadre identique à celui du tableau (FileTable) : bordure 1 px `border-border` + coins `rounded-md`, contenu clippé.

  Structure : en-tête (badge « N sélectionnés ») · liste d'onglets · panneau (tabpanel).
  Onglets, ordre figé : Infos, Pistes, Chapitre, Commande, Aperçu, Configuration.
  Tous réels : Pistes (PistesTab — B2b-3a/3b), Infos, Commande, Aperçu (B1), Chapitre et Configuration
  (B3 ; mono et multi, C). États vides (E1) : voir $lib/inspector/emptyStates.
-->
<script lang="ts">
  import { Info, ListMusic, Flag, Terminal, Image, Settings2 } from "@lucide/svelte";
  import { Badge, EmptyState, Tabs } from "$components/base";
  import { LoaderCircle, TriangleAlert, ListX } from "@lucide/svelte";
  import { inspectorEmpty, NO_SELECTION_TITLE } from "$lib/inspector/emptyStates";
  import { cycleIndex } from "$lib/ui/focusZones";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import {
    INSPECTOR_TABS, INSPECTOR_TAB_LABELS, isInspectorTab, type InspectorTab,
  } from "$lib/inspector/inspectorModel";
  import { panelDomId, tabDomId } from "$lib/ui/tabsModel";
  import PistesTab from "./PistesTab.svelte";
  import InfosTab from "./InfosTab.svelte";
  import ChapitreTab from "./ChapitreTab.svelte";
  import CommandeTab from "./CommandeTab.svelte";
  import ApercuTab from "./ApercuTab.svelte";
  import ConfigurationTab from "./ConfigurationTab.svelte";

  const ID_PREFIX = "inspector";
  const ICONS = { infos: Info, pistes: ListMusic, chapitre: Flag, commande: Terminal, apercu: Image, configuration: Settings2 } as const;

  let hasTargets = $derived(inspector.targets.length >= 1);
  let multi = $derived(inspector.targets.length > 1);

  // Onglets désactivés (visuellement et au clic) tant qu'aucun fichier n'est ciblé.
  let tabs = $derived(
    INSPECTOR_TABS.map((id) => ({
      id, label: INSPECTOR_TAB_LABELS[id], icon: ICONS[id], disabled: !hasTargets,
    })),
  );

  function onChange(id: string) {
    if (isInspectorTab(id)) inspector.setActiveTab(id);
  }

  const tab = $derived<InspectorTab>(inspector.activeTab);

  // États vides (E1) : A aucune cible, B fichier en analyse / en erreur, C fichier sans piste.
  const monoFile = $derived(
    inspector.targets.length === 1 ? (encoder.files.find((f) => f.path === inspector.targets[0]) ?? null) : null,
  );
  const empty = $derived(inspectorEmpty(tab, inspector.targets.length, monoFile));

  // Ctrl+Tab / Ctrl+Maj+Tab : onglet suivant / précédent, seulement quand le focus est DANS l'inspecteur
  // (les fenêtres d'outils sont sur Ctrl+Maj+E / N / S : aucun conflit).
  let asideEl = $state<HTMLElement | null>(null);
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Tab" || !e.ctrlKey || e.altKey || !hasTargets) return;
    // Écouteur sur la fenêtre (pas de handler sur un <aside> non interactif) : on filtre sur la cible.
    if (!asideEl || !(e.target instanceof Node) || !asideEl.contains(e.target)) return;
    e.preventDefault();
    const next = INSPECTOR_TABS[cycleIndex(INSPECTOR_TABS.indexOf(tab), e.shiftKey ? -1 : 1, INSPECTOR_TABS.length)];
    inspector.setActiveTab(next);
  }
</script>

<svelte:window onkeydown={onKeydown} />

<aside class="flex h-full min-h-0 shrink-0 flex-col overflow-hidden rounded-md border border-border bg-content" aria-label="Inspecteur" style:width="{inspector.width}px" bind:this={asideEl}>
  <!-- Ligne d'en-tête : à gauche, invite « Sélectionnez un fichier » tant qu'aucun fichier n'est ciblé ;
       nom du fichier (tronqué) en mono ; à droite, badge « N sélectionnés » en multi. -->
  <div class="flex min-h-10 shrink-0 items-center justify-between gap-2 px-3 py-2.5">
    {#if !hasTargets}
      <span class="text-subtext text-meta opacity-70">Sélectionnez un fichier</span>
    {:else if monoFile}
      <span class="min-w-0 truncate text-text text-meta font-medium" title={monoFile.filename}>{monoFile.filename}</span>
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
  />

  <!-- E3 : le panneau est recréé à chaque changement d'onglet → fondu + léger glissement (120 ms). Remonte aussi le défilement à 0. -->
  {#key tab}
    <div
      class="panel-in min-h-0 flex-1 overflow-auto"
      role="tabpanel"
      id={panelDomId(ID_PREFIX, tab)}
      aria-labelledby={tabDomId(ID_PREFIX, tab)}
      tabindex={hasTargets && tab === "pistes" ? -1 : 0}
    >
      {#if empty === "none"}
        <!-- Aucune cible : onglets désactivés ; l'invite générale est dans l'en-tête, le corps explique l'onglet. -->
        <EmptyState icon={ICONS[tab]} title={NO_SELECTION_TITLE[tab]} />
      {:else if empty === "loading"}
        <EmptyState icon={LoaderCircle} title="Analyse en cours…" />
      {:else if empty === "error"}
        <EmptyState icon={TriangleAlert} title="Erreur lors de l'analyse" description="Ce fichier n'a pas pu être lu." />
      {:else if empty === "no-tracks"}
        <EmptyState icon={ListX} title="Aucune piste détectée" />
      {:else if tab === "pistes"}
        <!-- PistesTab : cible, résumé du résultat (fichier terminé / en erreur) et placeholder multi inclus. -->
        <PistesTab />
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
  {/key}
</aside>

<style>
  /* Bascule d'onglet : état, pas saisie. 120 ms, ease Windows 11, déplacement de 3 px (« Réduit » : fondu seul). */
  .panel-in {
    animation: panel-in calc(0.12s * var(--motion-scale, 1)) var(--ease) both;
  }
  @keyframes panel-in {
    from { opacity: 0; transform: translateX(3px); }
    to   { opacity: 1; transform: none; }
  }
  :global(html[data-motion="reduced"]) .panel-in {
    animation-name: motion-fade;
  }
</style>