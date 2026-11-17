<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.
  Même plan de contenu que le tableau : pas de carte, seulement un filet de 1 px à gauche (voir routes/+page.svelte).

  Structure (direction « Studio », « Résumé + détail ») :
    en-tête fixe de 40 px (InspectorHeader) · aperçu image (masquable) · progression pendant l'encodage ·
    FICHE résumée (InspectorSummary : une propriété par ligne, préréglage choisi dans sa ligne) ;
    RAIL d'icônes à droite (InspectorRail) : Résumé, puis une icône par section ; un clic (ou une propriété de la fiche)
    affiche la SECTION sur toute la hauteur, avec une barre de titre (sans « Retour ») puis l'onglet existant
    (Détection, Pistes + Sous-titres, Nom de sortie, Vérification, Avancé : Infos / Analyse / Chapitre / Commande / Configuration).
  Les ids d'onglet, le store, les raccourcis et `focusTab` sont inchangés : toute demande d'onglet
  (`inspector.setActiveTab`, compteur `navNonce`) ouvre le détail correspondant — lien, raccourci, palette, Ctrl+Tab,
  fin d'encodage. « Résumé » dans le rail ou Échap ramène à la fiche (Échap rend le focus à la propriété cliquée).
  Affichage selon le statut des fichiers ciblés (visibleInspectorTabs) : Vérification seulement si un fichier est terminé,
  Détection seulement si un fichier est analysé ; un onglet mémorisé masqué retombe sur Pistes sans toucher au store.
  Sans cible : un seul message centré. États vides (E1) : voir #lib/inspector/emptyStates.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { EmptyState, Segmented } from "#components/base";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { inspectorHeader } from "#lib/inspector/headerModel";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { cycleIndex, isEditableTarget } from "#lib/ui/focusZones";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { INSPECTOR_TAB_LABELS, isAdvancedTab, visibleInspectorTabs, type InspectorTab } from "#lib/inspector/inspectorModel";
  import { SECTION_LABELS, sectionOf, sectionTabs, tabToOpen, type InspectorSectionId } from "#lib/inspector/inspectorSections";
  import InspectorRail, { type RailId } from "./InspectorRail.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { panelDomId } from "#lib/ui/tabsModel";
  import InspectorSummary from "./InspectorSummary.svelte";
  import InspectorPlayer from "#components/player/InspectorPlayer.svelte";
  import EncodingProgress from "./EncodingProgress.svelte";
  import { inspectorPreview } from "#lib/stores/app/inspectorPreview.svelte";
  import InspectorHeader from "./InspectorHeader.svelte";
  import PistesTab from "./PistesTab.svelte";
  import InfosTab from "./InfosTab.svelte";
  import DetectionTab from "./DetectionTab.svelte";
  import SubtitlesTab from "./SubtitlesTab.svelte";
  import VerificationTab from "./VerificationTab.svelte";
  import ChapitreTab from "./ChapitreTab.svelte";
  import AnalyseTab from "./AnalyseTab.svelte";
  import CommandeTab from "./CommandeTab.svelte";
  import ApercuTab from "./ApercuTab.svelte";
  import ConfigurationTab from "./ConfigurationTab.svelte";

  const ID_PREFIX = "inspector";

  // Fichiers ciblés (statut) → onglets visibles.
  const targetFiles = $derived.by(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is NonNullable<typeof f> => !!f);
  });
  // Libellé du préréglage global (repli de filePresetCell quand le fichier n'a pas le sien) : même règle que l'onglet Infos.
  const globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  // En-tête fixe : décidé par headerModel (pur) à partir des seuls fichiers résolus.
  const header = $derived(
    inspectorHeader(
      targetFiles.map((f) => ({
        filename: f.filename, kindLabel: PROFILE_LABELS[detectProfileKey(f)], sizeMb: f.size_mb, durationSecs: f.duration_secs,
        presetLabel: filePresetCell(encoder.filePresetState(f), globalPresetLabel, null).text,
      })),
    ),
  );
  // Fichier unique : chemin pour les actions rapides de l'en-tête.
  const headerFile = $derived(header.kind === "single" ? (targetFiles[0] ?? null) : null);

  const visibleTabs = $derived(visibleInspectorTabs(targetFiles, inspector.targets.length));
  const advancedTabs = $derived(visibleTabs.filter(isAdvancedTab));

  // « Avancé » : on revient au dernier sous-onglet utilisé.
  let lastAdvanced = $state<InspectorTab>("infos");

  // Onglet mémorisé masqué par le statut → repli sur Pistes (ou le premier visible), sans toucher au store.
  const tab = $derived<InspectorTab>(
    visibleTabs.includes(inspector.activeTab) ? inspector.activeTab : visibleTabs.includes("pistes") ? "pistes" : visibleTabs[0],
  );
  const openId = $derived(sectionOf(tab));
  $effect(() => { if (isAdvancedTab(tab)) lastAdvanced = tab; });

  // ── Fiche ↔ détail ──────────────────────────────────────────────────────
  let detailOpen = $state(false);
  /** Propriété de la fiche qui a ouvert le détail : elle reprend le focus au retour. */
  let returnRow: string | null = null;
  let seenNonce = inspector.navNonce;
  // Toute demande d'onglet (clic sur la fiche, lien, raccourci, palette, Ctrl+Tab, fin d'encodage) ouvre le détail.
  $effect(() => {
    const n = inspector.navNonce;
    if (n === seenNonce) return;
    seenNonce = n;
    detailOpen = true;
  });

  function openDetail(t: InspectorTab, rowId: string) {
    returnRow = rowId;
    const target = isAdvancedTab(t) ? tabToOpen("avance", visibleTabs, lastAdvanced) : t;
    if (target) inspector.setActiveTab(target);
  }
  async function closeDetail(restoreFocus = true) {
    detailOpen = false;
    const row = returnRow;
    returnRow = null;
    if (!restoreFocus) return;
    await tick();
    if (row) asideEl?.querySelector<HTMLElement>(`[data-summary-row="${row}"]`)?.focus();
  }

  // ── Rail : Résumé ou une section (même chemin que les liens et raccourcis : `setActiveTab`) ──
  const railActive = $derived<RailId>(detailOpen ? openId : "resume");
  function railReason(id: InspectorSectionId): string | null {
    if (tabToOpen(id, visibleTabs, lastAdvanced)) return null;
    if (id === "verification") return "disponible une fois le fichier encodé";
    if (id === "detection") return "disponible après l'analyse du fichier";
    return "indisponible pour cette sélection";
  }
  function railSelect(id: RailId) {
    if (id === "resume") { void closeDetail(false); return; }
    returnRow = null;
    const target = tabToOpen(id, visibleTabs, lastAdvanced);
    if (target) inspector.setActiveTab(target);
  }

  // Détail qui fusionne plusieurs onglets (Pistes + Sous-titres) : activer un onglet (raccourci,
  // lien, Ctrl+Tab) fait défiler jusqu'à sa partie ; le premier onglet ramène en haut.
  $effect(() => {
    const t = tab;
    if (!detailOpen || isAdvancedTab(t)) return;
    void tick().then(() => {
      // Défilement du SEUL corps du détail (scrollIntoView ferait aussi glisser les ancêtres en overflow: hidden).
      const el = document.getElementById(panelDomId(ID_PREFIX, t));
      const body = el?.closest<HTMLElement>(".detail-body");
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
  /** Onglets rendus dans le détail : tous ceux visibles de sa section, sauf « Avancé » (un seul, choisi par le sélecteur). */
  const shownTabs = $derived(isAdvancedTab(tab) ? [tab] : sectionTabs(openId, visibleTabs));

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
    const next = visibleTabs[cycleIndex(visibleTabs.indexOf(tab), e.shiftKey ? -1 : 1, visibleTabs.length)];
    inspector.setActiveTab(next);
  }
  $effect(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

<aside class="inspector-aside flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-content" aria-label="Inspecteur" style:width="{inspector.width}px" bind:this={asideEl}>
  <InspectorHeader model={header} ghost={header.kind === "ghost"} path={headerFile?.path ?? null}
    onfiche={headerFile ? () => ficheView.open(headerFile.path, detailOpen ? tab : "resume") : undefined} />

  <div class="insp-body">
  <div class="insp-main">

  {#if empty === "ghost"}
    <!-- Aucune cible : un seul message centré, qui répond à l'état vide du tableau. -->
    <div class="insp-empty" role="status">
      <p class="insp-empty-title">Aucun fichier sélectionné</p>
      <p class="insp-empty-hint">
        {encoder.files.length === 0
          ? "Les pistes, le nom de sortie et les réglages du fichier s'afficheront ici."
          : "Sélectionnez une ligne de la liste pour voir ses pistes et ses réglages."}
      </p>
    </div>
  {:else}
    <!-- Encodage en cours (fichier unique) : visible sur la fiche comme dans le détail. -->
    {#if monoFile?.status === "encoding"}<EncodingProgress file={monoFile} />{/if}

    {#if !detailOpen}
      <!-- Fiche : aperçu (masquable) puis une propriété par ligne. -->
      <div class="summary-scroll">
        <!-- Un seul lecteur à la fois : celui de la fiche détaillée quand elle est ouverte. -->
        {#if monoFile && inspectorPreview.shown && !ficheView.current}<InspectorPlayer file={monoFile} />{/if}
        <InspectorSummary files={targetFiles} detectionVisible={visibleTabs.includes("detection")} onopen={openDetail} />
      </div>
    {:else}
      <!-- Section : toute la hauteur ; « Résumé » dans le rail (ou Échap) ramène à la fiche. -->
      <section class="detail" aria-label={SECTION_LABELS[openId]}>
        <div class="detail-bar">
          <h2 class="detail-title">{SECTION_LABELS[openId]}</h2>
        </div>
        <div class="detail-body">
          {#key openId}
            <div class="panel-in">
              {#if openId === "avance" && advancedTabs.length > 1}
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
              {#each shownTabs as t (t)}
                {@const e = emptyFor(t)}
                <div class="sub" id={panelDomId(ID_PREFIX, t)} tabindex="-1" role="group" aria-label={INSPECTOR_TAB_LABELS[t]}>
                  {#if shownTabs.length > 1 && t !== shownTabs[0] && (t !== "soustitres" || e)}
                    <h3 class="sub-title">{INSPECTOR_TAB_LABELS[t]}</h3>
                  {/if}
                  {#if e === "loading"}
                    <EmptyState title="Analyse en cours…" busy delay={200} />
                  {:else if e === "error"}
                    <EmptyState title="Erreur lors de l'analyse" description="Ce fichier n'a pas pu être lu." />
                  {:else if e === "no-tracks"}
                    <EmptyState title="Aucune piste détectée" />
                  {:else if t === "pistes"}
                    <PistesTab />
                  {:else if t === "infos"}
                    <InfosTab />
                  {:else if t === "detection"}
                    <DetectionTab />
                  {:else if t === "soustitres"}
                    <SubtitlesTab />
                  {:else if t === "verification"}
                    <VerificationTab />
                  {:else if t === "analyse"}
                    <AnalyseTab />
                  {:else if t === "chapitre"}
                    <ChapitreTab />
                  {:else if t === "commande"}
                    <CommandeTab />
                  {:else if t === "apercu"}
                    <ApercuTab />
                  {:else if t === "configuration"}
                    <ConfigurationTab />
                  {/if}
                </div>
              {/each}
            </div>
          {/key}
        </div>
      </section>
    {/if}
  {/if}
  </div>
  <InspectorRail active={railActive} disabledReason={railReason} onselect={railSelect} inert={empty === "ghost"} />
  </div>
</aside>

<style>
  /* Conteneur de requêtes nommé « inspector » : les onglets adaptent leur grille à la largeur de l'INSPECTEUR
     (pas de la fenêtre) — ex. onglet Infos : 1 colonne sous 480 px. La largeur de l'aside est posée par le store. */
  .inspector-aside { container: inspector / inline-size; }
  /* Aucune cible : message centré (centre optique, un peu au-dessus du milieu), même grammaire que le vide du tableau. */
  .insp-empty {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    min-height: 100%;
    padding: var(--sp-7) var(--sp-6) calc(var(--sp-7) * 2);
    text-align: center;
  }
  .insp-empty-title { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-subtext); }
  .insp-empty-hint { margin: 0; max-width: 280px; font-size: var(--fs-caption); line-height: 1.5; color: var(--color-subtext); }

  /* Fiche : seule à défiler (aperçu compris). */
  .summary-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; }

  /* Détail : barre de tête fixe, corps seul à défiler. */
  .detail { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; animation: detail-in calc(0.12s * var(--motion-scale, 1)) var(--ease) both; }
  @keyframes detail-in {
    from { opacity: 0; transform: translateX(8px); }
    to   { opacity: 1; transform: none; }
  }
  :global(html[data-motion="reduced"]) .detail { animation-name: motion-fade; }
  /* Corps : contenu (fiche ou section) à gauche, rail d'icônes à droite, sur toute la hauteur sous l'en-tête. */
  .insp-body { flex: 1 1 0; min-height: 0; display: flex; }
  .insp-main { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .detail-bar {
    flex: none; display: flex; align-items: center; gap: var(--sp-4);
    height: var(--head-h); padding: 0 var(--sp-5);
    border-bottom: 1px solid var(--color-border);
  }
  .detail-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .detail-body { flex: 1 1 0; min-height: 0; overflow-y: auto; }

  .adv-bar {
    position: sticky; top: 0; z-index: 1;
    padding: var(--sp-3) var(--sp-5);
    background: var(--color-layer-0);
    border-bottom: 1px solid var(--row-line);
  }
  /* Partie d'un détail fusionné (ex. Sous-titres sous Pistes) : titre discret sous un filet, pas de carte. */
  .sub { outline: none; }
  .sub + .sub { border-top: 1px solid var(--color-border); }
  .sub-title { margin: 0; padding: var(--sp-5) var(--sp-5) var(--sp-2); font-size: var(--fs-caption); font-weight: 600; color: var(--color-subtext); }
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
