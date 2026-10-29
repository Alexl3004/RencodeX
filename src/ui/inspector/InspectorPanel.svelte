<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.
  Même plan de contenu que le tableau : pas de carte, seulement un filet de 1 px à gauche (voir routes/+page.svelte).

  Structure : en-tête (badge « N sélectionnés ») · liste d'onglets · panneau (tabpanel).
  Onglets, ordre figé : Infos, Détection, Nommage (id « apercu »), Vérification, Pistes, Chapitre, Commande, Configuration.
  Affichage : Chapitre, Commande et Configuration sont regroupés sous l'entrée « Avancé » (sélecteur compact sous la barre) ;
  les ids d'onglet, le store et les raccourcis restent ceux des 8 onglets (voir `inspectorNav`).
  Affichage selon le statut des fichiers ciblés (visibleInspectorTabs) : Vérification seulement si un fichier est terminé,
  Détection seulement si un fichier est analysé. Si l'onglet mémorisé disparaît (ex. Vérification sur un fichier en file),
  le panneau affiche Pistes sans écraser la mémoire du store : l'onglet revient avec un fichier terminé.
  Sans cible : tous les onglets restent actifs ; l'onglet courant est rendu en « fantôme » (prop `ghost` de chaque onglet :
  vraie structure, valeurs « — », contrôles désactivés) dans un conteneur `inert` + `aria-hidden`.
  Tous réels : Pistes (PistesTab — B2b-3a/3b), Infos, Vérification, Commande, Nommage (B1), Chapitre et Configuration
  (B3 ; mono et multi, C). États vides (E1) : voir #lib/inspector/emptyStates.
-->
<script lang="ts">
  import { Badge, EmptyState, Segmented, Tabs } from "#components/base";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { cycleIndex } from "#lib/ui/focusZones";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    ADVANCED_GROUP_ID, ADVANCED_GROUP_LABEL, INSPECTOR_TAB_LABELS, inspectorNav, isAdvancedTab, isInspectorTab,
    navIdOf, visibleInspectorTabs, type InspectorNavId, type InspectorTab,
  } from "#lib/inspector/inspectorModel";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import PistesTab from "./PistesTab.svelte";
  import InfosTab from "./InfosTab.svelte";
  import DetectionTab from "./DetectionTab.svelte";
  import VerificationTab from "./VerificationTab.svelte";
  import ChapitreTab from "./ChapitreTab.svelte";
  import CommandeTab from "./CommandeTab.svelte";
  import ApercuTab from "./ApercuTab.svelte";
  import ConfigurationTab from "./ConfigurationTab.svelte";

  const ID_PREFIX = "inspector";

  let hasTargets = $derived(inspector.targets.length >= 1);
  let multi = $derived(inspector.targets.length > 1);

  // Fichiers ciblés (statut) → onglets visibles. Sans cible : tous, en vue fantôme.
  const targetFiles = $derived.by(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is NonNullable<typeof f> => !!f);
  });
  const visibleTabs = $derived(visibleInspectorTabs(targetFiles, inspector.targets.length));
  // Barre d'onglets : Chapitre / Commande / Configuration regroupés sous « Avancé » (ids d'onglet inchangés).
  const navLabel = (id: InspectorNavId) => (id === ADVANCED_GROUP_ID ? ADVANCED_GROUP_LABEL : INSPECTOR_TAB_LABELS[id]);
  const tabs = $derived(inspectorNav(visibleTabs).map((id) => ({ id, label: navLabel(id) })));
  const advancedTabs = $derived(visibleTabs.filter(isAdvancedTab));

  // Tab « Avancé » : on revient à la dernière section avancée utilisée.
  let lastAdvanced = $state<InspectorTab>("configuration");

  function onChange(id: string) {
    if (id === ADVANCED_GROUP_ID) {
      inspector.setActiveTab(advancedTabs.includes(lastAdvanced) ? lastAdvanced : advancedTabs[0]);
    } else if (isInspectorTab(id)) {
      inspector.setActiveTab(id);
    }
  }

  // Onglet mémorisé masqué par le statut → repli sur Pistes (ou le premier visible), sans toucher au store.
  const tab = $derived<InspectorTab>(
    visibleTabs.includes(inspector.activeTab) ? inspector.activeTab : visibleTabs.includes("pistes") ? "pistes" : visibleTabs[0],
  );
  const navActive = $derived(navIdOf(tab));
  $effect(() => { if (isAdvancedTab(tab)) lastAdvanced = tab; });

  // États vides (E1) : A aucune cible, B fichier en analyse / en erreur, C fichier sans piste.
  const monoFile = $derived(
    inspector.targets.length === 1 ? (encoder.files.find((f) => f.path === inspector.targets[0]) ?? null) : null,
  );
  const empty = $derived(inspectorEmpty(tab, inspector.targets.length, monoFile));

  // Ctrl+Tab / Ctrl+Maj+Tab : onglet suivant / précédent, seulement quand le focus est DANS l'inspecteur
  // (les fenêtres d'outils sont sur Ctrl+Maj+E / N / S : aucun conflit).
  let asideEl = $state<HTMLElement | null>(null);
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Tab" || !e.ctrlKey || e.altKey) return;
    // Écouteur sur la fenêtre (pas de handler sur un <aside> non interactif) : on filtre sur la cible.
    if (!asideEl || !(e.target instanceof Node) || !asideEl.contains(e.target)) return;
    e.preventDefault();
    const next = visibleTabs[cycleIndex(visibleTabs.indexOf(tab), e.shiftKey ? -1 : 1, visibleTabs.length)];
    inspector.setActiveTab(next);
  }
