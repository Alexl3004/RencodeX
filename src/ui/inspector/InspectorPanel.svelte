<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.
  Même plan de contenu que le tableau : pas de carte, seulement un filet de 1 px à gauche (voir routes/+page.svelte).

  Structure (fiche média, maquette 5) :
    TÊTE (InspectorHeader) : l'image et le titre sur le Résumé, un bandeau de 56 px sur les autres onglets ;
    ONGLETS écrits (Tabs) : Résumé, Pistes, Sortie, Vérification (fichier encodé), Détection (fichier analysé), Avancé ;
    puis le contenu, seul à défiler. Un onglet regroupe parfois plusieurs vues (Pistes + Sous-titres ; Avancé : cinq rubriques
    rangées par usage, voir #lib/inspector/advancedRubrics).
  Les ids d'onglet, le store, les raccourcis et `focusTab` sont inchangés : toute demande d'onglet
  (`inspector.setActiveTab`, compteur `navNonce`) ouvre l'onglet correspondant — lien, raccourci, palette, Ctrl+Tab,
  fin d'encodage. L'onglet Résumé ou Échap ramène au résumé (Échap rend le focus à l'onglet Résumé).
  Affichage selon le statut des fichiers ciblés (visibleInspectorTabs) : Vérification seulement si un fichier est terminé,
  Détection seulement si un fichier est analysé ; un onglet mémorisé masqué retombe sur Pistes sans toucher au store.
  Sans cible : les réglages des prochains fichiers. Fichier illisible : la cause et quoi faire, sans onglets. États vides (E1) : voir #lib/inspector/emptyStates.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { ChevronRight, Info, ListMusic } from "@lucide/svelte";
  import { Button, EmptyState, Tabs } from "#components/base";
  import { RUBRIC_TAB, rubricOf, type RubricId } from "#lib/inspector/advancedRubrics";
  import { rubricRows } from "#lib/inspector/advancedView.svelte";
  import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { cycleIndex, isEditableTarget } from "#lib/ui/focusZones";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { INSPECTOR_TAB_LABELS, isAdvancedTab, visibleInspectorTabs, type InspectorTab } from "#lib/inspector/inspectorModel";
  import { SECTION_LABELS, sectionOf, sectionTabs, tabToOpen, railSectionHidden, type InspectorSectionId } from "#lib/inspector/inspectorSections";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import InspectorSummary from "./InspectorSummary.svelte";
  import { inspectorPreview } from "#lib/stores/app/inspectorPreview.svelte";
  import InspectorHeader from "./InspectorHeader.svelte";
  import InspectorIdle from "./InspectorIdle.svelte";
  import PistesTab from "./PistesTab.svelte";
  import UnreadableFile from "./UnreadableFile.svelte";
  import AdvancedRubric from "./AdvancedRubric.svelte";
  import DetectionTab from "./DetectionTab.svelte";
  import SubtitlesTab from "./SubtitlesTab.svelte";
  import VerificationTab from "./VerificationTab.svelte";
  import ApercuTab from "./ApercuTab.svelte";

  const ID_PREFIX = "inspector";
  /** Préfixe des onglets écrits (Résumé et sections) : distinct de celui des vues qu'ils contiennent. */
  const TABS_PREFIX = "inspector-sec";

  // Fichiers ciblés (statut) → onglets visibles.
  const targetFiles = $derived.by(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is NonNullable<typeof f> => !!f);
  });
  const visibleTabs = $derived(visibleInspectorTabs(targetFiles, inspector.targets.length));
  /** Rubriques d'Avancé, rangées par usage, et les onglets qu'elles montrent (sans doublon, pour Ctrl+Tab). */
  const rubrics = $derived(rubricRows(targetFiles));
  const advancedTabs = $derived([...new Set(rubrics.map((r) => RUBRIC_TAB[r.id]))]);

  // « Avancé » : on revient à la dernière rubrique utilisée.
  let lastAdvanced = $state<InspectorTab>("configuration");

  // Onglet mémorisé masqué par le statut → repli sur Pistes (ou le premier visible), sans toucher au store.
  // « Analyse » fait partie de la rubrique « Fichier source ».
  const asked = $derived<InspectorTab>(inspector.activeTab === "analyse" ? "infos" : inspector.activeTab);
  const tab = $derived<InspectorTab>(visibleTabs.includes(asked) ? asked : visibleTabs.includes("pistes") ? "pistes" : visibleTabs[0]);
  const openId = $derived(sectionOf(tab));
  $effect(() => { if (isAdvancedTab(tab)) lastAdvanced = tab; });

  // ── Fiche ↔ détail ──────────────────────────────────────────────────────
  let detailOpen = $state(false);
  let seenNonce = inspector.navNonce;
  // Toute demande d'onglet (onglet, lien, raccourci, palette, Ctrl+Tab, fin d'encodage) ouvre le détail.
  $effect(() => {
    const n = inspector.navNonce;
    if (n === seenNonce) return;
    seenNonce = n;
    detailOpen = true;
  });

  let seenSummary = inspector.summaryNonce;
  // Fichier inspecté terminé : son bilan est sur le Résumé.
  $effect(() => {
    const n = inspector.summaryNonce;
    if (n === seenSummary) return;
    seenSummary = n;
    detailOpen = false;
  });

  // Bascule de section : fondu seulement si elle vient d'un clic (onglet, lien) ; jamais au clavier (raccourci, Ctrl+Tab,
  // palette), répété trop souvent pour être animé. Instant du dernier appui pointeur dans l'inspecteur (non réactif).
  let pointerAt = 0;
  const animateSwitch = $derived.by(() => {
    void inspector.navNonce;
    return performance.now() - pointerAt < 600;
  });

  async function closeDetail(restoreFocus = true) {
    detailOpen = false;
    if (!restoreFocus) return;
    await tick();
    // Le détail disparaît avec le focus : on le rend à l'onglet Résumé.
    document.getElementById(tabDomId(TABS_PREFIX, "resume"))?.focus();
  }

  // ── Onglets : Résumé ou une section (même chemin que les liens et raccourcis : `setActiveTab`) ──
  type TabId = "resume" | InspectorSectionId;
  const ORDER: readonly InspectorSectionId[] = ["pistes", "sortie", "verification", "detection", "avance"];
  const currentId = $derived<TabId>(detailOpen ? openId : "resume");
  // Vérification et Détection n'apparaissent que lorsqu'elles servent ; une section sans contenu est grisée.
  const tabItems = $derived([
    { id: "resume", label: "Résumé" },
    ...ORDER.filter((id) => !railSectionHidden(id, visibleTabs, targetFiles, detailOpen ? openId : null)).map((id) => {
      const off = !tabToOpen(id, visibleTabs, lastAdvanced);
      return {
        id, label: SECTION_LABELS[id], disabled: off,
        title: off ? `${SECTION_LABELS[id]} · indisponible pour cette sélection` : id === "pistes" ? withShortcut("Pistes", "file-expand") : undefined,
      };
    }),
  ]);
  function selectTab(id: string) {
    if (id === "resume") { void closeDetail(false); return; }
    const target = tabToOpen(id as InspectorSectionId, visibleTabs, lastAdvanced);
    if (target) inspector.setActiveTab(target);
  }

  // Détail qui fusionne plusieurs onglets (Pistes + Sous-titres) : activer un onglet (raccourci,
  // lien, Ctrl+Tab) fait défiler jusqu'à sa partie ; le premier onglet ramène en haut.
  $effect(() => {
    const t = tab;
    if (!detailOpen || isAdvancedTab(t)) return;
    void tick().then(() => {
      // Défilement du SEUL corps du détail (scrollIntoView ferait aussi glisser les ancêtres en overflow: hidden).
      const el = document.getElementById(panelDomId(ID_PREFIX, t)) ?? (t === "soustitres" ? asideEl?.querySelector<HTMLElement>('[data-track-head="subtitle"]') : null);
      const body = el?.closest<HTMLElement>(".insp-scroll");
      if (!el || !body) return;
      body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top;
    });
  });

  // Premier import : on cible le premier fichier au lieu de laisser la vue vide à côté d'une liste pleine.
  // Seulement à la transition « liste vide → liste remplie » : désélectionner ensuite reste possible sans qu'on resélectionne.
  let hadFiles = false;
  $effect(() => {
    const list = encoder.files;
    if (list.length > 0 && !hadFiles && inspector.targets.length === 0) inspector.setFocusedPath(list[0].path);
    hadFiles = list.length > 0;
  });

  // États vides (E1) : A aucune cible, B fichier en analyse / en erreur, C fichier sans piste.
  const monoFile = $derived(
    inspector.targets.length === 1 ? (encoder.files.find((f) => f.path === inspector.targets[0]) ?? null) : null,
  );
  const empty = $derived(inspectorEmpty(tab, inspector.targets.length, monoFile));
  /** État vide propre à un onglet d'un détail fusionné (ex. Pistes sans piste, mais Sous-titres affichable). */
  const emptyFor = (t: InspectorTab) => inspectorEmpty(t, inspector.targets.length, monoFile);
  /** Maquettes L2-18 à L2-20 : le Résumé d'un fichier en analyse, illisible ou sans piste est un état centré. */
  const summaryEmpty = $derived(inspectorEmpty("pistes", inspector.targets.length, monoFile));
  /** Fichier unique illisible : la cause et quoi faire remplacent les onglets. */
  const unreadable = $derived(!!monoFile && summaryEmpty === "error");
  /** Image en grand : sur le Résumé, aperçu affiché. Un seul lecteur à la fois (celui de la fiche détaillée s'il est ouvert). */
  const band = $derived((detailOpen && !unreadable) || !inspectorPreview.shown || !!ficheView.current || summaryEmpty === "no-tracks");
  /** Au moins un fichier à régler : la liste des pistes porte déjà « Rechercher… » (et « Ajouter… » pour un seul fichier). */
  const subtitlesInTracks = $derived(monoFile
    ? emptyFor("pistes") === null && !resultSummaryKind(monoFile)
    : encoder.files.some((f) => f.status === "ready" && inspector.targets.includes(f.path)));
  /** Onglets rendus dans le détail : tous ceux visibles de sa section, sauf « Avancé » (un seul, choisi par le sélecteur). */
  const shownTabs = $derived(isAdvancedTab(tab) ? [tab] : sectionTabs(openId, visibleTabs).filter((t) => t !== "soustitres" || !subtitlesInTracks));

  // « Avancé » en accordéon : cliquer la rubrique ouverte la referme ; une autre rubrique s'ouvre à sa place. Les deux choix locaux
  // (rubrique refermée, essai ouvert) ne valent que jusqu'à la prochaine demande d'onglet (`navNonce`), qui ouvre toujours sa rubrique.
  let closedAt = $state(-1);
  let sampleAt = $state(-1);
  const openRubric = $derived.by<RubricId | null>(() => {
    if (closedAt === inspector.navNonce) return null;
    if (tab === "configuration" && sampleAt === inspector.navNonce && rubrics.some((r) => r.id === "essai")) return "essai";
    return rubricOf(tab);
  });
  function toggleRubric(id: RubricId) {
    if (id === openRubric) { closedAt = inspector.navNonce; return; }
    inspector.setActiveTab(RUBRIC_TAB[id]);
    sampleAt = id === "essai" ? inspector.navNonce : -1;
  }

  // Ctrl+Tab / Ctrl+Maj+Tab : onglet suivant / précédent (ouvre le détail), seulement quand le focus est DANS l'inspecteur.
  // Échap dans le détail (hors champ, menu, modale) : retour à la fiche, AVANT que la page ne rende le focus à la table.
  let asideEl = $state<HTMLElement | null>(null);
  function onKeydown(e: KeyboardEvent) {
    if (!asideEl || !(e.target instanceof Node) || !asideEl.contains(e.target)) return;
    if (e.key === "Escape" && detailOpen && !isEditableTarget(e.target) && !document.querySelector('[role="menu"], [aria-modal="true"]')) {
      e.preventDefault();
      e.stopPropagation();
      void closeDetail();
      return;
    }
    if (e.key !== "Tab" || !e.ctrlKey || e.altKey) return;
    e.preventDefault();
    // Même ordre que les onglets à l'écran.
    const order = ORDER.flatMap((id) => (id === "avance" ? advancedTabs : visibleTabs.filter((t) => sectionOf(t) === id)));
    const next = order[cycleIndex(order.indexOf(tab), e.shiftKey ? -1 : 1, order.length)];
    inspector.setActiveTab(next);
  }
  $effect(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

{#snippet tabPanel(t: InspectorTab, rubric: RubricId | null = null)}
  {@const e = emptyFor(t)}
  <div class="sub" id={panelDomId(ID_PREFIX, t)} tabindex="-1" role="group" aria-label={rubrics.find((r) => r.id === rubric)?.label ?? INSPECTOR_TAB_LABELS[t]}>
    {#if shownTabs.length > 1 && t !== shownTabs[0] && (t !== "soustitres" || e)}
      <h3 class="sub-title">{INSPECTOR_TAB_LABELS[t]}</h3>
    {/if}
    {#if e === "loading"}
      <EmptyState title="Analyse en cours…" busy delay={200} />
    {:else if e === "error"}
      <!-- État bloquant : centré dans le panneau, avec la cause et quoi faire. -->
      {#if monoFile}<UnreadableFile file={monoFile} />{:else}<EmptyState variant="zone" title="Fichiers illisibles" description="Sélectionnez-en un pour voir la cause." />{/if}
    {:else if e === "no-tracks"}
      <EmptyState variant="zone" title="Aucune piste détectée"
        description="Le conteneur ne déclare ni vidéo ni audio. Vérifiez que le fichier est complet." />
    {:else if t === "pistes"}
      <PistesTab />
    {:else if t === "detection"}
      <DetectionTab />
    {:else if t === "soustitres"}
      <SubtitlesTab />
    {:else if t === "verification"}
      <VerificationTab />
    {:else if t === "apercu"}
      <ApercuTab />
    {:else if rubric}
      <AdvancedRubric id={rubric} />
    {/if}
  </div>
{/snippet}

<aside class="inspector-aside flex h-full min-h-0 shrink-0 flex-col overflow-hidden" data-tour="inspector" aria-label="Inspecteur" style:width="{inspector.width}px" bind:this={asideEl}
  onpointerdowncapture={() => (pointerAt = performance.now())}>
  <InspectorHeader files={targetFiles} {band} blank={monoFile && (summaryEmpty === "loading" || summaryEmpty === "error") ? summaryEmpty : null}
    onfiche={monoFile && !unreadable ? () => ficheView.open(monoFile.path, detailOpen ? tab : "resume") : undefined} />

  {#if empty === "ghost"}
    <!-- Aucune cible : les réglages qui s'appliqueront aux prochains fichiers. -->
    <div class="insp-scroll"><InspectorIdle /></div>
  {:else if unreadable && monoFile}
    <div class="insp-scroll"><UnreadableFile file={monoFile} pane /></div>
  {:else}
    <Tabs class="insp-tabs" label="Sections de l'inspecteur" idPrefix={TABS_PREFIX} tabs={tabItems} activeId={currentId} onChange={selectTab} />
    <div class="insp-scroll" role="tabpanel" id={panelDomId(TABS_PREFIX, currentId)} aria-labelledby={tabDomId(TABS_PREFIX, currentId)}>
      {#if !detailOpen}
        {#if summaryEmpty === "loading"}
          <p class="insp-wait" role="status">Lecture des pistes et recherche de l'œuvre. Le résumé s'affiche dès la fin de l'analyse.</p>
        {:else if summaryEmpty === "no-tracks"}
          <div class="sempty" role="status">
            <ListMusic class="sempty-i" aria-hidden="true" />
            <p class="sempty-t">Aucune piste détectée</p>
            <p class="sempty-d">Le conteneur ne déclare ni vidéo ni audio. Vérifiez que le téléchargement est complet.</p>
            <Button size="md" variant="secondary" onclick={() => inspector.setActiveTab("infos")}>
              <Info class="ico" aria-hidden="true" /> Voir les infos du fichier
            </Button>
          </div>
        {:else}
          <InspectorSummary files={targetFiles} detectionVisible={visibleTabs.includes("detection")} />
        {/if}
      {:else}
        {#key openId}
          <div class={["panel", animateSwitch && "panel-in"]}>
            {#if openId === "avance"}
              <!-- Avancé : accordéon, une rubrique ouverte à la fois ; chaque ligne fermée résume son contenu. -->
              <div class="adv" role="group" aria-label="Rubriques avancées">
                {#each rubrics as r (r.id)}
                  {@const open = r.id === openRubric}
                  <Button variant="ghost" class={["adv-row", open && "adv-row--open"].filter(Boolean).join(" ")} aria-expanded={open}
                    aria-controls={panelDomId(ID_PREFIX, RUBRIC_TAB[r.id])} onclick={() => toggleRubric(r.id)}>
                    <span class="adv-name">{r.label}</span>
                    <span class="adv-sum">{r.summary}</span>
                    <ChevronRight class="adv-chev" aria-hidden="true" />
                  </Button>
                  {#if open}{@render tabPanel(RUBRIC_TAB[r.id], r.id)}{/if}
                {/each}
              </div>
            {:else}
              {#each shownTabs as t (t)}{@render tabPanel(t)}{/each}
            {/if}
          </div>
        {/key}
      {/if}
    </div>
  {/if}
</aside>

<style>
  /* Conteneur de requêtes nommé « inspector » : les onglets adaptent leur grille à la largeur de l'INSPECTEUR
     (pas de la fenêtre) — ex. rapport de fin : 1 colonne sous 480 px. La largeur de l'aside est posée par le store. */
  .inspector-aside { container: inspector / inline-size; }
  /* Fond : même plan de contenu que le tableau (layer-0) — l'inspecteur prolonge la zone de travail, ce n'est pas une
     barre latérale. Les valeurs par défaut d'app.css (--inspector-bg, --sub-head-bg, --inspector-raise) s'appliquent
     telles quelles, comme dans la fiche détaillée. */
  .inspector-aside { background: var(--inspector-bg); }

  /* Onglets : barre de 40 px sur le plan des barres ; le premier libellé tombe à 16 px du bord, comme le contenu. */
  .inspector-aside :global(.tabs.insp-tabs) { flex: none; padding: 0 var(--sp-4); background: var(--bar-bg); }
  .inspector-aside :global(.insp-tabs .tab) { height: calc(var(--ctl-h-lg) - 1px); }
  /* Contenu : seul à défiler. */
  .insp-scroll { --empty-pad: var(--sp-6); flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
  .insp-scroll > :global(*) { flex-shrink: 0; }
  .insp-wait { margin: 0; padding: var(--sp-6); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  /* États vides du Résumé (maquettes L2-18 à L2-20) : centrés, icône 24 px, titre 13/600, explication, action éventuelle. */
  .sempty { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-3); padding: var(--sp-7) var(--sp-7); text-align: center; color: var(--color-subtext); }
  .sempty :global(.sempty-i) { width: 24px; height: 24px; color: var(--color-subtext); }
  .sempty-t { margin: var(--sp-3) 0 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .sempty-d { margin: 0 0 var(--sp-4); max-width: 18rem; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  /* Avancé : rubriques en accordéon. Ligne = nom, son résumé dessous, chevron à droite ; filet entre les lignes. */
  .adv { display: flex; flex-direction: column; }
  .adv :global(.adv-row) {
    display: grid; grid-template-columns: minmax(0, 1fr) 16px; align-items: center; column-gap: var(--sp-4);
    width: 100%; height: auto; padding: var(--sp-4) var(--sp-6);
    border-radius: 0; border-bottom: 1px solid var(--color-border); text-align: left; font-weight: 400;
  }
  .adv :global(.adv-row--open) { border-bottom-color: transparent; }
  .adv-name { font-size: var(--fs-sm); line-height: 1.42; font-weight: 600; color: var(--color-text); }
  .adv-sum { grid-row: 2; min-width: 0; line-height: 1.42; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .adv :global(.adv-chev) { grid-area: 1 / 2 / span 2; width: 16px; height: 16px; color: var(--color-subtext); transition: transform calc(120ms * var(--motion-scale, 1)) ease; }
  .adv :global(.adv-row--open .adv-chev) { transform: rotate(90deg); }
  /* Contenu : la dernière section laisse son filet à la rubrique. */
  .adv > .sub { border-bottom: 1px solid var(--color-border); }
  .adv > .sub > :global(:is(.csec, .df):last-child) { border-bottom: 0; }
  /* Partie d'un détail fusionné (ex. Sous-titres sous Pistes) : titre discret sous un filet, pas de carte. */
  .sub { outline: none; }
  .sub + .sub { border-top: 1px solid var(--color-border); }
  .sub-title { margin: 0; padding: var(--sp-5) var(--sp-5) var(--sp-2); font-size: var(--fs-caption); font-weight: 600; color: var(--color-subtext); }
  /* Bascule de section au clic : fondu seul, 120 ms (sections de même niveau : aucun déplacement qui suggérerait une
     pile). Pas de classe au clavier : affichage immédiat. */
  .panel-in { animation: motion-fade calc(0.12s * var(--motion-scale, 1)) ease-out both; }
</style>
