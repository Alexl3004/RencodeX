<!--
  RunReview — « Lot en cours », affiché À LA PLACE de la file pendant un encodage. Même cadre que la revue avant encodage et
  la synthèse de fin (LotHead, LotSide, lot.css) :
    · tête : « Encodage en cours » (ou « en pause »), avancement du lot, heure de fin et espace économisé ; « Retour à la
      file » (Échap), Pause, Annuler ; un onglet par état ;
    · grande carte du fichier en cours : image de la source (rafraîchie ~10 s), nom, avancement, temps restant, tailles,
      vitesse ; menu « … » (fichier suivant, inspecteur, anti-spoil de l'image) ;
    · les autres fichiers du lot (RenderView) ;
    · à droite, « Activité » : Machine (courbes des 2 dernières minutes et mémoires, relevé toutes les 2 s tant que la vue
      est affichée), Stockage (une barre par disque écrit), Lot (économisé, échecs, action à la fin) ;
    · alerte en haut si l'espace restant devient juste ou insuffisant pour finir le lot (rien ne bloque).
  S'ouvre au lancement si « Lot en cours au lancement » est actif (`encoder.batchRunAuto`), ou par l'état du lot dans la
  barre du bas (`renderView`). Ne calcule rien de métier : mêmes modèles que l'ancien panneau (renderModel, batchRun).
-->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { ArrowLeft, CircleAlert, Ellipsis, ImageOff, Pause, Play, TriangleAlert, X } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator, Select } from "#components/base";
  import LiveChart from "#components/encoding/LiveChart.svelte";
  import RenderView from "#components/encoding/RenderView.svelte";
  import LotHead from "./LotHead.svelte";
  import LotSide from "./LotSide.svelte";
  import "./lot.css";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { episodeTitleOf } from "#lib/fileTable/rowModel";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { confirmCancelEncoding } from "#lib/actions/cancelEncoding";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { isUsable } from "#lib/stores/encoding/resultVerdict";
  import { fetchDiskReport } from "#lib/stores/encoding/diskSpace";
  import { liveDiskJobs, liveDiskView, type LiveDiskView } from "#lib/encoding/liveDisk";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { shortcutsStore, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { createLiveFrame } from "#lib/encoding/liveFrame";
  import { toTimestamp } from "#lib/inspector/previewModel";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import { computeTotalPercent, isSpeedKnown, presetLabel as globalPresetLabel } from "#lib/stores/encoding/progressView";
  import { bilan, doneRatio, durText, encodedSoFar, fileLabel, runTab, type RunTab } from "#lib/encoding/renderModel";
  import { MACHINE_POLL_MS, machineRows, type MachineSample } from "#lib/encoding/machineView";
  import type { HardwareInfo } from "#lib/stores/app/hardwareModel";
  import { pushSample, type Series } from "#lib/encoding/liveSeries";
  import { clock } from "#lib/encoding/batchTimeline";
  import { isStrayClick } from "#lib/ui/clickGuard";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";

  const p = $derived(encoder.progress);
  /** « Pause » et « Reprendre » se remplacent au même endroit : un clic de trop ne doit pas annuler le premier. */
  let pauseShownAt = 0;
  $effect(() => { void encoder.paused; pauseShownAt = performance.now(); });
  function togglePause() {
    if (isStrayClick(pauseShownAt, performance.now())) return;
    void (encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding());
  }

  const title = $derived(encoder.paused ? "Encodage en pause" : "Encodage en cours");

  const files = $derived.by(() => {
    const paths = batchRun.paths;
    return paths ? encoder.files.filter((f) => paths.has(f.path)) : [];
  });
  const b = $derived(bilan(files));
  /** Économie estimée sur le lot entier (source totale − sortie estimée) ; `null` sans fichier terminé. */
  const savedTotal = $derived(b.outputMb !== null ? files.reduce((s, f) => s + (f.size_mb > 0 ? f.size_mb : 0), 0) - b.outputMb : null);
  /** Vitesse moyenne : durée vidéo des terminés ÷ leur temps d'encodage ; avant le premier terminé, la vitesse actuelle. */
  const avgSpeed = $derived.by(() => {
    const done = files.filter((f) => f.status === "done" && isUsable(f.result) && f.result!.encode_secs > 0 && f.duration_secs > 0);
    const enc = done.reduce((s, f) => s + f.result!.encode_secs, 0);
    if (enc > 0) return done.reduce((s, f) => s + f.duration_secs, 0) / enc;
    const sp = p?.speed ?? 0;
    return sp > 0.05 ? sp : null;
  });
  const endMs = $derived(batchRun.timeline?.timed ? batchRun.timeline.endMs : null);
  const totalPct = $derived(p ? Math.floor(Math.min(100, computeTotalPercent(p))) : 0);

  const headDetail = $derived([
    p ? `Fichier ${p.file_index + 1} sur ${p.file_total}` : `${files.length} fichier${files.length > 1 ? "s" : ""}`,
    p && p.file_total > 1 ? `${totalPct} % du lot` : "",
    encoder.paused ? "fin recalculée à la reprise" : endMs ? `fin vers ${clock(endMs)}` : "",
    b.savedPct !== null ? `${formatSize(Math.abs(b.savedMb))} ${b.savedMb < 0 ? "perdus" : "économisés"}` : "",
  ].filter(Boolean).join(" · "));

  // ── Onglets : un par état présent dans le lot ──
  let view = $state("all");
  const TABS: readonly [RunTab, string][] = [["next", "En attente"], ["done", "Terminés"], ["check", "À vérifier"], ["error", "Échecs"], ["skipped", "Ignorés"]];
  const tabs = $derived.by(() => {
    const byPath = new Map(files.map((f) => [f.path, f] as const));
    const states = (batchRun.timeline?.blocks ?? []).flatMap((x) => { const f = byPath.get(x.path); return f ? [runTab(x, f)] : []; });
    return [
      { id: "all", label: "Tous", count: files.length },
      ...TABS.map(([id, label]) => ({ id, label, count: states.filter((t) => t === id).length })).filter((t) => t.count > 0),
    ];
  });

  // ── Espace libre des disques écrits : au lancement, toutes les 30 s et à chaque fin de fichier (jamais deux contrôles à
  // la fois). Mêmes règles que le contrôle avant le lot (écriture directe comprise), sans la part déjà écrite du fichier
  // en cours, plus les déplacements « après » encore à faire (`liveDiskJobs`). ──
  const FINISHED = new Set(["done", "error", "skipped", "cancelled"]);
  const finishedCount = $derived(files.filter((f) => FINISHED.has(f.status)).length);
  let disk = $state<LiveDiskView | null>(null);
  let diskBusy = false;
  async function refreshDisk() {
    if (diskBusy) return;
    const statusOf = new Map(files.map((f) => [f.path, f.status] as const));
    const { jobs, written } = liveDiskJobs(encoder.batchJobs, statusOf, p?.percent ?? null, encoder.encoding);
    if (jobs.length === 0) { disk = null; return; }
    diskBusy = true;
    try { disk = liveDiskView(await fetchDiskReport(jobs, written)); }
    finally { diskBusy = false; }
  }
  $effect(() => {
    void finishedCount; // seul déclencheur : la liste des fichiers change à chaque progression
    untrack(() => void refreshDisk());
  });
  $effect(() => {
    const id = setInterval(() => void refreshDisk(), 30_000);
    return () => clearInterval(id);
  });

  // ── Activité : un relevé toutes les 2 s, jamais deux à la fois, aucun si la fenêtre est réduite (trou dans les courbes).
  // Le backend rend les pilotes tout seul quand les demandes cessent. ──
  let machine = $state<MachineSample | null | undefined>(undefined);
  type ChartId = "speed" | "cpu" | "gpu" | "encoder";
  let charts = $state.raw<Record<ChartId, Series>>({ speed: [], cpu: [], gpu: [], encoder: [] });
  function record(s: MachineSample | null, speed: number | null) {
    charts = {
      speed: pushSample(charts.speed, speed),
      cpu: pushSample(charts.cpu, s?.cpu_load_pct ?? null),
      gpu: pushSample(charts.gpu, s?.gpu_load_pct ?? null),
      encoder: pushSample(charts.encoder, s?.encoder_load_pct ?? null),
    };
  }
  /** Vitesse du moment : nulle en pause, inconnue (`null`) tant que l'encodeur n'a rien mesuré. */
  const liveSpeed = $derived(encoder.paused ? 0 : isSpeedKnown(p) ? p!.speed : null);
  const speedTip = $derived(`Vitesse d'encodage par rapport à la lecture${avgSpeed !== null ? ` ; moyenne du lot : ${frNum(avgSpeed, 1)}×` : ""}`);
  // Modèles du processeur et de la carte mesurée ; illisibles : titres génériques.
  let hardware = $state.raw<HardwareInfo | null>(null);
  onMount(() => { void invoke<HardwareInfo>("read_hardware_info").then((h) => { hardware = h; }).catch(() => { /* titres génériques */ }); });
  const machineLines = $derived(machineRows(machine, hardware));
  $effect(() => {
    let alive = true;
    let busy = false;
    const read = async () => {
      if (busy) return;
      if (document.hidden) { record(null, null); return; }
      busy = true;
      const s = await invoke<MachineSample>("read_machine_sensors").catch(() => null);
      busy = false;
      if (alive) { machine = s; record(s, liveSpeed); }
    };
    untrack(() => void read());
    const id = setInterval(() => void read(), MACHINE_POLL_MS);
    return () => { alive = false; clearInterval(id); };
  });

  // Action de fin de file (pendant le lot seulement) : appliquée tout de suite, suit aussi `/fin` sur Discord.
  const endOptions = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ value: o.id, label: o.label })));
  function setEnd(v: EndActionId) {
    endAction.set(v).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
  }

  // ── Fichier en cours et image de la source à la position atteinte (~10 s, jamais deux demandes à la fois) ──
  const runPath = $derived(batchRun.timeline?.blocks.find((x) => x.state === "run")?.path ?? null);
  const cur = $derived<AppFile | null>(runPath ? (encoder.files.find((f) => f.path === runPath) ?? null) : null);
  let frame = $state<string | null>(null);
  let frameSec = $state(0);
  const liveFrame = createLiveFrame(async (path, sec) => toJpegDataUri(await invoke<string>("generate_thumbnail", { path, timestamp: toTimestamp(sec) })));
  // Valeurs simples : `cur` est un nouvel objet à chaque progression, l'effet ne doit repartir qu'au changement de fichier.
  const framePath = $derived(cur?.path ?? null);
  const frameDuration = $derived(cur?.duration_secs || 0);
  $effect(() => {
    const path = framePath;
    const duration = frameDuration;
    if (!path || spoilerGuard.renderHidden) { frame = null; return; }
    // `untrack` : la première demande lit la progression tout de suite. Suivie, elle relançait l'effet, donc un FFmpeg, à
    // chaque progression (ALE-174).
    untrack(() => liveFrame.start({
      path,
      second: () => Math.max(1, Math.floor(duration * ((encoder.progress?.percent ?? 0) / 100))),
      onFrame: (src, sec) => { frame = src; frameSec = sec; },
    }));
    return () => liveFrame.stop();
  });
  // Anti-spoil : aperçu masqué → affiche TMDB de l'œuvre si détectée, sinon pas d'image.
  const coverRef = $derived(cur ? workTmdbRef([cur]) : null);
  const coverState = $derived(posters.get(coverRef));
  let coverFailed = $state<string | null>(null);
  const coverUrl = $derived(coverState?.status === "ok" && coverState.url !== coverFailed ? coverState.url : null);
  $effect(() => { if (coverRef && spoilerGuard.renderHidden) posters.request(coverRef); });
  const showFrame = $derived(!spoilerGuard.renderHidden || !!coverUrl);
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const curName = $derived(cur ? `${cur.output_name}${cur.output_ext}` : "");
  const curLabel = $derived(cur ? fileLabel(cur) : null);
  const globalLabel = $derived(globalPresetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  const curSub = $derived(cur ? [episodeTitleOf(cur.filename, cur.cleaned), filePresetCell(encoder.filePresetState(cur), globalLabel).text].filter(Boolean).join(" · ") : "");
  const curPct = $derived(p ? Math.min(100, Math.max(0, p.percent)) : 0);
  const curSize = $derived(cur ? encodedSoFar(p, cur.size_mb, doneRatio(files)) : null);
  /** Temps restant du fichier ; `null` tant que la vitesse est inconnue. */
  const curLeft = $derived(p && isSpeedKnown(p) && p.remaining_file > 0 ? durText(p.remaining_file) : null);

  // ── Menu « … » de la carte ──
  let menu = $state<{ x: number; y: number } | null>(null);
  function openMenu(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.right, y: r.bottom + 4 };
  }
  function pick(run: () => void) { menu = null; run(); }

  // ── Clavier : Échap revient à la file (sauf menu, liste ou modale VISIBLE, ou champ de saisie) ──
  function close() { renderView.show(false); }
  function overlayOpen(): boolean {
    // La liste de la file (role="listbox") reste montée, masquée, sous cette vue : seules les surfaces visibles comptent.
    const found = document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"], [aria-modal="true"], [data-surface="palette"]');
    return Array.from(found).some((el) => el.checkVisibility());
  }
  function textFocused(): boolean {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    if (el instanceof HTMLTextAreaElement || el.isContentEditable) return true;
    return el instanceof HTMLInputElement && !["checkbox", "radio", "button", "range"].includes(el.type);
  }
  function onKey(e: KeyboardEvent) {
    if (shortcutsStore.capturing || e.repeat || overlayOpen() || textFocused()) return;
    if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
  $effect(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
</script>

{#snippet headActions()}
  <Button size="md" onclick={close} title="Revenir à la file (Échap) ; l'encodage continue"><ArrowLeft class="ico" aria-hidden="true" />Retour à la file</Button>
  <Button size="md" variant={encoder.paused ? "primary" : "default"} title={withShortcut(encoder.paused ? "Reprendre l'encodage" : "Mettre en pause", "pause-resume")}
    onclick={togglePause}>
    {#if encoder.paused}<Play class="ico" aria-hidden="true" />Reprendre{:else}<Pause class="ico" aria-hidden="true" />Pause{/if}
  </Button>
  <Button size="md" title="Annuler l'encodage du lot" onclick={() => void confirmCancelEncoding()}><X class="ico" aria-hidden="true" />Annuler</Button>
{/snippet}

<section class="lot rr" aria-label={title}>
  <LotHead {title} detail={headDetail} {tabs} bind:active={view} actions={headActions} />

  <div class="lot-body">
    {#if disk?.alert}
      <!-- Même forme que les points d'attention de la revue avant encodage. -->
      <section class="lot-points lot-panel lot-panel--first lot-panel--last" aria-label="Points d'attention du lot">
        <ul>
          <li class="lot-point lot-point--{disk.tone === 'err' ? 'error' : 'warn'}" title={disk.title}>
            {#if disk.tone === "err"}<CircleAlert class="ico" aria-hidden="true" />{:else}<TriangleAlert class="ico" aria-hidden="true" />{/if}
            <span class="lot-point-text"><b>{disk.alert.title}</b><span>{disk.alert.detail}</span></span>
          </li>
        </ul>
      </section>
    {/if}

    <div class="rr-card lot-panel lot-panel--first lot-panel--last" role="group" aria-label="Fichier en cours">
      <div class="rr-frame">
        {#if showFrame && spoilerGuard.renderHidden && coverUrl}
          <img use:fadeIn class="rr-cover" src={coverUrl} alt="Affiche de l'œuvre" draggable="false" onerror={() => (coverFailed = coverUrl)} />
        {:else if cur && showFrame && frame}
          <img class:rr-veiled={spoilerGuard.renderBlur} src={frame} alt="Image de la source à {mmss(frameSec)}{spoilerGuard.renderBlur ? ' (floutée)' : ''}" draggable="false" />
          <span class="rr-chip">{mmss(frameSec)} / {mmss(cur.duration_secs)}</span>
        {:else if spoilerGuard.renderHidden}
          <ImageOff class="ico" aria-hidden="true" />
        {/if}
      </div>
      <div class="rr-body">
        <div class="rr-top">
          <div class="rr-names">
            <h2 class="rr-name" title={curName || undefined}>
              {#if curLabel}<span class="cut">{curLabel.work}</span>{#if curLabel.episode}<span class="rr-ep">&nbsp;· {curLabel.episode}</span>{/if}
              {:else}<span class="cut dim">{batchRun.timeline && p ? "Passage au fichier suivant…" : "Démarrage du lot…"}</span>{/if}
            </h2>
            {#if curSub}<p class="dim cut">{curSub}</p>{/if}
          </div>
          <Button size="md" variant="ghost" class="rr-act" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={!!menu} onclick={openMenu}><Ellipsis class="ico" aria-hidden="true" /></Button>
        </div>
        <div class="rr-line">
          <b class="rr-pct">{cur ? Math.floor(curPct) : 0} %</b>
          <span class:warn={encoder.paused}>{encoder.paused ? "En pause" : !cur ? "" : curLeft ? `${curLeft} restantes` : "Temps restant en cours de calcul"}</span>
        </div>
        <div class="rr-bar" role="progressbar" aria-label="Avancement du fichier en cours" aria-valuemin="0" aria-valuemax="100" aria-valuenow={cur ? Math.floor(curPct) : 0}>
          <span class="rr-fill" class:rr-fill--paused={encoder.paused} style:width="{cur ? curPct : 0}%"></span>
        </div>
        <dl class="rr-details">
          <div><dt>Source</dt><dd>{cur && cur.size_mb > 0 ? formatSize(cur.size_mb) : "—"}</dd></div>
          <div><dt>Déjà écrit</dt><dd>{curSize?.doneMb != null ? formatSize(curSize.doneMb) : "—"}</dd></div>
          <div title="Taille finale estimée"><dt>Prévu</dt><dd>{curSize?.totalMb != null ? `≈ ${formatSize(curSize.totalMb)}` : "—"}</dd></div>
          <div title={speedTip}><dt>Vitesse</dt><dd>{encoder.paused || liveSpeed === null ? "—" : `${frNum(liveSpeed, 1)}×`}</dd></div>
        </dl>
      </div>
    </div>
    <RenderView filter={view} />
  </div>

  <LotSide label="Activité">
    <section class="ls-sec">
      <h3>Machine</h3>
      <div class="rr-chart" title={speedTip}>
        <div><b>Vitesse</b><span class="dim">{encoder.paused ? "en pause" : liveSpeed === null ? "—" : `${frNum(liveSpeed, 1)}×`}</span></div>
        <LiveChart series={charts.speed} />
      </div>
      {#each machineLines as r (r.id)}
        {#if r.id === "cpu" || r.id === "gpu" || r.id === "encoder"}
          <div class="rr-chart" title="{r.title} (courbe : utilisation)">
            <div><b>{r.label}</b><span class="dim">{r.value}</span></div>
            <LiveChart series={charts[r.id]} max={100} />
          </div>
        {:else}
          <div class="ls-row" title={r.title}><span class="dim">{r.label}</span><span class:dim={r.unavailable}>{r.value}</span></div>
        {/if}
      {/each}
    </section>
    <section class="ls-sec" title={disk?.title}>
      <h3>Stockage</h3>
      {#each disk?.volumes ?? [] as v (v.name)}
        <div class="rr-disk">
          <div class="ls-row"><b>{v.name}</b><span class="dim">{v.text}</span></div>
          {#if v.usedPct !== null}
            <div class="rr-bar" role="meter" aria-label="Espace occupé sur {v.name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(v.usedPct)}>
              <span class="rr-fill rr-fill--{v.tone}" style:width="{v.usedPct}%"></span>
            </div>
          {/if}
        </div>
      {:else}
        <div class="ls-row dim">Espace libre indisponible</div>
      {/each}
    </section>
    <section class="ls-sec">
      <h3>Lot</h3>
      <div class="ls-row" title="Espace gagné sur les fichiers terminés{savedTotal !== null && savedTotal > 0 && b.savedMb >= 0 ? `, sur ≈ ${formatSize(savedTotal)} pour le lot entier` : ''}">
        <span class="dim">{b.savedMb < 0 ? "Espace perdu" : "Économisé"}</span>
        <b class:ok={b.savedMb > 0} class:warn={b.savedMb < 0}>{b.savedPct === null ? "—" : formatSize(Math.abs(b.savedMb))}</b></div>
      {#if b.failed > 0}<div class="ls-row"><span class="dim">Échecs</span><b class="err">{b.failed}</b></div>{/if}
      <!-- Même libellé que la revue avant encodage. -->
      <div class="ls-set"><span>À la fin du lot</span>
        <Select options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin du lot" /></div>
    </section>
  </LotSide>
</section>

{#if menu}
  <Menu x={menu.x} y={menu.y} anchor="element" alignEnd label="Actions du fichier en cours" onclose={() => (menu = null)}>
    {#if (p?.file_total ?? 0) > 1}
      <MenuItem reserve="check" disabled={encoder.paused || !cur} note={encoder.paused ? "Reprenez l'encodage d'abord" : undefined}
        onclick={() => pick(() => void encoder.skipEncoding())}>Passer au fichier suivant</MenuItem>
    {/if}
    <MenuItem reserve="check" disabled={!cur} onclick={() => pick(() => { if (cur) inspector.showFileInfos(cur.path); })}>Afficher dans l'inspecteur</MenuItem>
    <MenuSeparator />
    <MenuItem checkbox checked={spoilerGuard.renderBlur} disabled={spoilerGuard.renderHidden} onclick={() => pick(() => spoilerGuard.toggleRenderBlur())}>Flouter l'aperçu</MenuItem>
    <MenuItem checkbox checked={spoilerGuard.renderHidden} onclick={() => pick(() => spoilerGuard.toggleRenderHidden())}>Masquer l'aperçu</MenuItem>
  </Menu>
{/if}

<style>
  /* Cadre, panneaux et panneau de droite : lot.css. */
  .rr-card { display: grid; grid-template-columns: minmax(260px, min(38%, 440px)) minmax(0, 1fr); margin-bottom: var(--sp-5); overflow: hidden; }
  .rr-frame { position: relative; display: grid; place-items: center; overflow: hidden; background: var(--color-track); color: var(--color-subtext); }
  /* Au moins 16:9 ; plus haute si le texte à côté l'est : l'image la remplit, sans déborder sur lui. */
  .rr-frame::before { content: ""; width: 100%; aspect-ratio: 16 / 9; }
  .rr-frame > :global(*), .rr-frame::before { grid-area: 1 / 1; }
  .rr-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .rr-frame img.rr-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .rr-frame img.rr-cover { object-fit: contain; }
  .rr-chip { position: absolute; left: var(--sp-4); bottom: var(--sp-4); padding: var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg); font-size: var(--fs-2xs); }
  .rr-body { display: flex; flex-direction: column; min-width: 0; padding: var(--sp-5) var(--sp-5) var(--sp-5) var(--sp-6); }
  .rr-top { display: flex; align-items: flex-start; gap: var(--sp-4); }
  .rr-top :global(.rr-act) { flex: none; width: var(--ctl-h-md); min-width: 0; padding: 0; }
  .rr-names { flex: 1 1 0; min-width: 0; }
  .rr-names p { margin: 0; }
  .rr-name { display: flex; min-width: 0; margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; white-space: nowrap; }
  .rr-ep { flex: none; }
  .rr-line { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-5); margin-top: auto; padding-top: var(--sp-4); }
  .rr-pct { font-family: var(--font-display); font-size: 26px; line-height: 1.2; }
  .rr-bar { height: var(--sp-4); margin: var(--sp-3) 0; border-radius: var(--radius-full); background: var(--color-track); overflow: hidden; }
  .rr-fill { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .rr-fill--paused, .rr-fill--warn { background: var(--color-warning); }
  .rr-fill--err { background: var(--color-danger); }
  .rr-details { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--sp-3) var(--sp-6); margin: auto 0 0; padding-top: var(--sp-4); }
  .rr-details dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rr-details dd { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; white-space: nowrap; }

  .rr-chart { margin-bottom: var(--sp-5); }
  .rr-chart > div { display: flex; justify-content: space-between; gap: var(--sp-5); margin-bottom: var(--sp-2); white-space: nowrap; }
  .rr-chart b { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .rr-disk { margin-bottom: var(--sp-4); }
  .rr-disk .rr-bar { height: var(--sp-2); margin: var(--sp-1) 0 0; }
</style>
