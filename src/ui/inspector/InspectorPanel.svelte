<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.
  Même plan de contenu que le tableau : pas de carte, seulement un filet de 1 px à gauche (voir routes/+page.svelte).

  Structure (direction « Studio ») : en-tête fixe de 40 px (InspectorHeader : nom du fichier ou « N fichiers
  sélectionnés ») · SECTIONS empilées en accordéon (InspectorSection, une seule ouverte, seule à défiler) · barre d'actions.
  Sections (#lib/inspector/inspectorSections) : Infos (+ Détection) · Pistes (+ Sous-titres) · Sortie (Nom de sortie) ·
  Vérification · Avancé (Chapitre, Commande, Configuration, sélecteur compact en tête de section).
  Les ids d'onglet, le store, les raccourcis et `focusTab` restent ceux des 9 onglets : la section ouverte est celle qui
  contient l'onglet actif, et chaque onglet garde son conteneur `panelDomId` (focus, défilement vers la sous-partie).
  Affichage selon le statut des fichiers ciblés (visibleInspectorTabs) : Vérification seulement si un fichier est terminé,
  Détection seulement si un fichier est analysé. Si l'onglet mémorisé disparaît (ex. Vérification sur un fichier en file),
  le panneau affiche Pistes sans écraser la mémoire du store : l'onglet revient avec un fichier terminé.
  Sans cible : un seul message centré à la place des sections.
  Tous réels : Pistes (PistesTab — B2b-3a/3b), Infos, Vérification, Commande, Nom de sortie (B1), Chapitre et Configuration
  (B3 ; mono et multi, C). États vides (E1) : voir #lib/inspector/emptyStates.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { EmptyState, Segmented, Select } from "#components/base";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { inspectorHeader } from "#lib/inspector/headerModel";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { cycleIndex } from "#lib/ui/focusZones";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { INSPECTOR_TAB_LABELS, isAdvancedTab, visibleInspectorTabs, type InspectorTab } from "#lib/inspector/inspectorModel";
  import {
    INSPECTOR_SECTIONS, SECTION_LABELS, sectionOf, sectionSummary, sectionTabs, tabToOpen, type InspectorSectionId,
  } from "#lib/inspector/inspectorSections";
  import { panelDomId } from "#lib/ui/tabsModel";
  import InspectorSection from "./InspectorSection.svelte";
  import InspectorPreview from "./InspectorPreview.svelte";
  import EncodingProgress from "./EncodingProgress.svelte";
  import { inspectorPreview } from "#lib/stores/app/inspectorPreview.svelte";
  import { Button } from "#components/base";
  import InspectorHeader from "./InspectorHeader.svelte";
  import PistesTab from "./PistesTab.svelte";
  import InfosTab from "./InfosTab.svelte";
  import DetectionTab from "./DetectionTab.svelte";
  import SubtitlesTab from "./SubtitlesTab.svelte";
  import VerificationTab from "./VerificationTab.svelte";
  import ChapitreTab from "./ChapitreTab.svelte";
  import CommandeTab from "./CommandeTab.svelte";
  import ApercuTab from "./ApercuTab.svelte";
  import ConfigurationTab from "./ConfigurationTab.svelte";

  const ID_PREFIX = "inspector";

  // Fichiers ciblés (statut) → onglets visibles. Sans cible : tous, en vue fantôme.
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
  // Barre d'actions fixe (mono) : sélecteur de préréglage du fichier (même écriture que l'onglet Configuration :
  // `encoder.setFilePreset`), « Voir la commande » → Commande.
  const DEFAULT_PRESET = "";
  const allPresets = $derived(encoder.allEncodePresets());
  const actionPresetState = $derived(headerFile ? encoder.filePresetState(headerFile) : null);
  const actionPresetValue = $derived(actionPresetState?.kind === "preset" ? actionPresetState.preset.id : DEFAULT_PRESET);
  const actionPresetLocked = $derived(!headerFile || encoder.encoding || !encoder.canSetFilePreset(headerFile));
  const actionPresetTitle = $derived(
    actionPresetLocked && encoder.encoding ? "Indisponible pendant un encodage"
      : actionPresetValue === DEFAULT_PRESET ? `Par défaut (${globalPresetLabel})`
      : (allPresets.find((p) => p.id === actionPresetValue)?.label ?? ""),
  );
  function onActionPreset(v: string) {
    if (!headerFile || actionPresetLocked) return;
    const id = v === DEFAULT_PRESET ? null : v;
    encoder.setFilePreset([headerFile.path], id);
    const label = id ? (allPresets.find((p) => p.id === id)?.label ?? id) : null;
    encoder.log(label ? `Préréglage « ${label} » appliqué` : "Réglages globaux rétablis", "success");
  }
  const visibleTabs = $derived(visibleInspectorTabs(targetFiles, inspector.targets.length));
  const advancedTabs = $derived(visibleTabs.filter(isAdvancedTab));

  // Section « Avancé » : on revient au dernier sous-onglet utilisé.
  let lastAdvanced = $state<InspectorTab>("configuration");

  /** Ouvre une section : active son premier onglet visible (ou le dernier sous-onglet avancé). */
  function openSection(section: InspectorSectionId) {
    const t = tabToOpen(section, visibleTabs, lastAdvanced);
    if (t) inspector.setActiveTab(t);
  }

  // Onglet mémorisé masqué par le statut → repli sur Pistes (ou le premier visible), sans toucher au store.
  const tab = $derived<InspectorTab>(
    visibleTabs.includes(inspector.activeTab) ? inspector.activeTab : visibleTabs.includes("pistes") ? "pistes" : visibleTabs[0],
  );
  const openId = $derived(sectionOf(tab));
  $effect(() => { if (isAdvancedTab(tab)) lastAdvanced = tab; });

  // Section qui fusionne plusieurs onglets (Infos + Détection, Pistes + Sous-titres) : activer un onglet (raccourci,
  // lien, Ctrl+Tab) fait défiler jusqu'à sa partie ; le premier onglet de la section ramène en haut.
  $effect(() => {
    const t = tab;
    if (isAdvancedTab(t)) return;
    void tick().then(() => {
      // Défilement du SEUL corps de section (scrollIntoView ferait aussi glisser les ancêtres en overflow: hidden).
      const el = document.getElementById(panelDomId(ID_PREFIX, t));
      const body = el?.closest<HTMLElement>(".sec-body");
      if (!el || !body) return;
      body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top;
    });
  });

  // Premier import : on cible le premier fichier au lieu de laisser la vue fantôme vide à côté d'une liste pleine.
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
  /** État vide propre à un onglet d'une section fusionnée (ex. Pistes sans piste, mais Sous-titres affichable). */
  const emptyFor = (t: InspectorTab) => inspectorEmpty(t, inspector.targets.length, monoFile);
  /** Onglets rendus dans la section ouverte : tous ceux visibles, sauf « Avancé » (un seul, choisi par le sélecteur). */
  const shownTabs = $derived(isAdvancedTab(tab) ? [tab] : sectionTabs(openId, visibleTabs));
  /** Résumés d'en-tête : fichier unique déjà analysé seulement. */
  const summaryFile = $derived(monoFile && monoFile.status !== "pending" && monoFile.status !== "analysing" ? monoFile : null);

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

<aside class="inspector-aside flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-content" aria-label="Inspecteur" style:width="{inspector.width}px" bind:this={asideEl}>
  <InspectorHeader model={header} ghost={header.kind === "ghost"} path={headerFile?.path ?? null} />

  <!-- Aperçu image (fichier unique analysé) : masquable depuis l'en-tête. -->
  {#if monoFile && inspectorPreview.shown && empty !== "ghost"}<InspectorPreview file={monoFile} />{/if}
  <!-- Encodage en cours (fichier unique) : hors de l'accordéon, visible quelle que soit la section ouverte. -->
  {#if monoFile?.status === "encoding" && empty !== "ghost"}<EncodingProgress file={monoFile} />{/if}

  {#if empty === "ghost"}
    <!-- Aucune cible : un seul message centré à la place des sections, qui répond à l'état vide du tableau. -->
    <div class="insp-empty" role="status">
      <p class="insp-empty-title">Aucun fichier sélectionné</p>
      <p class="insp-empty-hint">
        {encoder.files.length === 0
          ? "Les pistes, le nom de sortie et les réglages du fichier s'afficheront ici."
          : "Sélectionnez une ligne de la liste pour voir ses pistes et ses réglages."}
      </p>
    </div>
  {:else}
    <!-- Sections empilées : une seule ouverte (celle de l'onglet actif), seule à défiler. -->
    <div class="sections">
      {#each INSPECTOR_SECTIONS as sid (sid)}
        {@const off = sectionTabs(sid, visibleTabs).length === 0}
        <InspectorSection
          id={sid}
          label={SECTION_LABELS[sid]}
          summary={off && sid === "verification" ? "Après l'encodage" : sectionSummary(sid, summaryFile)}
          expanded={openId === sid}
          disabled={off}
          disabledTitle={sid === "verification" ? "Disponible quand un fichier est terminé" : "Disponible après l'analyse"}
          onopen={() => openSection(sid)}
        >
          {#key sid}
            <div class="panel-in">
              {#if sid === "avance" && advancedTabs.length > 1}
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
                  {#if shownTabs.length > 1 && t !== shownTabs[0]}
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
        </InspectorSection>
      {/each}
    </div>
  {/if}

  <!-- Barre d'actions (mono, hors fantôme / états vides) : toujours visible, hors zone de défilement. -->
  {#if headerFile && empty !== "ghost"}
    <div class="act-bar">
      <Select
        id="insp-act-preset"
        size="sm"
        class="act-select"
        aria-label="Préréglage du fichier"
        title={actionPresetTitle}
        value={actionPresetValue}
        disabled={actionPresetLocked}
        onchange={onActionPreset}
        options={[{ value: DEFAULT_PRESET, label: `Par défaut (${globalPresetLabel})` }, ...allPresets.map((p) => ({ value: p.id, label: p.label }))]}
      />
      <Button size="sm" variant="secondary" onclick={() => inspector.setActiveTab("commande")}>Voir la commande</Button>
    </div>
  {/if}
</aside>

<style>
  /* Conteneur de requêtes nommé « inspector » : les onglets adaptent leur grille à la largeur de l'INSPECTEUR
     (pas de la fenêtre) — ex. onglet Infos : 1 colonne sous 480 px. La largeur de l'aside est posée par le store. */
  .inspector-aside { container: inspector / inline-size; }
  /* Même plan que le contenu (layer-0) : seul un filet la sépare. La bande d'onglets est la seule surface teintée. */
  .act-bar { flex-shrink: 0; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); background: var(--color-layer-0); border-top: 1px solid var(--color-border); }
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
  .act-bar :global(.act-select) { flex: 1 1 0; min-width: 0; }
  /* Pile de sections : la section ouverte prend la hauteur restante (voir InspectorSection). */
  .sections { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  .adv-bar {
    position: sticky; top: 0; z-index: 1;
    padding: var(--sp-3) var(--sp-5);
    background: var(--color-layer-0);
    border-bottom: 1px solid var(--row-line);
  }
  /* Partie d'une section fusionnée (ex. Détection sous Infos) : titre discret sous un filet, pas de carte. */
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