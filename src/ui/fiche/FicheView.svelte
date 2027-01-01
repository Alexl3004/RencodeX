<!--
  FicheView — fiche détaillée d'un fichier, affichée EN PLACE (à la place de la file et de l'inspecteur, restés montés).
  Ouverture : double-clic sur un fichier de la file, ou bouton « Fiche » de l'inspecteur.
  Fermeture : « Retour à la file » ou Échap (hors champ, menu, modale).

  RIEN NE DÉFILE (maquette validée le 2027-01-01), même à la taille minimale de la fenêtre :
    · En-tête : affiche, titre (double-clic pour copier), état du fichier ; Retour, Dossier, Studio, l'action de l'état
      (Encoder / Pause / Ouvrir la destination / Réessayer), ‹ n / N ›.
    · « À vérifier » : une seule ligne (FicheAlerts), absente si rien.
    · À gauche, toujours visible : le lecteur, qui prend la hauteur restante, puis le résultat prévu ou obtenu, le type et
      le préréglage (InspectorSummary en mode « fiche »).
    · À droite, des onglets sur deux colonnes : ceux de l'inspecteur, rangés par usage (`PAGE_OF`). Une liste trop longue
      se feuillette (PagedBox) ; un contenu long s'ouvre dans une petite fenêtre (DetailsFold, CommandeTab).
  Aucune logique propre : composants et stores de l'inspecteur, de la file et du Studio.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { ArrowLeft, ChevronLeft, ChevronRight, Clapperboard, FolderOpen, Pause, Play, RotateCcw } from "@lucide/svelte";
  import { Button, EmptyState, Tabs } from "#components/base";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import UnreadableFile from "#components/inspector/UnreadableFile.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { syncView, type SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { visibleInspectorTabs, type InspectorTab } from "#lib/inspector/inspectorModel";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { infoBlock, longClock } from "#lib/inspector/inspectorSummary";
  import { fileAlerts } from "#lib/inspector/fileAlerts";
  import { sortAlerts, type ApercuAlert } from "#lib/inspector/apercuModel";
  import { syncEntries } from "#lib/inspector/syncEntries";
  import { tabEntries } from "#lib/sync/studioModel";
  import { fileStateActions } from "#lib/fileTable/contextActions";
  import { isRunnable, runStateAction } from "#lib/fileTable/stateRunner";
  import { normalizeCuts } from "#lib/sync/cutModel";
  import { langName } from "#lib/stores/naming";
  import { revealPath } from "#lib/revealPath";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { copyOnDblClick } from "#lib/actions/copyOnDblClick";
  import type { AppFile } from "#lib/stores/types";
  import WorkPoster from "#components/WorkPoster.svelte";
  import InspectorPlayer from "#components/player/InspectorPlayer.svelte";
  import InspectorSummary from "#components/inspector/InspectorSummary.svelte";
  import PistesTab from "#components/inspector/PistesTab.svelte";
  import DetectionTab from "#components/inspector/DetectionTab.svelte";
  import VerificationTab from "#components/inspector/VerificationTab.svelte";
  import ApercuTab from "#components/inspector/ApercuTab.svelte";
  import InfosTab from "#components/inspector/InfosTab.svelte";
  import FicheAlerts from "./FicheAlerts.svelte";
  import FicheEncoding from "./FicheEncoding.svelte";
  import FicheStudio from "./FicheStudio.svelte";
  import { setInFiche } from "./ficheContext";

  setInFiche();

  const file = $derived(ficheView.current ? (encoder.files.find((f) => f.path === ficheView.current) ?? null) : null);
  // Fichier retiré de la liste pendant que la fiche est ouverte : retour à la file.
  $effect(() => { if (ficheView.current && !file) ficheView.close(); });
  // La fiche cible son fichier : l'inspecteur (et la ligne de la file) le suivent.
  $effect(() => {
    const p = ficheView.current;
    if (p && (inspector.targets.length !== 1 || inspector.targets[0] !== p)) inspector.focusSingle(p);
  });

  const visible = $derived(file ? visibleInspectorTabs([file], 1) : []);
  const analysed = $derived(!!file && file.status !== "pending" && file.status !== "analysing");

  // ── En-tête ──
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
  /** « Film · VO EN · 2026 · 52 min 14 s » : ligne sous le titre, après l'état. */
  const headSub = $derived([info?.tmdb, info?.sub, file && file.duration_secs > 0 ? longClock(file.duration_secs) : ""].filter(Boolean).join(" · "));
  const STATE: Record<AppFile["status"], { text: string; tone: string }> = {
    pending: { text: "En attente d'analyse", tone: "" }, analysing: { text: "Analyse en cours", tone: "" }, ready: { text: "Prêt", tone: "" },
    queued: { text: "Dans la file du lot", tone: "" }, encoding: { text: "Encodage en cours", tone: "run" }, done: { text: "Terminé", tone: "ok" },
    error: { text: "Échec", tone: "err" }, cancelled: { text: "Annulé", tone: "warn" }, skipped: { text: "Ignoré", tone: "warn" },
  };
  const status = $derived(!file ? null : file.status === "encoding" && encoder.paused ? { text: "En pause", tone: "warn" } : STATE[file.status]);
  const prev = $derived(ficheView.current ? ficheView.neighbour(-1) : null);
  const next = $derived(ficheView.current ? ficheView.neighbour(1) : null);
  const nameOf = (p: string | null) => (p ? (encoder.files.find((f) => f.path === p)?.filename ?? "") : "");
  const position = $derived.by(() => {
    const order = ficheView.order;
    const i = file ? order.indexOf(file.path) : -1;
    return i >= 0 ? `${i + 1} / ${order.length}` : "";
  });
  /** Action d'encodage du fichier (celle de la file) : Encoder, Réessayer ou Ouvrir la destination. */
  const runAction = $derived.by(() => {
    if (!file) return null;
    const list = fileStateActions(file, { encoding: encoder.encoding, paused: encoder.paused, canMoveFirst: false, batch: [] });
    return list.find((a) => isRunnable(a.id)) ?? null;
  });
  function run() {
    const a = runAction;
    if (file && a && !a.disabled && isRunnable(a.id)) runStateAction(a.id, a.paths ?? [file.path]);
  }

  // ── Studio ──
  const entries = $derived(file ? syncEntries(file, encoder.trackEdits[file.path], langName) : []);
  const audioEntries = $derived(tabEntries(entries, "audio"));
  const subEntries = $derived(tabEntries(entries, "subtitle"));
  const cuts = $derived(file ? normalizeCuts(file.cuts, Math.round(file.duration_secs * 1000)) : []);
  /** « Studio » : sur le sous-titre affiché, sinon l'audio, sinon les coupes. */
  const studioReq = $derived<SyncRequest | null>(file ? (subEntries[0]?.request ?? audioEntries[0]?.request ?? { kind: "cut", path: file.path }) : null);
  const canStudio = $derived(analysed && !!file && file.streams.length > 0);
  /** Ce qui a été changé dans le Studio : pistes décalées, passages retirés, chapitres modifiés. */
  const studioEdits = $derived(entries.filter((e) => e.delayMs !== 0).length + cuts.length + (file?.custom_chapters ? 1 : 0));

  // ── Onglets ──
  type PageId = "pistes" | "nom" | "encodage" | "studio" | "detection" | "verification" | "source";
  /** Onglet de la fiche qui montre chaque onglet de l'inspecteur (liens, palette, bouton « Fiche »). */
  const PAGE_OF: Record<InspectorTab, PageId> = {
    pistes: "pistes", soustitres: "pistes", apercu: "nom", configuration: "encodage", commande: "encodage",
    chapitre: "studio", detection: "detection", verification: "verification", infos: "source", analyse: "source",
  };
  const pages = $derived.by<{ id: PageId; label: string; count?: number }[]>(() => [
    { id: "pistes", label: "Pistes", count: file?.streams.filter((s) => s.codec_type === "audio" || s.codec_type === "subtitle").length || undefined },
    { id: "nom", label: "Nom et dossier" },
    { id: "encodage", label: "Encodage" },
    { id: "studio", label: "Studio", count: studioEdits || undefined },
    ...(visible.includes("detection") ? [{ id: "detection" as const, label: "Détection" }] : []),
    ...(visible.includes("verification") ? [{ id: "verification" as const, label: "Vérification" }] : []),
    { id: "source", label: "Source" },
  ]);
  let wanted = $state<PageId>("pistes");
  const page = $derived(pages.some((p) => p.id === wanted) ? wanted : "pistes");
  // Onglet demandé à l'ouverture, puis par un lien des onglets (« Voir le rapport », « Afficher la piste »…).
  $effect(() => {
    const t = ficheView.openedOn;
    if (!t) return;
    ficheView.openedOn = null;
    if (t !== "resume") wanted = PAGE_OF[t];
  });
  let nonce = inspector.navNonce;
  $effect(() => {
    if (inspector.navNonce === nonce) return;
    nonce = inspector.navNonce;
    wanted = PAGE_OF[untrack(() => inspector.activeTab)];
  });
  $effect(() => { if (inspector.trackFilter !== null) wanted = "pistes"; });
  const TAB_FOR_EMPTY: Record<PageId, InspectorTab> = { pistes: "pistes", nom: "apercu", encodage: "configuration", studio: "chapitre", detection: "detection", verification: "verification", source: "infos" };
  const empty = $derived(file ? inspectorEmpty(TAB_FOR_EMPTY[page], 1, file) : null);

  // ── À vérifier ──
  const alerts = $derived(file ? sortAlerts(fileAlerts(file)) : []);
  function alertAction(a: ApercuAlert) {
    if (a.id === "error") return file?.result || file?.error_msg ? { label: "Voir le rapport", run: () => { wanted = "source"; } } : null;
    if (a.id === "copy") return { label: "Voir l'encodage", run: () => { wanted = "encodage"; } };
    if (a.id.startsWith("name-")) return { label: "Voir le nom", run: () => { wanted = "nom"; } };
    if (a.trackIndex === undefined) return null;
    return { label: "Montrer", run: () => { inspector.showTracks(a.trackIndex ?? null); wanted = "pistes"; } };
  }

  // Échap : retour à la file (sauf dans un champ, un menu ou une modale).
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || !ficheView.current || e.defaultPrevented) return;
    if (isEditableTarget(e.target as HTMLElement | null) || document.querySelector('[role="menu"], [role="listbox"]:not([data-file-list]), [aria-modal="true"]')) return;
    e.preventDefault();
    ficheView.close();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if file}
  <section class="fiche" aria-label="Fiche de {file.filename}">
    <header class="fv-head">
      <WorkPoster title={info?.title ?? file.filename} files={[file]} size="md" />
      <div class="fv-id">
        <h1 title="{file.path} · double-clic pour copier le titre"
          use:copyOnDblClick={{ text: () => info?.title ?? "", done: "Titre copié" }}>{info?.title ?? file.filename}{#if info?.title && file.cleaned?.season_episode}{" · "}{file.cleaned.season_episode}{/if}</h1>
        <p><span class="fv-state fv-state--{status?.tone}">{status?.text}</span><span class="fv-sub" title={headSub || file.filename}>{headSub || file.filename}</span></p>
      </div>
      <Button size="md" title="Retour à la file (Échap)" aria-label="Retour à la file" onclick={() => ficheView.close()}>
        <ArrowLeft class="ico" aria-hidden="true" /><span class="fv-lbl">Retour à la file</span>
      </Button>
      <Button size="md" title="Afficher le fichier source dans l'Explorateur" aria-label="Dossier du fichier source" onclick={() => void revealPath(file.path)}>
        <FolderOpen class="ico" aria-hidden="true" /><span class="fv-lbl">Dossier</span>
      </Button>
      <Button size="md" disabled={!canStudio} title="Caler l'audio et les sous-titres, poser des chapitres, retirer des passages" onclick={() => studioReq && syncView.open(studioReq)}>
        <Clapperboard class="ico" aria-hidden="true" />Studio
      </Button>
      {#if file.status === "encoding"}
        <Button size="md" title={encoder.paused ? "Reprendre l'encodage du lot" : "Mettre le lot en pause"} onclick={() => void (encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding())}>
          {#if encoder.paused}<Play class="ico" aria-hidden="true" />Reprendre{:else}<Pause class="ico" aria-hidden="true" />Pause{/if}
        </Button>
      {:else if runAction}
        <Button size="md" variant="primary" disabled={!!runAction.disabled} title={typeof runAction.disabled === "string" ? runAction.disabled : runAction.hint} onclick={run}>
          {#if runAction.id === "retry"}<RotateCcw class="ico" aria-hidden="true" />{:else if runAction.id === "encode"}<Play class="ico" aria-hidden="true" />{:else}<FolderOpen class="ico" aria-hidden="true" />{/if}{runAction.label}
        </Button>
      {/if}
      <div class="fv-nav">
        <Button variant="ghost" size="sm" class="fv-navbtn" disabled={!prev} title={prev ? `Précédent : ${nameOf(prev)}` : "Premier fichier de la file"}
          aria-label="Fichier précédent" onclick={() => prev && ficheView.open(prev)}><ChevronLeft class="ico" aria-hidden="true" /></Button>
        <span class="fv-pos">{position}</span>
        <Button variant="ghost" size="sm" class="fv-navbtn" disabled={!next} title={next ? `Suivant : ${nameOf(next)}` : "Dernier fichier de la file"}
          aria-label="Fichier suivant" onclick={() => next && ficheView.open(next)}><ChevronRight class="ico" aria-hidden="true" /></Button>
      </div>
    </header>

    <div class={["fv-body", alerts.length > 0 && "fv-body--alert"]}>
      {#if alerts.length > 0}{#key file.path}<FicheAlerts {alerts} actionOf={alertAction} />{/key}{/if}

      <div class="fv-left">
        <section class="fv-panel fv-video" aria-label="Vidéo">
          {#if analysed}<InspectorPlayer {file} />{:else}<EmptyState title="Analyse en cours…" busy delay={200} />{/if}
        </section>
        <section class="fv-panel fv-result" aria-label="Résultat"><InspectorSummary files={[file]} fiche /></section>
      </div>

      <section class="fv-panel fv-right">
        <Tabs label="Détail du fichier" idPrefix="fiche" tabs={pages} activeId={page} onChange={(id) => (wanted = id as PageId)} />
        <div class="fv-tab" id={panelDomId("fiche", page)} role="tabpanel" aria-labelledby={tabDomId("fiche", page)}>
          {#if empty === "loading"}
            <EmptyState title="Analyse en cours…" busy delay={200} />
          {:else if empty === "error"}
            <UnreadableFile {file} />
          {:else if empty === "no-tracks"}
            <EmptyState title="Aucune piste détectée" description="Le conteneur ne déclare ni vidéo ni audio. Vérifiez que le téléchargement est complet." />
          {:else}
            {#key `${page}|${file.path}`}
              {#if page === "pistes"}<PistesTab />
              {:else if page === "nom"}<ApercuTab />
              {:else if page === "encodage"}<FicheEncoding {file} />
              {:else if page === "studio"}<FicheStudio {file} audio={audioEntries} subs={subEntries} {cuts} enabled={canStudio} />
              {:else if page === "detection"}<DetectionTab />
              {:else if page === "verification"}<VerificationTab />
              {:else}<InfosTab />{/if}
            {/key}
          {/if}
        </div>
      </section>
    </div>
  </section>
{/if}

<style>
  .fiche { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--color-layer-0); container: fiche / size; }

  /* En-tête : même grammaire que la file et les écrans du lot. */
  .fv-head { flex: none; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-6); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); }
  .fv-head :global(.btn) { flex: none; }
  .fv-id { flex: 1 1 0; min-width: 0; margin-left: var(--sp-2); }
  .fv-id h1 { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.25; color: var(--color-text); }
  .fv-id p { margin: 0; display: flex; align-items: center; gap: var(--sp-4); min-width: 0; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .fv-state { --state: var(--color-subtext); flex: none; display: inline-flex; align-items: center; gap: var(--sp-3); font-weight: 600; color: var(--color-text); }
  .fv-state::before { content: ""; width: 8px; height: 8px; border-radius: var(--radius-full); background: var(--state); }
  .fv-state--run { --state: var(--color-accent-fill); }
  .fv-state--ok { --state: var(--color-success); }
  .fv-state--warn { --state: var(--color-warning); }
  .fv-state--err { --state: var(--color-danger); }
  .fv-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }
  .fv-nav { flex: none; display: flex; align-items: center; margin-left: var(--sp-2); padding-left: var(--sp-4); border-left: 1px solid var(--color-border2); }
  .fv-pos { min-width: 3.5rem; text-align: center; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .fv-nav :global(.btn.fv-navbtn) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }

  .fv-body { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(380px, 40%) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: var(--sp-5); padding: var(--sp-5); }
  .fv-body--alert { grid-template-rows: auto minmax(0, 1fr); }
  .fv-panel { min-width: 0; min-height: 0; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2); }
  .fv-left { min-width: 0; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: var(--sp-5); }

  /* Vidéo : le lecteur de l'inspecteur remplit le panneau (bandes noires si besoin). */
  .fv-video { display: flex; flex-direction: column; background: var(--color-viewer); }
  .fv-video :global(.mp--mini) { flex: 1 1 0; min-height: 0; padding: 0; }
  .fv-video :global(.mp--mini .mp-frame) { flex: 1 1 0; min-height: 0; aspect-ratio: auto; border-radius: 0; }

  .fv-right { display: flex; flex-direction: column; }
  .fv-right > :global(.tabs) { flex: none; padding-inline: var(--sp-4); }
  .fv-right > :global(.tabs .tab) { height: var(--ctl-h-lg); }
  .fv-tab { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; --inspector-bg: var(--color-layer-2); }

  /* Onglets de l'inspecteur, à la taille de la fiche : titres plus grands, une ligne par réglage. */
  .fv-tab :global(.chead) { min-height: var(--bar-h); padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-6); font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .fv-tab :global(.irow) { min-height: var(--ctl-h-lg); align-items: center; padding-block: var(--sp-2); border-top: 1px solid var(--color-border); }
  .fv-tab :global(.chead) { display: flex; align-items: center; }
  .fv-tab :global(.dkind .irow + .irow) { border-top: 0; }
  .fv-tab :global(.ohead) { padding-block: var(--sp-4); border-bottom: 0; }

  @container fiche (width <= 1320px) {
    .fv-body { grid-template-columns: minmax(360px, 38%) minmax(0, 1fr); }
    .fv-lbl { display: none; }
  }
  /* Fenêtre basse : rangées un peu plus serrées. */
  @container fiche (height <= 740px) {
    .fv-tab :global(.irow) { min-height: calc(var(--ctl-h-md) + var(--sp-2)); padding-block: var(--sp-1); }
    .fv-tab :global(.otokens) { gap: var(--sp-2) var(--sp-5); padding-block: 0 var(--sp-3); }
    .fv-tab :global(.otokens small) { display: inline; margin-left: var(--sp-2); }
    .fv-tab :global(.otokens + *), .fv-tab :global(.ts) { padding-block: var(--sp-1); }
  }
</style>
