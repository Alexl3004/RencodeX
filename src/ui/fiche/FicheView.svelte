<!--
  FicheView — fiche détaillée d'un fichier, affichée EN PLACE (à la place de la file et de l'inspecteur, restés montés).
  Ouverture : double-clic sur un fichier de la file, ou bouton « Fiche » de l'inspecteur (sur la section affichée).
  Fermeture : « ← File d'attente » ou Échap (hors champ, menu, modale).

    Barre : ← File d'attente · nom du fichier · ‹ précédent / suivant › (ordre affiché dans la file, tri et groupes compris).
    En-tête : affiche, titre (double-clic pour copier), année · type · S/E · TMDB, puis les faits du fichier.
    Onglets : Résumé (lecteur + fiche résumée), puis les onglets de l'inspecteur, réutilisés tels quels.
  L'onglet actif est celui de l'inspecteur (`inspector.activeTab`) : en revenant à la file, l'inspecteur montre la même
  section. Le contenu se déclare comme un inspecteur LARGE (container « inspector ») : les onglets y affichent leurs
  colonnes supplémentaires. Aucune logique propre : tout vient des composants et des stores de l'inspecteur.
-->
<script lang="ts">
  import { ArrowLeft, ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { Button, EmptyState, Tabs } from "#components/base";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspectorPreview } from "#lib/stores/app/inspectorPreview.svelte";
  import { INSPECTOR_TAB_LABELS, visibleInspectorTabs, type InspectorTab } from "#lib/inspector/inspectorModel";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { infoBlock, longClock } from "#lib/inspector/inspectorSummary";
  import { SECTION_LABELS, INSPECTOR_SECTIONS, sectionOf, sectionTabs, type InspectorSectionId } from "#lib/inspector/inspectorSections";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { formatGain } from "#lib/fileTable/outputEstimate";
  import { formatSize } from "#lib/utils";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import { copyOnDblClick } from "#lib/actions/copyOnDblClick";
  import WorkPoster from "#components/WorkPoster.svelte";
  import InspectorPlayer from "#components/player/InspectorPlayer.svelte";
  import InspectorSummary from "#components/inspector/InspectorSummary.svelte";
  import EncodingProgress from "#components/inspector/EncodingProgress.svelte";
  import PistesTab from "#components/inspector/PistesTab.svelte";
  import SubtitlesTab from "#components/inspector/SubtitlesTab.svelte";
  import DetectionTab from "#components/inspector/DetectionTab.svelte";
  import ApercuTab from "#components/inspector/ApercuTab.svelte";
  import VerificationTab from "#components/inspector/VerificationTab.svelte";
  import InfosTab from "#components/inspector/InfosTab.svelte";
  import AnalyseTab from "#components/inspector/AnalyseTab.svelte";
  import ChapitreTab from "#components/inspector/ChapitreTab.svelte";
  import CommandeTab from "#components/inspector/CommandeTab.svelte";
  import ConfigurationTab from "#components/inspector/ConfigurationTab.svelte";

  type FicheTab = "resume" | InspectorTab;
  const ID_PREFIX = "fiche";

  const file = $derived(ficheView.current ? (encoder.files.find((f) => f.path === ficheView.current) ?? null) : null);
  // Fichier retiré de la liste pendant que la fiche est ouverte : retour à la file.
  $effect(() => { if (ficheView.current && !file) ficheView.close(); });
  // La fiche cible son fichier : l'inspecteur (et la ligne de la file) le suivent.
  $effect(() => {
    const p = ficheView.current;
    if (p && (inspector.targets.length !== 1 || inspector.targets[0] !== p)) inspector.focusSingle(p);
  });

  const visible = $derived(file ? visibleInspectorTabs([file], 1) : []);
  // Maquette L3-01 : mêmes sections que le rail de l'inspecteur (Résumé, Détection, Pistes, Sortie, Vérification, Avancé) ;
  // une section à plusieurs onglets (Pistes + Sous-titres, Avancé) les affiche sous une seconde rangée d'onglets.
  const sections = $derived(INSPECTOR_SECTIONS.filter((sec) => sectionTabs(sec, visible).length > 0));
  const tabs = $derived([
    { id: "resume", label: "Résumé" },
    ...sections.map((sec) => ({ id: sec, label: SECTION_LABELS[sec] })),
  ]);

  // Onglet affiché : Résumé à l'ouverture par double-clic ; l'onglet de l'inspecteur si on vient de son bouton « Fiche »
  // (ficheView.openedOn) ; ensuite, toute demande d'onglet (raccourci, lien, palette) le suit.
  let tab = $state<FicheTab>("resume");
  let seenNonce = inspector.navNonce;
  $effect(() => {
    const n = inspector.navNonce;
    if (n === seenNonce) return;
    seenNonce = n;
    tab = inspector.activeTab;
  });
  $effect(() => {
    const t = ficheView.openedOn;
    if (t) { tab = t; ficheView.openedOn = null; }
  });
  const shown = $derived<FicheTab>(tab === "resume" || visible.includes(tab) ? tab : "resume");
  const shownSection = $derived<"resume" | InspectorSectionId>(shown === "resume" ? "resume" : sectionOf(shown));
  /** Onglets de la section affichée (rangée secondaire quand il y en a plusieurs). */
  const subTabs = $derived(shownSection === "resume" ? [] : sectionTabs(shownSection, visible));
  function select(id: string) {
    if (id === "resume") { tab = "resume"; return; }
    const sec = id as InspectorSectionId;
    // Ouvre le premier onglet de la section (Avancé : le dernier utilisé s'il est dans la section).
    const list = sectionTabs(sec, visible);
    const keep = shown !== "resume" && list.includes(shown) ? shown : list[0];
    if (keep) inspector.setActiveTab(keep);
  }

  const info = $derived(
    file
      ? infoBlock({
          remote: file.remote_kind ?? null,
          cleanedTitle: file.cleaned?.title ?? "",
          cleanedYear: file.cleaned?.year ?? "",
          seasonEpisode: file.cleaned?.season_episode ?? "",
          outputName: file.output_name,
          outputFile: file.output_name ? file.output_name + file.output_ext : "",
          general: [],
        })
      : null,
  );
  // Chiffres clés (maquette L3-01) : Durée · Taille · Vidéo · Pistes · Gain estimé.
  const estimate = $derived(file ? fileEstimates.forFile(file) : null);
  const facts = $derived.by(() => {
    if (!file || file.status === "pending" || file.status === "analysing") return [];
    const v = file.streams.find((x) => x.codec_type === "video");
    const na = file.streams.filter((x) => x.codec_type === "audio").length;
    const ns = file.streams.filter((x) => x.codec_type === "subtitle").length + (file.external_subs?.length ?? 0);
    const codec = v ? (v.codec_name === "h264" ? "H.264" : v.codec_name === "hevc" ? "H.265" : (v.codec_name ?? "").toUpperCase()) : "";
    const out: { label: string; value: string; good?: boolean }[] = [
      { label: "Durée", value: file.duration_secs > 0 ? longClock(file.duration_secs) : "—" },
      { label: "Taille", value: file.size_mb > 0 ? formatSize(file.size_mb) : "—" },
      { label: "Vidéo", value: [codec, v?.height ? `${v.height}p` : ""].filter(Boolean).join(" · ") || "—" },
      { label: "Pistes", value: [`${na} audio`, `${ns} sous-titre${ns > 1 ? "s" : ""}`].join(" · ") },
    ];
    if (estimate?.kind === "encode") out.push({ label: "Gain estimé", value: `≈ ${formatGain(estimate.gainPct)}`, good: estimate.gainPct < 0 });
    return out;
  });
  const prev = $derived(ficheView.current ? ficheView.neighbour(-1) : null);
  const next = $derived(ficheView.current ? ficheView.neighbour(1) : null);
  const nameOf = (p: string | null) => (p ? (encoder.files.find((f) => f.path === p)?.filename ?? "") : "");
  const empty = (t: InspectorTab) => inspectorEmpty(t, 1, file);

  // Échap : retour à la file (sauf dans un champ, un menu ou une modale, qui gardent leur Échap).
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || !ficheView.current || e.defaultPrevented) return;
    if (isEditableTarget(e.target as HTMLElement | null) || document.querySelector('[role="menu"], [aria-modal="true"]')) return;
    e.preventDefault();
    ficheView.close();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if file}
  <section class="fiche" aria-label="Fiche de {file.filename}">
    <div class="fiche-bar">
      <Button variant="ghost" size="sm" class="fiche-back" title="Revenir à la file d'attente (Échap)" onclick={() => ficheView.close()}>
        <ArrowLeft class="ico" aria-hidden="true" /><span>File d'attente</span>
      </Button>
      <span class="fiche-sep" aria-hidden="true"></span>
      <span class="fiche-name" title={file.path}>{file.output_name ? file.output_name + file.output_ext : file.filename}</span>
      <span class="fiche-gap"></span>
      <Button variant="ghost" size="sm" class="fiche-nav" disabled={!prev} title={prev ? `Précédent : ${nameOf(prev)}` : "Premier fichier de la file"}
        aria-label="Fichier précédent" onclick={() => prev && ficheView.open(prev)}>
        <ChevronLeft class="ico" aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="sm" class="fiche-nav" disabled={!next} title={next ? `Suivant : ${nameOf(next)}` : "Dernier fichier de la file"}
        aria-label="Fichier suivant" onclick={() => next && ficheView.open(next)}>
        <ChevronRight class="ico" aria-hidden="true" />
      </Button>
    </div>

    <header class="fiche-head">
      <WorkPoster title={info?.title ?? file.filename} files={[file]} size="lg" />
      <div class="fiche-id">
        <h1 class="fiche-title" title="{info?.title ?? ''} · double-clic pour copier"
          use:copyOnDblClick={{ text: () => info?.title ?? "", done: "Titre copié" }}>{info?.title ?? file.filename}</h1>
        {#if info?.sub}<p class="fiche-sub">{info.sub}</p>{/if}
        {#if info?.tmdb}<p class="fiche-sub fiche-sub--tmdb"><span class="fiche-tag">TMDB</span>{info.tmdb}</p>{/if}
        {#if facts.length > 0}
          <dl class="fiche-facts">
            {#each facts as f (f.label)}<div class="fiche-fact"><dt>{f.label}</dt><dd class:fiche-good={f.good} title={f.value}>{f.value}</dd></div>{/each}
          </dl>
        {/if}
      </div>
    </header>
    {#if file.status === "encoding"}<EncodingProgress {file} />{/if}

    <Tabs {tabs} activeId={shownSection} onChange={select} label="Sections de la fiche" idPrefix={ID_PREFIX} band />
    {#if subTabs.length > 1}
      <div class="fiche-sub-tabs">
        <Tabs tabs={subTabs.map((t) => ({ id: t, label: INSPECTOR_TAB_LABELS[t] }))} activeId={shown} onChange={(id) => inspector.setActiveTab(id as InspectorTab)}
          label="Rubriques de {shownSection === 'resume' ? '' : SECTION_LABELS[shownSection]}" idPrefix="{ID_PREFIX}-sub" />
      </div>
    {/if}

    <div class="fiche-body">
      {#key shown}
        <div class="fiche-panel" role="tabpanel" id={panelDomId(ID_PREFIX, shownSection)} aria-labelledby={tabDomId(ID_PREFIX, shownSection)}>
          {#if shown === "resume"}
            <div class="fiche-resume">
              {#if inspectorPreview.shown}<div class="fiche-player"><InspectorPlayer {file} /></div>{/if}
              <div class="fiche-summary"><InspectorSummary files={[file]} detectionVisible={visible.includes("detection")} showInfo={false} /></div>
            </div>
          {:else}
            {@const e = empty(shown)}
            {#if e === "loading"}
              <EmptyState title="Analyse en cours…" busy delay={200} />
            {:else if e === "error"}
              <EmptyState title="Erreur lors de l'analyse" description="Ce fichier n'a pas pu être lu." />
            {:else if e === "no-tracks"}
              <EmptyState title="Aucune piste détectée" />
            {:else if shown === "pistes"}<PistesTab />
            {:else if shown === "soustitres"}<SubtitlesTab />
            {:else if shown === "detection"}<DetectionTab />
            {:else if shown === "apercu"}<ApercuTab />
            {:else if shown === "verification"}<VerificationTab />
            {:else if shown === "infos"}<InfosTab />
            {:else if shown === "analyse"}<AnalyseTab />
            {:else if shown === "chapitre"}<ChapitreTab />
            {:else if shown === "commande"}<CommandeTab />
            {:else if shown === "configuration"}<ConfigurationTab />
            {/if}
          {/if}
        </div>
      {/key}
    </div>
  </section>
{/if}

<style>
  .fiche { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .fiche-bar {
    flex: none; display: flex; align-items: center; gap: var(--sp-4);
    min-height: var(--bar-h); padding: 0 var(--sp-5) 0 var(--sp-3);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .fiche-bar :global(.btn.fiche-back) { gap: var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .fiche-bar :global(.btn.fiche-back:hover) { color: var(--color-text); }
  .fiche-bar :global(.btn.fiche-nav) { padding: 0 var(--sp-2); color: var(--color-subtext); }
  .fiche-bar :global(.btn.fiche-nav:hover:not(:disabled)) { color: var(--color-text); }
  .fiche-sep { width: 1px; height: var(--sp-6); background: var(--color-border); }
  .fiche-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-text); }
  .fiche-gap { flex: 1 1 0; }

  .fiche-head { flex: none; display: flex; align-items: flex-start; gap: var(--sp-7); padding: var(--sp-7) var(--sp-7) var(--sp-6); }
  .fiche-id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .fiche-title {
    margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.25; color: var(--color-text);
  }
  .fiche-sub { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  /* Pastille « TMDB » (maquette L3-01) : un cran de couche, petites capitales. */
  .fiche-sub--tmdb { display: flex; align-items: center; margin-top: var(--sp-2); }
  .fiche-tag { display: inline-flex; align-items: center; height: 20px; margin-right: var(--sp-4); padding: 0 var(--sp-3); border-radius: var(--r-ctl); background: var(--color-layer-2); font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.04em; color: var(--color-subtext); }
  .fiche-good { color: var(--color-success) !important; }
  .fiche-sub-tabs { flex: none; padding: 0 var(--sp-7); border-bottom: 1px solid var(--color-border); }
  /* Chiffres clés en bandeau : libellé au-dessus, valeur dessous (une seule ligne), colonnes à la largeur de leur
     contenu. Se lit d'un coup d'œil, sans valeurs coupées en plein milieu (« 23,976 / fps »). */
  .fiche-facts {
    margin: var(--sp-6) 0 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(8.5rem, 10.5rem)); gap: var(--sp-5) var(--sp-5);
  }
  .fiche-fact { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; max-width: 100%; }
  .fiche-fact dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .fiche-fact dd {
    margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums;
  }

  /* Corps : seul à défiler ; se déclare comme un inspecteur large (les onglets ajoutent leurs colonnes). */
  .fiche-body { flex: 1 1 0; min-height: 0; overflow-y: auto; container: inspector / inline-size; }
  .fiche-panel { max-width: 1400px; }
  /* Résumé : lecteur à gauche, fiche résumée à droite quand la place le permet. */
  .fiche-resume { display: grid; grid-template-columns: minmax(0, 1fr); }
  .fiche-player { padding: var(--sp-7) var(--sp-7) 0; }
  @container inspector (min-width: 900px) {
    .fiche-resume { grid-template-columns: minmax(0, 1.2fr) minmax(360px, 1fr); align-items: start; }
    .fiche-player { padding: var(--sp-7); }
    .fiche-summary { border-left: 1px solid var(--color-border); }
  }
</style>
