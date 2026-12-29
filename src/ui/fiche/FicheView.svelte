<!--
  FicheView — fiche détaillée d'un fichier, affichée EN PLACE (à la place de la file et de l'inspecteur, restés montés).
  Ouverture : double-clic sur un fichier de la file, ou bouton « Fiche » de l'inspecteur.
  Fermeture : « ← File d'attente » ou Échap (hors champ, menu, modale ; un panneau Avancé ouvert se ferme d'abord).

  UN SEUL ÉCRAN, SANS ONGLETS NI DÉFILEMENT (maquette validée « fiche 2 × 2 ») :
    · En-tête : ← File d'attente · affiche · titre (double-clic pour copier), « TMDB · année · type… » ; à droite
      Ouvrir le Studio, Dossier, l'action d'encodage du fichier (Encoder / Réessayer / Ouvrir la destination), ‹ n / N ›.
    · Bandeau « À vérifier » (absent si rien) : alertes du fichier (mêmes règles que l'onglet Nom de sortie) ; un clic
      sur une alerte de piste sélectionne la piste dans la case Pistes.
    · Grille fixe 2 × 2 : en haut la vidéo (lecteur de l'inspecteur, 16:9, bandes noires si besoin) et la Sortie
      (Avant → Après, puis le Résumé de l'inspecteur en mode « fiche » : type, préréglage, nom, blocs du nom, titre
      retenu, destination ; puis les barres de taille) ; en bas les Pistes (onglet Pistes, qui seul défile s'il le faut)
      et le Studio (décalages, chapitres, coupes : un clic ouvre l'outil) suivi d'Avancé (une ligne résumée par
      rubrique ; un clic ouvre un panneau flottant avec l'onglet de l'inspecteur).
  Aucune logique propre : composants et stores de l'inspecteur, de la file et du Studio.
-->
<script lang="ts">
  import { ArrowLeft, ChevronLeft, ChevronRight, ChevronRight as Go, Clapperboard, FolderOpen, Play, RotateCcw, Search, TriangleAlert, X } from "@lucide/svelte";
  import { Button, EmptyState } from "#components/base";
  import UnreadableFile from "#components/inspector/UnreadableFile.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { syncView, type SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { INSPECTOR_TAB_LABELS, ADVANCED_TABS, visibleInspectorTabs, type InspectorTab } from "#lib/inspector/inspectorModel";
  import { inspectorEmpty } from "#lib/inspector/emptyStates";
  import { infoBlock, longClock } from "#lib/inspector/inspectorSummary";
  import { fileAlerts } from "#lib/inspector/fileAlerts";
  import { sortAlerts } from "#lib/inspector/apercuModel";
  import { outputTrackViews } from "#lib/inspector/outputTrackViews";
  import { syncEntries, shortDelay } from "#lib/inspector/syncEntries";
  import { tabEntries } from "#lib/sync/studioModel";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { presetCodecBadge } from "#lib/stores/encoding/filePreset";
  import { crfEffect } from "#lib/stores/encoding/crfScale";
  import { codecShortLabel } from "#lib/fileTable/rowSignals";
  import { estimateSizeLabel, formatGain } from "#lib/fileTable/outputEstimate";
  import { fileStateActions } from "#lib/fileTable/contextActions";
  import { isRunnable, runStateAction } from "#lib/fileTable/stateRunner";
  import { effectiveChapters } from "#lib/stores/encoding/chapterEdits";
  import { describeLength, normalizeCuts, removedMs } from "#lib/sync/cutModel";
  import { langName } from "#lib/stores/naming";
  import { revealPath } from "#lib/revealPath";
  import { formatSize } from "#lib/utils";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { copyOnDblClick } from "#lib/actions/copyOnDblClick";
  import WorkPoster from "#components/WorkPoster.svelte";
  import InspectorPlayer from "#components/player/InspectorPlayer.svelte";
  import InspectorSummary from "#components/inspector/InspectorSummary.svelte";
  import EncodingProgress from "#components/inspector/EncodingProgress.svelte";
  import PistesTab from "#components/inspector/PistesTab.svelte";
  import SubtitlesTab from "#components/inspector/SubtitlesTab.svelte";
  import DetectionTab from "#components/inspector/DetectionTab.svelte";
  import VerificationTab from "#components/inspector/VerificationTab.svelte";
  import ApercuTab from "#components/inspector/ApercuTab.svelte";
  import InfosTab from "#components/inspector/InfosTab.svelte";
  import AnalyseTab from "#components/inspector/AnalyseTab.svelte";
  import ChapitreTab from "#components/inspector/ChapitreTab.svelte";
  import CommandeTab from "#components/inspector/CommandeTab.svelte";
  import ConfigurationTab from "#components/inspector/ConfigurationTab.svelte";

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
  /** « 2026 · Film · VO EN · fiche exacte » : ligne sous le titre (et résumé de la Détection). */
  const headSub = $derived([info?.sub, info?.tmdb].filter(Boolean).join(" · "));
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

  // ── Studio : décalages, chapitres, coupes (un clic ouvre l'outil) ──
  const entries = $derived(file ? syncEntries(file, encoder.trackEdits[file.path], langName) : []);
  const audioEntries = $derived(tabEntries(entries, "audio"));
  const subEntries = $derived(tabEntries(entries, "subtitle"));
  function delays(list: typeof entries): string {
    const moved = list.filter((e) => e.delayMs !== 0);
    if (moved.length === 0) return "";
    return moved.map((e) => `${e.label.split(" · ")[0]} ${shortDelay(e.delayMs)}`).join(" · ");
  }
  const chapterCount = $derived(file ? effectiveChapters(file).length : 0);
  const cuts = $derived(file ? normalizeCuts(file.cuts, Math.round(file.duration_secs * 1000)) : []);
  const studioRows = $derived.by(() => {
    if (!file) return [];
    const p = file.path;
    const ad = delays(audioEntries), sd = delays(subEntries);
    return [
      { label: "Audio", value: audioEntries.length === 0 ? "Aucune piste audio" : ad || "Aucun décalage", muted: !ad, req: audioEntries[0]?.request ?? null },
      { label: "Sous-titres", value: subEntries.length === 0 ? "Aucun sous-titre" : sd || "Aucun décalage", muted: !sd, req: subEntries[0]?.request ?? null },
      { label: "Chapitres", value: chapterCount === 0 ? "Aucun chapitre" : `${chapterCount} chapitre${chapterCount > 1 ? "s" : ""}`, muted: chapterCount === 0, req: { kind: "chapters", path: p } as SyncRequest },
      {
        label: "Coupes",
        value: cuts.length === 0 ? "Aucun passage retiré" : `${cuts.length} passage${cuts.length > 1 ? "s" : ""} retiré${cuts.length > 1 ? "s" : ""} · −${describeLength(removedMs(cuts))}`,
        muted: cuts.length === 0, req: { kind: "cut", path: p } as SyncRequest,
      },
    ];
  });
  /** « Ouvrir le Studio » : sur le sous-titre affiché, sinon l'audio, sinon les coupes. */
  const studioReq = $derived<SyncRequest | null>(file ? (subEntries[0]?.request ?? audioEntries[0]?.request ?? { kind: "cut", path: file.path }) : null);
  const canStudio = $derived(analysed && !!file && file.streams.length > 0);

  // ── Sortie : Avant → Après ──
  const estimate = $derived(file ? fileEstimates.forFile(file) : null);
  const before = $derived.by(() => {
    if (!file || !analysed) return null;
    const settings = encoder.fileSettings(file);
    const target = presetCodecBadge(settings);
    const kept = (() => { try { return outputTrackViews(file); } catch { return null; } })();
    const na = file.streams.filter((s) => s.codec_type === "audio").length;
    const ns = file.streams.filter((s) => s.codec_type === "subtitle").length + (file.external_subs?.length ?? 0);
    const ka = kept ? kept.filter((t) => t.kind === "audio" && t.included).length : null;
    const ks = kept ? kept.filter((t) => t.kind === "subtitle" && t.included).length : null;
    return {
      duration: file.duration_secs > 0 ? longClock(file.duration_secs) : "—",
      video: { from: codecShortLabel(file) || "—", to: target ?? "copie" },
      quality: target ? { effect: crfEffect(settings.crf, settings.videoCodec), cq: `CQ ${settings.crf}` } : null,
      size: { from: file.size_mb > 0 ? formatSize(file.size_mb) : "—", to: estimate?.kind === "encode" ? `≈ ${formatSize(estimate.expectedMb)}` : estimate?.kind === "copy" ? formatSize(estimate.sourceMb) : estimate ? estimateSizeLabel(estimate) : "—", gain: estimate?.kind === "encode" ? formatGain(estimate.gainPct) : null, good: estimate?.kind === "encode" && estimate.gainPct < 0 },
      tracks: ka === null ? `${na} audio · ${ns} sous-titre${ns > 1 ? "s" : ""}` : `${ka} / ${na} audio · ${ks} / ${ns} sous-titre${ns > 1 ? "s" : ""}`,
    };
  });
  const sizeRatio = $derived(estimate?.kind === "encode" && estimate.sourceMb > 0 ? Math.min(1, estimate.expectedMb / estimate.sourceMb) : null);

  // ── À vérifier ──
  const alerts = $derived(file ? sortAlerts(fileAlerts(file)) : []);
  function showAlert(i: number | null | undefined) {
    if (i !== undefined) inspector.showTracks(i ?? null);
  }

  // ── Avancé : panneau flottant ──
  type AdvId = "detection" | "verification" | "apercu" | "soustitres" | (typeof ADVANCED_TABS)[number];
  const HINT: Partial<Record<AdvId, string>> = {
    verification: "contrôle de la sortie après encodage",
    apercu: "nom, titre, dossier et bibliothèque",
    infos: "conteneur, flux et métadonnées",
    analyse: "débit, images clés, niveaux audio",
    commande: "commande ffmpeg générée pour ce fichier",
    configuration: "réglages d'encodage appliqués à ce fichier",
  };
  const advRows = $derived.by(() => {
    const ids: AdvId[] = [];
    if (visible.includes("detection")) ids.push("detection");
    if (visible.includes("verification")) ids.push("verification");
    if (visible.includes("apercu")) ids.push("apercu");
    for (const t of ADVANCED_TABS) if (visible.includes(t)) ids.push(t);
    return ids.map((id) => ({
      id,
      label: INSPECTOR_TAB_LABELS[id],
      hint: id === "detection" ? (headSub || "type et titre détectés")
        : id === "chapitre" ? (chapterCount === 0 ? "aucun chapitre" : `${chapterCount} chapitre${chapterCount > 1 ? "s" : ""}`)
        : (HINT[id] ?? ""),
    }));
  });
  let panel = $state<AdvId | null>(null);
  // Focus clavier du panneau : il entre sur le titre à l'ouverture et revient au bouton d'origine à la fermeture.
  let panelTitleEl = $state<HTMLElement | null>(null);
  let opener: HTMLElement | null = null;
  function togglePanel(id: AdvId) {
    if (panel === id) { closePanel(); return; }
    // Dernier bouton utilisé hors du panneau (changer de section met à jour le point de retour).
    const a = document.activeElement;
    if (a instanceof HTMLElement && !a.closest("#fv-panel")) opener = a;
    panel = id;
  }
  function closePanel() {
    panel = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }
  // Ouverture ou changement de section : le focus va au titre (le lecteur d'écran annonce le panneau).
  $effect(() => { if (panel && panelTitleEl) panelTitleEl.focus({ preventScroll: true }); });
  // Changement de fichier : le panneau se referme (le bouton d'origine appartenait à l'ancienne fiche : pas de retour).
  $effect(() => { void ficheView.current; panel = null; opener = null; });
  const panelTitle = $derived(panel === "soustitres" ? "Chercher un sous-titre" : panel ? INSPECTOR_TAB_LABELS[panel] : "");
  const empty = (t: InspectorTab) => inspectorEmpty(t, 1, file);

  // Échap : ferme le panneau, sinon retour à la file (sauf dans un champ, un menu ou une modale).
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || !ficheView.current || e.defaultPrevented) return;
    if (isEditableTarget(e.target as HTMLElement | null) || document.querySelector('[role="menu"], [aria-modal="true"]')) return;
    e.preventDefault();
    if (panel) { closePanel(); return; }
    ficheView.close();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if file}
  <section class="fiche" aria-label="Fiche de {file.filename}">
    <header class="fv-head">
      <Button variant="ghost" size="sm" class="fv-back" title="Revenir à la file d'attente (Échap)" onclick={() => ficheView.close()}>
        <ArrowLeft class="ico" aria-hidden="true" /><span>File d'attente</span>
      </Button>
      <span class="fv-vsep" aria-hidden="true"></span>
      <WorkPoster title={info?.title ?? file.filename} files={[file]} size="md" />
      <div class="fv-id">
        <h1 class="fv-title" title="{file.path} · double-clic pour copier le titre"
          use:copyOnDblClick={{ text: () => info?.title ?? "", done: "Titre copié" }}>{info?.title ?? file.filename}</h1>
        <p class="fv-sub">{#if info?.tmdb}<span class="fv-tag">TMDB</span>{/if}{headSub || file.filename}</p>
      </div>
      <span class="fv-gap"></span>
      <Button size="md" disabled={!canStudio} title="Caler l'audio et les sous-titres, poser des chapitres, retirer des passages" onclick={() => studioReq && syncView.open(studioReq)}>
        <Clapperboard class="ico" aria-hidden="true" />Ouvrir le Studio
      </Button>
      <Button size="md" title="Afficher le fichier source dans l'Explorateur" onclick={() => void revealPath(file.path)}>
        <FolderOpen class="ico" aria-hidden="true" />Dossier
      </Button>
      {#if runAction}
        <Button size="md" variant={runAction.id === "open-output" ? "secondary" : "primary"} disabled={!!runAction.disabled} title={typeof runAction.disabled === "string" ? runAction.disabled : runAction.hint} onclick={run}>
          {#if runAction.id === "retry"}<RotateCcw class="ico" aria-hidden="true" />{:else if runAction.id === "encode"}<Play class="ico" aria-hidden="true" />{:else}<FolderOpen class="ico" aria-hidden="true" />{/if}{runAction.label}
        </Button>
      {/if}
      <span class="fv-vsep" aria-hidden="true"></span>
      <div class="fv-nav">
        <Button variant="ghost" size="sm" class="fv-navbtn" disabled={!prev} title={prev ? `Précédent : ${nameOf(prev)}` : "Premier fichier de la file"}
          aria-label="Fichier précédent" onclick={() => prev && ficheView.open(prev)}><ChevronLeft class="ico" aria-hidden="true" /></Button>
        <span class="fv-pos">{position}</span>
        <Button variant="ghost" size="sm" class="fv-navbtn" disabled={!next} title={next ? `Suivant : ${nameOf(next)}` : "Dernier fichier de la file"}
          aria-label="Fichier suivant" onclick={() => next && ficheView.open(next)}><ChevronRight class="ico" aria-hidden="true" /></Button>
      </div>
    </header>

    {#if alerts.length > 0}
      <div class="fv-check" role="status">
        <span class="fv-check-lbl"><TriangleAlert class="ico" aria-hidden="true" />{alerts.length} point{alerts.length > 1 ? "s" : ""} à vérifier</span>
        {#each alerts as a (a.id)}
          {#if a.trackIndex !== undefined}
            <Button variant="ghost" size="sm" class="fv-issue fv-issue--{a.tone}" title="Sélectionner la piste dans Pistes" onclick={() => showAlert(a.trackIndex)}>{a.text}</Button>
          {:else}
            <span class="fv-issue fv-issue--{a.tone}">{a.text}</span>
          {/if}
        {/each}
      </div>
    {/if}
    {#if file.status === "encoding"}<EncodingProgress {file} />{/if}

    <div class="fv-grid">
      <!-- Haut gauche : vidéo -->
      <div class="fv-cell fv-video">
        {#if analysed}
          <InspectorPlayer {file} />
        {:else}
          <EmptyState title="Analyse en cours…" busy delay={200} />
        {/if}
      </div>

      <!-- Haut droite : sortie -->
      <div class="fv-cell fv-out">
        <div class="fv-cell-h"><h2>Sortie</h2><span class="fv-meta">ce que l'encodage va produire</span></div>
        <div class="fv-out-body">
          {#if before}
            <dl class="fv-ba">
              <dt>Durée</dt><dd>{before.duration}</dd>
              <dt>Vidéo</dt><dd title="{before.video.from} → {before.video.to}">{before.video.from}<span class="fv-to">→</span>{before.video.to}</dd>
              {#if before.quality}<dt>Qualité</dt><dd>{before.quality.effect} · {before.quality.cq}</dd>{/if}
              <dt>Taille</dt><dd>{before.size.from}<span class="fv-to">→</span>{before.size.to}{#if before.size.gain}<span class="fv-gain" class:fv-good={before.size.good}>{before.size.gain}</span>{/if}</dd>
              <dt>Pistes</dt><dd title={before.tracks}>{before.tracks}</dd>
            </dl>
          {/if}
          <div class="fv-sum"><InspectorSummary files={[file]} detectionVisible={visible.includes("detection")} fiche /></div>
          {#if sizeRatio !== null && before}
            <div class="fv-size" aria-label="Taille estimée">
              <span>Source</span><span class="fv-bar"><i style:width="100%"></i></span><span class="fv-v">{before.size.from}</span>
              <span>Sortie</span><span class="fv-bar"><i style:width="{Math.round(sizeRatio * 100)}%"></i></span><span class="fv-v">{before.size.to}</span>
            </div>
          {/if}
        </div>
      </div>

      <!-- Bas gauche : pistes -->
      <div class="fv-cell fv-tracks">
        <div class="fv-cell-h"><h2>Pistes</h2><span class="fv-gap"></span>
          <Button variant="ghost" size="sm" disabled={!visible.includes("soustitres")} title="Chercher et ajouter un sous-titre (OpenSubtitles, fichier local)" aria-expanded={panel === "soustitres"} aria-controls="fv-panel" onclick={() => togglePanel("soustitres")}>
            <Search class="ico" aria-hidden="true" />Chercher un sous-titre
          </Button>
        </div>
        <div class="fv-tracks-body">
          {#if empty("pistes") === "loading"}
            <EmptyState title="Analyse en cours…" busy delay={200} />
          {:else if empty("pistes") === "error"}
            <UnreadableFile {file} />
          {:else if empty("pistes") === "no-tracks"}
            <EmptyState title="Aucune piste détectée" description="Le conteneur ne déclare ni vidéo ni audio. Vérifiez que le téléchargement est complet." />
          {:else}
            <PistesTab search={false} />
          {/if}
        </div>
      </div>

      <!-- Bas droite : Studio puis Avancé -->
      <div class="fv-cell fv-side">
        <div class="fv-cell-h"><h2>Studio</h2><span class="fv-meta">calage, chapitres, coupes</span><span class="fv-gap"></span>
          <Button size="sm" disabled={!canStudio} onclick={() => studioReq && syncView.open(studioReq)}>Ouvrir le Studio</Button>
        </div>
        <div class="fv-side-body">
          <ul class="fv-rows">
            {#each studioRows as r (r.label)}
              <li><Button variant="ghost" class="fv-row" disabled={!canStudio || !r.req} title="Ouvrir dans le Studio" onclick={() => r.req && syncView.open(r.req)}>
                <span class="fv-row-l">{r.label}</span><span class="fv-row-v" class:fv-muted={r.muted}>{r.value}</span><Go class="ico fv-row-go" aria-hidden="true" />
              </Button></li>
            {/each}
          </ul>
          <div class="fv-sub-h">Avancé</div>
          <ul class="fv-rows">
            {#each advRows as r (r.id)}
              <li><Button variant="ghost" class={panel === r.id ? "fv-row fv-row--on" : "fv-row"} aria-expanded={panel === r.id} aria-controls="fv-panel"
                onclick={() => togglePanel(r.id)}>
                <span class="fv-row-l">{r.label}</span><span class="fv-row-v fv-muted">{r.hint}</span><Go class="ico fv-row-go" aria-hidden="true" />
              </Button></li>
            {/each}
          </ul>
        </div>
      </div>
    </div>

    {#if panel}
      <div class="fv-panel" id="fv-panel" role="dialog" aria-labelledby="fv-panel-title">
        <div class="fv-panel-h">
          <h2 id="fv-panel-title" tabindex="-1" bind:this={panelTitleEl}>{panelTitle}</h2><span class="fv-gap"></span>
          <Button variant="ghost" size="sm" class="fv-navbtn" aria-label="Fermer" title="Fermer (Échap)" onclick={closePanel}><X class="ico" aria-hidden="true" /></Button>
        </div>
        <div class="fv-panel-b">
          {#key panel}
            {#if panel === "soustitres"}<SubtitlesTab />
            {:else if panel === "detection"}<DetectionTab />
            {:else if panel === "verification"}<VerificationTab />
            {:else if panel === "apercu"}<ApercuTab />
            {:else if panel === "infos"}<InfosTab />
            {:else if panel === "analyse"}<AnalyseTab />
            {:else if panel === "chapitre"}<ChapitreTab />
            {:else if panel === "commande"}<CommandeTab />
            {:else if panel === "configuration"}<ConfigurationTab />
            {/if}
          {/key}
        </div>
      </div>
    {/if}
  </section>
{/if}

<style>
  /* --fv-right : largeur de la colonne de droite (le panneau Avancé s'ouvre juste à sa gauche, la liste reste visible). */
  .fiche { --fv-right: 50%; position: relative; flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); container: fiche / inline-size; }

  /* En-tête : identité à gauche, actions à droite. */
  .fv-head {
    flex: none; display: flex; align-items: center; gap: var(--sp-5);
    min-height: var(--fiche-head-h); padding: var(--sp-3) var(--sp-6) var(--sp-3) var(--sp-3);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .fv-head :global(.btn.fv-back) { gap: var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .fv-head :global(.btn.fv-back:hover) { color: var(--color-text); }
  .fv-vsep { flex: none; width: 1px; height: var(--sp-7); background: var(--color-border); }
  .fv-id { min-width: 0; display: flex; flex-direction: column; }
  .fv-title { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-subtitle); font-weight: 600; line-height: 1.25; color: var(--color-text); }
  .fv-sub { margin: 0; display: flex; align-items: center; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .fv-tag { flex: none; display: inline-flex; align-items: center; height: var(--sp-6); margin-right: var(--sp-3); padding: 0 var(--sp-2); border-radius: var(--r-ctl); background: var(--color-layer-3); font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.04em; color: var(--color-subtext); }
  .fv-gap { flex: 1 1 0; }
  .fv-nav { flex: none; display: flex; align-items: center; gap: var(--sp-1); }
  .fv-pos { min-width: 3.5rem; text-align: center; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .fiche :global(.btn.fv-navbtn) { width: var(--ctl-h-sm); padding: 0; justify-content: center; color: var(--color-subtext); }
  .fiche :global(.btn.fv-navbtn:hover:not(:disabled)) { color: var(--color-text); }

  /* À vérifier : une ligne, alertes séparées par un filet. */
  .fv-check {
    flex: none; display: flex; align-items: center; gap: var(--sp-5); min-height: var(--ctl-h-lg); padding: 0 var(--sp-6);
    border-bottom: 1px solid var(--color-border); overflow: hidden; white-space: nowrap; font-size: var(--fs-xs);
  }
  .fv-check-lbl { flex: none; display: inline-flex; align-items: center; gap: var(--sp-3); font-weight: 600; color: var(--color-warning); }
  .fv-issue { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--color-text); }
  .fiche :global(.btn.fv-issue) { flex: 0 1 auto; min-width: 0; font-weight: 400; color: var(--color-text); text-decoration: underline; text-decoration-color: var(--color-border2); text-underline-offset: 3px; }
  .fv-issue--error, .fiche :global(.btn.fv-issue--error) { color: var(--color-danger); }

  /* Grille fixe 2 × 2 : chaque case remplie, rien ne défile (seule la liste des pistes, si elle est très longue). */
  .fv-grid { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 56fr) minmax(0, 44fr); }
  @container fiche (min-width: 1500px) { .fv-grid { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); } .fv-panel { --fv-right: calc(100% / 2.15); } }
  .fv-cell { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .fv-video { border-right: 1px solid var(--color-border); border-bottom: 1px solid var(--color-border); background: var(--color-viewer); }
  .fv-out { border-bottom: 1px solid var(--color-border); }
  .fv-tracks { border-right: 1px solid var(--color-border); }
  .fv-cell-h {
    flex: none; display: flex; align-items: center; gap: var(--sp-4); height: var(--fiche-cell-h);
    padding: 0 var(--sp-4) 0 var(--sp-6); border-bottom: 1px solid var(--color-border); background: var(--color-layer-1);
  }
  .fv-cell-h h2 { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .fv-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Vidéo : le lecteur de l'inspecteur remplit la case (image en 16:9, bandes noires si la case est plus large). */
  .fv-video :global(.mp--mini) { flex: 1 1 0; min-height: 0; padding: 0; }
  .fv-video :global(.mp--mini .mp-frame) { flex: 1 1 0; min-height: 0; aspect-ratio: auto; border-radius: 0; }

  /* Sortie : Avant → Après, Résumé en mode fiche, barres de taille en bas de case. */
  .fv-out-body { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .fv-ba {
    flex: none; margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr); gap: var(--sp-3) var(--sp-5);
    align-items: baseline; padding: var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs);
  }
  .fv-ba dt { color: var(--color-subtext); }
  .fv-ba dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .fv-to { margin: 0 var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .fv-gain { margin-left: var(--sp-3); }
  .fv-good { color: var(--color-success); }
  .fv-sum { flex: 1 1 auto; min-height: 0; overflow: hidden; container: inspector / inline-size; }
  .fv-size {
    flex: none; display: grid; grid-template-columns: 3.5rem minmax(0, 1fr) 5rem; align-items: center; gap: var(--sp-4) var(--sp-5);
    padding: var(--sp-5) var(--sp-6); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .fv-bar { position: relative; height: var(--sp-3); border-radius: var(--sp-3); background: var(--color-track); }
  .fv-bar i { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .fv-v { text-align: right; color: var(--color-text); font-variant-numeric: tabular-nums; }

  /* Pistes : l'onglet Pistes, seul à défiler s'il le faut. */
  .fv-tracks-body { flex: 1 1 0; min-height: 0; overflow: auto; container: inspector / inline-size; }

  /* Studio + Avancé : lignes de même hauteur, même grille de libellés. */
  .fv-side-body { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .fv-rows { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
  .fiche :global(.btn.fv-row) {
    display: grid; grid-template-columns: 7rem minmax(0, 1fr) var(--ctl-h-sm); align-items: center; gap: 0; width: 100%;
    height: var(--fiche-row-h); min-height: 0; padding: 0 var(--sp-3) 0 var(--sp-6); border: 0; border-bottom: 1px solid var(--color-border); border-radius: 0;
    font-weight: 400; text-align: left;
  }
  .fiche :global(.btn.fv-row--on) { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .fv-row-l { font-size: var(--fs-xs); color: var(--color-subtext); }
  .fv-row-v { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-text); }
  .fv-muted { color: var(--color-subtext2); }
  .fiche :global(.fv-row-go) { justify-self: center; color: var(--color-subtext); }
  .fv-sub-h { flex: none; display: flex; align-items: center; height: var(--ctl-h-md); padding: 0 var(--sp-6); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border); font-size: var(--fs-2xs); font-weight: 600; color: var(--color-subtext); }

  /* Panneau Avancé : surface flottante par-dessus la colonne de droite. */
  .fv-panel {
    position: absolute; z-index: 3; top: calc(var(--fiche-head-h) + var(--sp-4)); right: calc(var(--fv-right) + var(--sp-4)); bottom: var(--sp-4);
    width: min(44rem, calc(100cqw - var(--fv-right) - var(--sp-7))); display: flex; flex-direction: column;
    background: var(--color-layer-3); border: 1px solid var(--color-border2); border-radius: var(--r-card); box-shadow: var(--sh-popover);
  }
  .fv-panel-h { flex: none; display: flex; align-items: center; gap: var(--sp-4); height: var(--fiche-cell-h); padding: 0 var(--sp-3) 0 var(--sp-6); border-bottom: 1px solid var(--color-border2); }
  /* Titre focalisable par programme seulement (tabindex -1, à l'ouverture) : pas d'anneau, comme le titre d'ExtractionDrawer. */
  .fv-panel-h h2 { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); outline: none; }
  .fv-panel-b { --empty-pad: var(--sp-6); flex: 1 1 0; min-height: 0; overflow-y: auto; container: inspector / inline-size; --inspector-bg: var(--color-layer-3); }
</style>
