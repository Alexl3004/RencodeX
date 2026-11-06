<!--
  InspectorPanel — panneau de droite : travail sur le(s) fichier(s) actif(s).
  Largeur pilotée par le parent (`inspector.width`, via le Splitter) : ce composant remplit la zone reçue.
  Même plan de contenu que le tableau : pas de carte, seulement un filet de 1 px à gauche (voir routes/+page.svelte).

  Structure : en-tête fixe (InspectorHeader : nom + « type · taille · durée », ou « N fichiers sélectionnés » + totaux,
  ou invite fantôme) · liste d'onglets · panneau (tabpanel, seul à défiler : indépendant de la liste de fichiers).
  Onglets, ordre figé : Pistes, Nom de sortie (id « apercu »), Infos, Détection, Vérification, Chapitre, Commande, Configuration.
  Affichage : Chapitre, Commande et Configuration sont regroupés sous l'entrée « Avancé » (sélecteur compact sous la barre) ;
  les ids d'onglet, le store et les raccourcis restent ceux des 8 onglets (voir `inspectorNav`).
  Affichage selon le statut des fichiers ciblés (visibleInspectorTabs) : Vérification seulement si un fichier est terminé,
  Détection seulement si un fichier est analysé. Si l'onglet mémorisé disparaît (ex. Vérification sur un fichier en file),
  le panneau affiche Pistes sans écraser la mémoire du store : l'onglet revient avec un fichier terminé.
  Sans cible : tous les onglets restent actifs ; l'onglet courant est rendu en « fantôme » (prop `ghost` de chaque onglet :
  vraie structure, valeurs « — », contrôles désactivés) dans un conteneur `inert` + `aria-hidden`.
  Tous réels : Pistes (PistesTab — B2b-3a/3b), Infos, Vérification, Commande, Nom de sortie (B1), Chapitre et Configuration
  (B3 ; mono et multi, C). États vides (E1) : voir #lib/inspector/emptyStates.
