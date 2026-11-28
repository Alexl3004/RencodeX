<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.
  Même plan de contenu que le tableau : pas de carte, seulement un filet de 1 px à gauche (voir routes/+page.svelte).

  Structure (direction « Studio », « Résumé + détail ») :
    en-tête fixe de 40 px (InspectorHeader) · aperçu image (masquable) · progression pendant l'encodage ·
    RÉSUMÉ en lecture seule (InspectorSummary : aperçus par section, aucun lien vers les onglets) ;
    RAIL d'icônes à droite (InspectorRail) : Résumé, puis une icône par section ; un clic affiche la SECTION sur toute la hauteur, avec une barre de titre (sans « Retour ») puis l'onglet existant
    (Détection, Pistes + Sous-titres, Nom de sortie, Vérification, Avancé : Infos / Analyse / Chapitre / Commande / Configuration).
  Les ids d'onglet, le store, les raccourcis et `focusTab` sont inchangés : toute demande d'onglet
  (`inspector.setActiveTab`, compteur `navNonce`) ouvre le détail correspondant — lien, raccourci, palette, Ctrl+Tab,
  fin d'encodage. « Résumé » dans le rail ou Échap ramène au résumé (Échap rend le focus à « Résumé » dans le rail).
  Affichage selon le statut des fichiers ciblés (visibleInspectorTabs) : Vérification seulement si un fichier est terminé,
  Détection seulement si un fichier est analysé ; un onglet mémorisé masqué retombe sur Pistes sans toucher au store.
  Sans cible : un seul message centré. États vides (E1) : voir #lib/inspector/emptyStates.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { ChevronRight, CircleX, Info, ListMusic } from "@lucide/svelte";
  import Loader from "#components/Loader.svelte";
  import { Button, EmptyState } from "#components/base";
  import { advancedSummary } from "#lib/inspector/advancedSummary";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { inspectorHeader } from "#lib/inspector/headerModel";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { cycleIndex, isEditableTarget } from "#lib/ui/focusZones";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { INSPECTOR_TAB_LABELS, isAdvancedTab, visibleInspectorTabs, type InspectorTab } from "#lib/inspector/inspectorModel";
  import { SECTION_LABELS, sectionOf, sectionTabs, tabToOpen, railSectionHidden, type InspectorSectionId } from "#lib/inspector/inspectorSections";
  import InspectorRail, { type RailId } from "./InspectorRail.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { panelDomId } from "#lib/ui/tabsModel";
  import InspectorSummary from "./InspectorSummary.svelte";
  import InspectorPlayer from "#components/player/InspectorPlayer.svelte";
  import EncodingProgress from "./EncodingProgress.svelte";
  import { inspectorPreview } from "#lib/stores/app/inspectorPreview.svelte";
  import InspectorHeader from "./InspectorHeader.svelte";
  import InspectorIdle from "./InspectorIdle.svelte";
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
  let seenNonce = inspector.navNonce;
  // Toute demande d'onglet (rail, lien, raccourci, palette, Ctrl+Tab, fin d'encodage) ouvre le détail.
  $effect(() => {
    const n = inspector.navNonce;
    if (n === seenNonce) return;
    seenNonce = n;
    detailOpen = true;
  });

  // Bascule de section : fondu seulement si elle vient d'un clic (rail, lien) ; jamais au clavier (raccourci, Ctrl+Tab,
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
    // Le détail disparaît avec le focus : on le rend à « Résumé » dans le rail.
    asideEl?.querySelector<HTMLElement>('.irail [aria-label="Résumé"]')?.focus();
  }

  // ── Rail : Résumé ou une section (même chemin que les liens et raccourcis : `setActiveTab`) ──
  const railActive = $derived<RailId>(detailOpen ? openId : "resume");
  function railReason(id: InspectorSectionId): string | null {
    if (tabToOpen(id, visibleTabs, lastAdvanced)) return null;
    if (id === "verification") return "disponible une fois le fichier encodé";
    if (id === "detection") return "disponible après l'analyse du fichier";
    return "indisponible pour cette sélection";
  }
  // Divulgation progressive : Détection en cas de doute, Vérification une fois le fichier encodé.
  const railHidden = (id: InspectorSectionId) => railSectionHidden(id, visibleTabs, targetFiles, detailOpen ? openId : null);
  function railSelect(id: RailId) {
    if (id === "resume") { void closeDetail(false); return; }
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
  /** Maquettes L2-18 à L2-20 : le Résumé d'un fichier en analyse, illisible ou sans piste est un état centré. */
  const summaryEmpty = $derived(inspectorEmpty("pistes", inspector.targets.length, monoFile));
  /** Onglets rendus dans le détail : tous ceux visibles de sa section, sauf « Avancé » (un seul, choisi par le sélecteur). */
  const shownTabs = $derived(isAdvancedTab(tab) ? [tab] : sectionTabs(openId, visibleTabs));

  // « Avancé » en accordéon : cliquer la rubrique ouverte la referme ; une autre rubrique s'ouvre à sa place.
  let advCollapsed = $state(false);
  function toggleAdvanced(t: InspectorTab) {
    if (t === tab) { advCollapsed = !advCollapsed; return; }
    advCollapsed = false;
    inspector.setActiveTab(t);
  }
  // Résumé d'une ligne de chaque rubrique (lecture seule, valeurs déjà calculées ailleurs).
  const advInput = $derived.by(() => {
    const f = monoFile;
    const s = encoder.settingsFor(f?.preset_id);
    return {
      file: f, targetCount: inspector.targets.length,
      profileLabel: f ? PROFILE_LABELS[detectProfileKey(f)] : undefined,
      presetLabel: f ? filePresetCell(encoder.filePresetState(f), globalPresetLabel, null).text : globalPresetLabel,
      outputDir: f ? effectiveOutputDir(f, encoder.outputDir) || undefined : undefined,
      videoMode: s.videoMode, videoCodec: s.videoCodec, preset: s.preset, crf: s.crf,
    };
  });
  const advSummary = (t: InspectorTab) => advancedSummary(t, advInput);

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

{#snippet tabPanel(t: InspectorTab)}
  {@const e = emptyFor(t)}
  <div class="sub" id={panelDomId(ID_PREFIX, t)} tabindex="-1" role="group" aria-label={INSPECTOR_TAB_LABELS[t]}>
    {#if shownTabs.length > 1 && t !== shownTabs[0] && (t !== "soustitres" || e)}
      <h3 class="sub-title">{INSPECTOR_TAB_LABELS[t]}</h3>
    {/if}
    {#if e === "loading"}
      <EmptyState title="Analyse en cours…" busy delay={200} />
    {:else if e === "error"}
      <!-- États bloquants : centrés dans le panneau, avec la cause (erreur FFprobe si connue) plutôt qu'une ligne en haut. -->
      <EmptyState variant="zone" title="Erreur lors de l'analyse"
        description={monoFile?.error_msg ? `Ce fichier n'a pas pu être lu : ${monoFile.error_msg}` : "Ce fichier n'a pas pu être lu."} />
    {:else if e === "no-tracks"}
      <EmptyState variant="zone" title="Aucune piste détectée"
        description="Le conteneur ne déclare ni vidéo ni audio. Vérifiez que le fichier est complet." />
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
{/snippet}

<aside class="inspector-aside flex h-full min-h-0 shrink-0 flex-col overflow-hidden" aria-label="Inspecteur" style:width="{inspector.width}px" bind:this={asideEl}
  onpointerdowncapture={() => (pointerAt = performance.now())}>
  <InspectorHeader model={header} ghost={header.kind === "ghost"} path={headerFile?.path ?? null}
    onfiche={headerFile ? () => ficheView.open(headerFile.path, detailOpen ? tab : "resume") : undefined} />

  <div class="insp-body">
  <div class="insp-main">

  {#if empty === "ghost"}
    <!-- Aucune cible : bande « Résumé » puis les réglages qui s'appliqueront (maquette L1-01). -->
    <div class="detail-bar"><h2 class="detail-title">Résumé</h2></div>
    <InspectorIdle />
  {:else}
    <!-- Bande de section (32 px, --head-bg) : prolonge l'en-tête de colonnes du tableau, en face ; nomme la vue affichée. -->
    <div class="detail-bar">
      <!-- Maquette L2-06 : « Pistes › Sous-titres » quand la partie Sous-titres est demandée. -->
      <h2 class="detail-title">{detailOpen ? (tab === "soustitres" ? `${SECTION_LABELS[openId]} › Sous-titres` : SECTION_LABELS[openId]) : "Résumé"}</h2>
    </div>
    <!-- Encodage en cours (fichier unique) : visible sur la fiche comme dans le détail. -->
    {#if monoFile?.status === "encoding"}<EncodingProgress file={monoFile} />{/if}

    {#if !detailOpen}
      <!-- Résumé : aperçu (masquable) puis les aperçus en lecture seule. -->
      <div class="summary-scroll">
        <!-- Un seul lecteur à la fois : celui de la fiche détaillée quand elle est ouverte. -->
        {#if monoFile && inspectorPreview.shown && !ficheView.current && !summaryEmpty}<InspectorPlayer file={monoFile} />{/if}
        {#if summaryEmpty === "loading" || summaryEmpty === "error" || summaryEmpty === "no-tracks"}
          <div class="sempty" role="status">
            {#if summaryEmpty === "loading"}
              <Loader size={24} />
              <p class="sempty-t">Analyse en cours…</p>
              <p class="sempty-d">Lecture des pistes, du conteneur et recherche de l'œuvre sur TMDB.</p>
            {:else if summaryEmpty === "error"}
              <CircleX class="sempty-i sempty-i--danger" aria-hidden="true" />
              <p class="sempty-t">Erreur lors de l'analyse</p>
              <p class="sempty-d">{monoFile?.error_msg ? `Ce fichier n'a pas pu être lu : ${monoFile.error_msg}` : "Ce fichier n'a pas pu être lu."}</p>
            {:else}
              <ListMusic class="sempty-i" aria-hidden="true" />
              <p class="sempty-t">Aucune piste détectée</p>
              <p class="sempty-d">Le conteneur ne déclare ni vidéo ni audio. Vérifiez que le téléchargement est complet.</p>
              <Button size="md" variant="secondary" onclick={() => inspector.setActiveTab("infos")}>
                <Info class="ico" aria-hidden="true" /> Voir les infos du fichier
              </Button>
            {/if}
          </div>
        {:else}
          <InspectorSummary files={targetFiles} detectionVisible={visibleTabs.includes("detection")} />
        {/if}
      </div>
    {:else}
      <!-- Section : toute la hauteur ; « Résumé » dans le rail (ou Échap) ramène à la fiche. -->
      <section class="detail" aria-label={SECTION_LABELS[openId]}>
        <div class="detail-body">
          {#key openId}
            <div class={["panel", animateSwitch && "panel-in"]}>
              {#if openId === "avance" && advancedTabs.length > 1}
                <!-- Avancé : accordéon, une rubrique ouverte à la fois ; chaque ligne fermée résume son contenu. -->
                <div class="adv" role="group" aria-label="Rubriques avancées">
                  {#each advancedTabs as t (t)}
                    {@const open = t === tab && !advCollapsed}
                    <Button variant="ghost" class={["adv-row", open && "adv-row--open"].filter(Boolean).join(" ")} aria-expanded={open}
                      aria-controls={panelDomId(ID_PREFIX, t)} onclick={() => toggleAdvanced(t)}>
                      <span class="adv-name">{INSPECTOR_TAB_LABELS[t]}</span>
                      <span class="adv-sum">{advSummary(t)}</span>
                      <ChevronRight class="adv-chev" aria-hidden="true" />
                    </Button>
                    {#if open}{@render tabPanel(t)}{/if}
                  {/each}
                </div>
              {:else}
                {#each shownTabs as t (t)}{@render tabPanel(t)}{/each}
              {/if}
            </div>
          {/key}
        </div>
      </section>
    {/if}
  {/if}
  </div>
  <InspectorRail active={railActive} disabledReason={railReason} hidden={railHidden} onselect={railSelect} inert={empty === "ghost"} />
  </div>
</aside>

<style>
  /* Conteneur de requêtes nommé « inspector » : les onglets adaptent leur grille à la largeur de l'INSPECTEUR
     (pas de la fenêtre) — ex. onglet Infos : 1 colonne sous 480 px. La largeur de l'aside est posée par le store. */
  .inspector-aside { container: inspector / inline-size; }
  /* Fond : même plan de contenu que le tableau (layer-0) — l'inspecteur prolonge la zone de travail, ce n'est pas une
     barre latérale. Les valeurs par défaut d'app.css (--inspector-bg, --sub-head-bg, --inspector-raise) s'appliquent
     telles quelles, comme dans la fiche détaillée. */
  .inspector-aside { background: var(--inspector-bg); }

  /* Fiche : seule à défiler (aperçu compris). */
  .summary-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
  /* États vides du Résumé (maquettes L2-18 à L2-20) : centrés, icône 24 px, titre 13/600, explication, action éventuelle. */
  .sempty { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-3); padding: var(--sp-7) var(--sp-7); text-align: center; color: var(--color-subtext); }
  .sempty :global(.sempty-i) { width: 24px; height: 24px; color: var(--color-subtext); }
  .sempty :global(.sempty-i--danger) { color: var(--color-danger); }
  .sempty-t { margin: var(--sp-3) 0 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .sempty-d { margin: 0 0 var(--sp-4); max-width: 18rem; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  /* Détail : barre de tête fixe, corps seul à défiler. */
  .detail { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  /* Corps : contenu (fiche ou section) à gauche, rail d'icônes à droite, sur toute la hauteur sous l'en-tête. */
  .insp-body { flex: 1 1 0; min-height: 0; display: flex; }
  .insp-main { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  /* Bande de section : même bandeau que l'en-tête de colonnes du tableau (hauteur, fond, filet, libellé discret),
     pour que la ligne se prolonge de part et d'autre du séparateur. */
  .detail-bar {
    flex: none; display: flex; align-items: center; gap: var(--sp-4);
    /* content-box : 32 px + filet, exactement comme l'en-tête de colonnes (.chead 32 px + filet de .chead-wrap). */
    box-sizing: content-box; height: var(--head-h); padding: 0 var(--sp-6);
    background: var(--head-bg);
    border-bottom: 1px solid var(--head-line);
  }
  .detail-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-caption); font-weight: 400; color: var(--color-subtext); }
  .detail-body { flex: 1 1 0; min-height: 0; overflow-y: auto; }

  /* Avancé : rubriques en accordéon. Ligne = nom (largeur fixe, aligné) · résumé estompé · chevron ; filet entre les lignes. */
  .adv { display: flex; flex-direction: column; }
  .adv :global(.adv-row) {
    display: grid; grid-template-columns: 7rem minmax(0, 1fr) 16px; align-items: center; column-gap: var(--sp-4);
    width: 100%; height: auto; min-height: var(--ctl-h-lg); padding: 0 var(--sp-6);
    border-radius: 0; border-bottom: 1px solid var(--color-border); text-align: left; font-weight: 400;
  }
  .adv :global(.adv-row--open) { border-bottom-color: transparent; }
  .adv-name { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .adv-sum { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .adv :global(.adv-chev) { width: 16px; height: 16px; color: var(--color-subtext); transition: transform calc(120ms * var(--motion-scale, 1)) ease; }
  .adv :global(.adv-row--open .adv-chev) { transform: rotate(90deg); }
  .adv > .sub { border-bottom: 1px solid var(--color-border); }
  /* Partie d'un détail fusionné (ex. Sous-titres sous Pistes) : titre discret sous un filet, pas de carte. */
  .sub { outline: none; }
  .sub + .sub { border-top: 1px solid var(--color-border); }
  .sub-title { margin: 0; padding: var(--sp-5) var(--sp-5) var(--sp-2); font-size: var(--fs-caption); font-weight: 600; color: var(--color-subtext); }
  /* Bascule de section au clic : fondu seul, 120 ms (sections de même niveau : aucun déplacement qui suggérerait une
     pile). Pas de classe au clavier : affichage immédiat. */
  .panel-in { animation: motion-fade calc(0.12s * var(--motion-scale, 1)) ease-out both; }
</style>