</script>

<svelte:window onkeydown={onKeydown} />

<aside class="flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-content" aria-label="Inspecteur" style:width="{inspector.width}px" bind:this={asideEl}>
  <!-- Ligne d'en-tête : à gauche, invite « Sélectionnez un fichier » tant qu'aucun fichier n'est ciblé ;
       nom du fichier (tronqué) en mono ; à droite, badge « N sélectionnés » en multi. -->
  <div class="inspector-bar flex shrink-0 items-center justify-between gap-2 px-3">
    {#if !hasTargets}
      <span class="text-subtext text-body opacity-70">Sélectionnez un fichier</span>
    {:else if monoFile}
      <span class="min-w-0 truncate text-text text-body font-medium" title={monoFile.filename}>{monoFile.filename}</span>
    {:else}
      <span></span>
    {/if}
    {#if multi}
      <Badge tone="muted">{inspector.targets.length} sélectionnés</Badge>
    {/if}
  </div>

  <Tabs
    {tabs}
    activeId={navActive}
    {onChange}
    band
    label="Sections de l'inspecteur"
    idPrefix={ID_PREFIX}
  />

  <!-- Sous-sections de « Avancé » : un sélecteur compact sous la barre d'onglets. -->
  {#if navActive === ADVANCED_GROUP_ID && advancedTabs.length > 1}
    <div class="adv-bar">
      <Segmented
        compact
        label="Sections avancées"
        options={advancedTabs.map((id) => ({ id, label: INSPECTOR_TAB_LABELS[id] }))}
        value={tab}
        onchange={(id) => inspector.setActiveTab(id)}
      />
    </div>
  {/if}

  <!-- E3 : le panneau est recréé à chaque changement d'onglet → fondu + léger glissement (120 ms). Remonte aussi le défilement à 0. -->
  {#key tab}
    <div
      class="panel-in min-h-0 flex-1 overflow-auto"
      role="tabpanel"
      id={panelDomId(ID_PREFIX, tab)}
      aria-labelledby={tabDomId(ID_PREFIX, navActive)}
      aria-label={empty === "ghost" ? "Aucun fichier sélectionné" : undefined}
      tabindex={empty === "ghost" || tab === "pistes" ? -1 : 0}
    >
      {#if empty === "ghost"}
        <!-- Aucune cible : vue fantôme de l'onglet courant, inerte et masquée aux lecteurs d'écran.
             L'unique invite (« Sélectionnez un fichier ») est dans l'en-tête. -->
        <div inert aria-hidden="true">
          {#if tab === "pistes"}<PistesTab ghost />
          {:else if tab === "infos"}<InfosTab ghost />
          {:else if tab === "detection"}<DetectionTab ghost />
          {:else if tab === "verification"}<VerificationTab ghost />
          {:else if tab === "chapitre"}<ChapitreTab ghost />
          {:else if tab === "commande"}<CommandeTab ghost />
          {:else if tab === "apercu"}<ApercuTab ghost />
          {:else if tab === "configuration"}<ConfigurationTab ghost />
          {/if}
        </div>
      {:else if empty === "loading"}
        <EmptyState title="Analyse en cours…" busy delay={200} />
      {:else if empty === "error"}
        <EmptyState title="Erreur lors de l'analyse" description="Ce fichier n'a pas pu être lu." />
      {:else if empty === "no-tracks"}
        <EmptyState title="Aucune piste détectée" />
      {:else if tab === "pistes"}
        <!-- PistesTab : cible, résumé du résultat (fichier terminé / en erreur) et placeholder multi inclus. -->
        <PistesTab />
      {:else if tab === "infos"}
        <InfosTab />
      {:else if tab === "detection"}
        <DetectionTab />
      {:else if tab === "verification"}
        <VerificationTab />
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
  /* Barre du haut : même fond, même hauteur et même filet que la barre de filtres du tableau (filets alignés de part et d'autre de la poignée). */
  .inspector-bar {
    box-sizing: border-box;
    height: var(--bar-h);
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
  }
  .adv-bar {
    flex-shrink: 0;
    padding: var(--sp-3) var(--sp-5);
    background: var(--color-content);
    border-bottom: 1px solid var(--color-border);
  }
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