-->
<script lang="ts">
  import { EmptyState, Segmented, Tabs } from "#components/base";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { inspectorHeader } from "#lib/inspector/headerModel";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { cycleIndex } from "#lib/ui/focusZones";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { getStatusLabel, getStatusTone } from "#lib/fileTable/statusView";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import {
    ADVANCED_GROUP_ID, ADVANCED_GROUP_LABEL, INSPECTOR_TABS, INSPECTOR_TAB_LABELS, inspectorNav, isAdvancedTab, isInspectorTab,
    navIdOf, visibleInspectorTabs, type InspectorNavId, type InspectorTab,
  } from "#lib/inspector/inspectorModel";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import { Button } from "#components/base";
  import { formatSize } from "#lib/utils";
  import { formatDuration } from "#lib/stores/naming";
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
  // Fichier unique : statut (même pastille que le tableau) et chemin pour les actions rapides de l'en-tête.
  const headerFile = $derived(header.kind === "single" ? (targetFiles[0] ?? null) : null);
  const headerStatus = $derived(
    headerFile
      ? {
          label: getStatusLabel(headerFile.status, encoder.paused, false),
          tone: getStatusTone(headerFile.status, encoder.paused, false),
          soft: headerFile.status === "ready",
        }
      : null,
  );
  // Carte du fichier unique (proposition B) : faits clés + nom de sortie, décidés ici à partir du fichier résolu.
  const headerCard = $derived.by(() => {
    const f = headerFile;
    const dash = "—";
    // Aucune cible : carte fantôme (mêmes cases, valeurs « — »).
    if (header.kind === "ghost") {
      return { facts: ["Type", "Taille", "Durée", "Conteneur"].map((label) => ({ label, value: dash })), outputName: dash };
    }
    if (!f) return null;
    const outName = f.output_name ? `${f.output_name}${f.output_ext ? (f.output_ext.startsWith(".") ? f.output_ext : `.${f.output_ext}`) : ""}` : null;
    return {
      facts: [
        { label: "Type", value: PROFILE_LABELS[detectProfileKey(f)] },
        { label: "Taille", value: f.size_mb > 0 ? formatSize(f.size_mb) : dash },
        { label: "Durée", value: f.duration_secs > 0 ? formatDuration(f.duration_secs) : dash },
        { label: "Conteneur", value: f.container ? f.container.toUpperCase() : dash },
      ],
      outputName: outName,
    };
  });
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
  function onActionPreset(e: Event) {
    if (!headerFile || actionPresetLocked) return;
    const v = (e.currentTarget as HTMLSelectElement).value;
    const id = v === DEFAULT_PRESET ? null : v;
    encoder.setFilePreset([headerFile.path], id);
    const label = id ? (allPresets.find((p) => p.id === id)?.label ?? id) : null;
    encoder.log(label ? `Préréglage « ${label} » appliqué` : "Réglages globaux rétablis", "success");
  }
  const visibleTabs = $derived(visibleInspectorTabs(targetFiles, inspector.targets.length));
  // Barre d'onglets : Chapitre / Commande / Configuration regroupés sous « Avancé » (ids d'onglet inchangés).
  const navLabel = (id: InspectorNavId) => (id === ADVANCED_GROUP_ID ? ADVANCED_GROUP_LABEL : INSPECTOR_TAB_LABELS[id]);
  // Onglets toujours présents, grisés quand ils n'ont pas de sens pour la sélection (Vérification avant la fin d'un
  // encodage, Détection avant l'analyse) : la barre ne se décale plus entre la vue vide et un fichier sélectionné.
  // `tab` est toujours dans `visibleTabs` : l'onglet actif n'est jamais grisé.
  const tabs = $derived(
    inspectorNav(INSPECTOR_TABS).map((id) => ({
      id,
      label: navLabel(id),
      disabled: id !== ADVANCED_GROUP_ID && !visibleTabs.includes(id as InspectorTab),
    })),
  );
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
  <InspectorHeader model={header} ghost={header.kind === "ghost"} status={headerStatus} path={headerFile?.path ?? null} card={headerCard} />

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
          {:else if tab === "soustitres"}<SubtitlesTab ghost />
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
      {:else if tab === "soustitres"}
        <SubtitlesTab />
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

  <!-- Barre d'actions (mono, hors fantôme / états vides) : toujours visible, hors zone de défilement. -->
  {#if header.kind === "ghost"}
    <div class="act-bar" inert aria-hidden="true">
      <!-- style-allow : ComboBox pas encore créé (même choix que PresetsList) --><select class="ctl-input ctl-input--sm act-select" disabled aria-hidden="true" tabindex="-1"><option>—</option></select>
      <Button size="sm" variant="primary" disabled>Voir la commande</Button>
    </div>
  {:else if headerFile && empty === null}
    <div class="act-bar">
      <!-- style-allow : ComboBox pas encore créé (même choix que PresetsList) --><select
        id="insp-act-preset"
        class="ctl-input ctl-input--sm act-select"
        aria-label="Préréglage du fichier"
        title={actionPresetTitle}
        value={actionPresetValue}
        disabled={actionPresetLocked}
        onchange={onActionPreset}
      >
        <option value={DEFAULT_PRESET}>Par défaut ({globalPresetLabel})</option>
        {#each allPresets as p (p.id)}
          <option value={p.id}>{p.label}</option>
        {/each}
      </select>
      <Button size="sm" variant="primary" onclick={() => inspector.setActiveTab("commande")}>Voir la commande</Button>
    </div>
  {/if}
</aside>

<style>
  /* Conteneur de requêtes nommé « inspector » : les onglets adaptent leur grille à la largeur de l'INSPECTEUR
     (pas de la fenêtre) — ex. onglet Infos : 1 colonne sous 480 px. La largeur de l'aside est posée par le store. */
  .inspector-aside { container: inspector / inline-size; }
  .act-bar { flex-shrink: 0; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); background: var(--color-layer-1); border-top: 1px solid var(--color-border2); }
  .act-select { flex: 1 1 0; min-width: 0; }
  .adv-bar {
    flex-shrink: 0;
    padding: var(--sp-3) var(--sp-5);
    background: var(--color-layer-0);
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