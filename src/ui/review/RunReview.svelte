<!--
  RunReview — « Lot en cours », affiché À LA PLACE de la file (colonne centrale) pendant un encodage, comme la revue avant
  encodage et la synthèse de fin dont il reprend la grammaire (bandeau à chiffres, groupes en carte, tableau du lot) ;
  l'inspecteur reste à droite. Remplace le panneau Lot posé par-dessus le bas de la file.
  Disposition de la page « Téléchargements » d'Epic Games (ALE-116), avec les couleurs et composants de l'app :
    · bandeau : « Lot en cours » (ou « Lot en pause »), chiffres du lot, « Retour à la file » (Échap) ;
    · carte du fichier en cours : vignette de la source (rafraîchie ~10 s), nom, avancement, temps restant, tailles ;
      Pause, Annuler et menu « … » (fichier suivant, inspecteur, anti-spoil de la vignette) ;
    · les autres fichiers du lot (RenderView) ;
    · panneau latéral : Activité (courbes des 2 dernières minutes et mémoires, relevé toutes les 2 s tant que la vue est
      affichée), Stockage (une barre par disque écrit), Lot (économisé, échecs, action à la fin). Sous la liste si la
      place manque ;
    · alerte en haut si l'espace restant devient juste ou insuffisant pour finir le lot (rien ne bloque).
  S'ouvre au lancement si « Lot en cours au lancement » est actif (`encoder.batchRunAuto`), ou par l'état du lot dans la
  barre du bas (`renderView`). Ne calcule rien de métier : mêmes modèles que l'ancien panneau (renderModel, batchRun).
-->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { CircleAlert, Ellipsis, ImageOff, Pause, Play, TriangleAlert, X } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator, Select } from "#components/base";
  import LiveChart from "#components/encoding/LiveChart.svelte";
  import RenderView from "#components/encoding/RenderView.svelte";
  import ShowInspectorButton from "#components/inspector/ShowInspectorButton.svelte";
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
  import { toTimestamp } from "#lib/inspector/previewModel";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import { computeTotalPercent, isSpeedKnown } from "#lib/stores/encoding/progressView";
  import { bilan, doneRatio, durText, encodedSoFar, fileLabel } from "#lib/encoding/renderModel";
  import { MACHINE_POLL_MS, machineRows, type MachineSample } from "#lib/encoding/machineView";
  import type { HardwareInfo } from "#lib/stores/app/hardwareModel";
  import { pushSample, type Series } from "#lib/encoding/liveSeries";
  import { clock } from "#lib/encoding/batchTimeline";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";

  const p = $derived(encoder.progress);
  const title = $derived(encoder.paused ? "Lot en pause" : "Lot en cours");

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
  $effect(() => {
    const f = cur;
    if (!f || spoilerGuard.renderHidden) { frame = null; return; }
    let alive = true;
    let busy = false;
    const grab = async () => {
      if (busy || !alive) return;
      busy = true;
      const sec = Math.max(1, Math.floor((f.duration_secs || 0) * ((encoder.progress?.percent ?? 0) / 100)));
      try {
        const src = toJpegDataUri(await invoke<string>("generate_thumbnail", { path: f.path, timestamp: toTimestamp(sec) }));
        if (alive) { frame = src; frameSec = sec; }
      } catch { /* aperçu indisponible : l'image précédente reste */ }
      busy = false;
    };
    void grab();
    const id = setInterval(() => void grab(), 10_000);
    return () => { alive = false; clearInterval(id); };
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

<section class="rv" aria-label={title}>
  <header class="rv-head">
    <h2 class="rv-title">{title}</h2>
    <dl class="rv-stats">
      <div><dt>Fichiers</dt><dd>{p ? `${p.file_index + 1} sur ${p.file_total}` : `${files.length}`}</dd></div>
      {#if p && p.file_total > 1}<div><dt>Lot</dt><dd>{totalPct} %</dd></div>{/if}
      <div title={batchRun.startedAt !== null ? `Démarré à ${clock(batchRun.startedAt)}` : undefined}><dt>Fin estimée</dt><dd>{endMs ? clock(endMs) : "—"}</dd></div>
    </dl>
    <span class="rv-gap"></span>
    <Button size="md" onclick={close} title="Revenir à la file (Échap) ; l'encodage continue">Retour à la file</Button>
    <ShowInspectorButton />
  </header>

  <div class="rv-scroll">
    {#if disk?.alert}
      <!-- Même forme que les points d'attention de la revue avant encodage. -->
      <ul class="rv-alerts" aria-label="Points d'attention du lot">
        <li class="rv-alert rv-alert--{disk.tone === 'err' ? 'error' : 'warn'}" title={disk.title}>
          {#if disk.tone === "err"}<CircleAlert class="ico-sm" aria-hidden="true" />{:else}<TriangleAlert class="ico-sm" aria-hidden="true" />{/if}
          <b>{disk.alert.title}</b><span class="rv-alert-detail">{disk.alert.detail}</span>
        </li>
      </ul>
    {/if}

    <div class="rr-main">
      <div class="rr-files">
        <div class="rr-card" role="group" aria-label="Fichier en cours">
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
              <span class="rr-name" title={curName || undefined}>
                {#if curLabel}<span class="rr-work">{curLabel.work}</span>{#if curLabel.episode}<span class="rr-ep">&nbsp;· {curLabel.episode}</span>{/if}
                {:else}<span class="rr-work rr-dim">{batchRun.timeline && p ? "Passage au fichier suivant…" : "Démarrage du lot…"}</span>{/if}
              </span>
              <span class="rr-actions">
                <Button size="md" class="rr-act" aria-label={encoder.paused ? "Reprendre" : "Pause"} title={withShortcut(encoder.paused ? "Reprendre l'encodage" : "Mettre en pause", "pause-resume")}
                  onclick={() => (encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding())}>
                  {#if encoder.paused}<Play class="ico" aria-hidden="true" />{:else}<Pause class="ico" aria-hidden="true" />{/if}
                </Button>
                <Button size="md" class="rr-act" aria-label="Annuler" title="Annuler l'encodage du lot" onclick={() => void confirmCancelEncoding()}><X class="ico" aria-hidden="true" /></Button>
                <Button size="md" variant="ghost" class="rr-act" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={!!menu} onclick={openMenu}><Ellipsis class="ico" aria-hidden="true" /></Button>
              </span>
            </div>
            <div class="rr-bar" role="progressbar" aria-label="Avancement du fichier en cours" aria-valuemin="0" aria-valuemax="100" aria-valuenow={cur ? Math.floor(curPct) : 0}>
              <span class="rr-fill" class:rr-fill--paused={encoder.paused} style:width="{cur ? curPct : 0}%"></span>
            </div>
            <div class="rr-line">
              <b>{encoder.paused ? "En pause" : "Encodage"}</b>
              {#if cur}<span class="rr-dim">{Math.floor(curPct)} %{curLeft ? ` · ${curLeft} restantes` : " · temps restant en cours de calcul"}</span>{/if}
            </div>
            <div class="rr-details">
              <span><span class="rr-dim">Source</span> <b>{cur && cur.size_mb > 0 ? formatSize(cur.size_mb) : "—"}</b></span>
              <span title="Taille déjà écrite, sur la taille finale estimée"><span class="rr-dim">Encodé</span>
                <b>{curSize?.doneMb != null ? formatSize(curSize.doneMb) : "—"}{curSize?.totalMb != null ? ` / ≈ ${formatSize(curSize.totalMb)}` : ""}</b></span>
            </div>
          </div>
        </div>
        <RenderView />
      </div>

      <aside class="rr-panel" aria-label="Activité et stockage">
        <section class="rr-sec">
          <h3>Activité</h3>
          <div class="rr-sec-body">
            <div class="rr-chart" title="Vitesse d'encodage par rapport à la lecture{avgSpeed !== null ? ` ; moyenne du lot : ${frNum(avgSpeed, 1)}×` : ''}">
              <div><b>Vitesse</b><span class="rr-dim">{encoder.paused ? "en pause" : liveSpeed === null ? "—" : `${frNum(liveSpeed, 1)}×`}</span></div>
              <LiveChart series={charts.speed} />
            </div>
            {#each machineLines as r (r.id)}
              {#if r.id === "cpu" || r.id === "gpu" || r.id === "encoder"}
                <div class="rr-chart" title="{r.title} (courbe : utilisation)">
                  <div><b>{r.label}</b><span class="rr-dim">{r.value}</span></div>
                  <LiveChart series={charts[r.id]} max={100} />
                </div>
              {:else}
                <div class="rr-row" title={r.title}><span class="rr-dim">{r.label}</span><span class:rr-dim={r.unavailable}>{r.value}</span></div>
              {/if}
            {/each}
          </div>
        </section>
        <section class="rr-sec">
          <h3>Stockage</h3>
          <div class="rr-sec-body" title={disk?.title}>
            {#each disk?.volumes ?? [] as v (v.name)}
              <div class="rr-disk">
                <div class="rr-row"><b>{v.name}</b><span class="rr-dim">{v.text}</span></div>
                {#if v.usedPct !== null}
                  <div class="rr-bar" role="meter" aria-label="Espace occupé sur {v.name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(v.usedPct)}>
                    <span class="rr-fill rr-fill--{v.tone}" style:width="{v.usedPct}%"></span>
                  </div>
                {/if}
              </div>
            {:else}
              <div class="rr-row rr-dim">Espace libre indisponible</div>
            {/each}
          </div>
        </section>
        <section class="rr-sec">
          <h3>Lot</h3>
          <div class="rr-sec-body">
            <div class="rr-row" title="Espace gagné sur les fichiers terminés{savedTotal !== null && savedTotal > 0 && b.savedMb >= 0 ? `, sur ≈ ${formatSize(savedTotal)} pour le lot entier` : ''}">
              <span class="rr-dim">{b.savedMb < 0 ? "Espace perdu" : "Économisé"}</span>
              <b class:rv-ok={b.savedMb > 0} class:rv-warn={b.savedMb < 0}>{b.savedPct === null ? "—" : formatSize(Math.abs(b.savedMb))}</b></div>
            {#if b.failed > 0}<div class="rr-row"><span class="rr-dim">Échecs</span><b class="rv-err">{b.failed}</b></div>{/if}
            <!-- Même libellé que la revue avant encodage. -->
            <div class="rr-row"><span class="rr-dim">À la fin du lot</span>
              <Select class="rr-end" options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin du lot" /></div>
          </div>
        </section>
      </aside>
    </div>
  </div>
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
  /* Même grammaire que la revue avant encodage et la synthèse de fin : bandeau, groupes en carte, tableau. */
  .rv { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .rv-head {
    flex: none; display: flex; align-items: center; gap: var(--sp-6); min-height: 64px; padding: var(--sp-4) var(--sp-7);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .rv-head :global(.btn) { flex: none; }
  .rv-title { margin: 0 var(--sp-6) 0 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .rv-stats { display: flex; gap: var(--sp-7); margin: 0; min-width: 0; overflow: hidden; }
  .rv-stats div { display: flex; flex-direction: column; gap: 1px; white-space: nowrap; }
  .rv-stats dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rv-stats dd { margin: 0; font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rv-gap { flex: 1 1 auto; }
  .rv-ok { color: var(--color-success) !important; }
  .rv-warn { color: var(--color-warning) !important; }
  .rv-err { color: var(--color-danger) !important; }
  /* Alerte d'espace disque : mêmes règles que les points d'attention de la revue avant encodage (StartReview). */
  .rv-alerts { list-style: none; margin: 0; padding: var(--sp-5) var(--sp-7) 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .rv-alert {
    display: flex; align-items: center; gap: var(--sp-4); min-height: 36px; padding: 0 var(--sp-3) 0 var(--sp-5);
    border-radius: var(--r-ctl); background: var(--tint-neutral); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .rv-alert--error { background: var(--tint-danger); }
  .rv-alert--warn { background: var(--tint-warning); }
  .rv-alert b { flex: none; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .rv-alert-detail { flex: 1 1 auto; min-width: 0; margin-left: var(--sp-5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rv-alert > :global(svg) { flex: none; width: 18px; height: 18px; color: var(--color-subtext); }
  .rv-alert--error > :global(svg) { color: var(--color-danger); }
  .rv-alert--warn > :global(svg) { color: var(--color-warning); }

  .rv { --rr-thumb-w: 208px; container: rv / inline-size; }
  .rv-scroll { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .rr-main { display: grid; grid-template-columns: minmax(0, 1fr) clamp(240px, 28cqi, 340px); align-items: start; gap: var(--sp-7); padding: var(--sp-6) var(--sp-7) var(--sp-7); }
  .rr-files { min-width: 0; }
  .rr-dim { color: var(--color-subtext); font-weight: 400; }
  .rr-main b { font-weight: 600; }

  /* Carte du fichier en cours : vignette sur toute la hauteur, puis nom et actions, barre, état, tailles. */
  .rr-card {
    display: grid; grid-template-columns: var(--rr-thumb-w) minmax(0, 1fr); overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .rr-frame { position: relative; display: flex; align-items: center; justify-content: center; min-height: 132px; overflow: hidden; background: var(--color-track); color: var(--color-subtext); }
  .rr-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .rr-frame img.rr-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .rr-frame img.rr-cover { object-fit: contain; }
  .rr-chip { position: absolute; left: var(--sp-3); bottom: var(--sp-3); padding: var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; }
  .rr-body { display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; padding: var(--sp-5) var(--sp-6); font-size: var(--fs-body); font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rr-top { display: flex; align-items: center; gap: var(--sp-5); min-width: 0; }
  .rr-name { flex: 1 1 0; display: flex; min-width: 0; font-size: var(--fs-subtitle); font-weight: 600; white-space: nowrap; }
  .rr-work { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .rr-ep { flex: none; }
  .rr-actions { flex: none; display: flex; gap: var(--sp-3); }
  .rr-actions :global(.rr-act) { width: var(--ctl-h-md); min-width: 0; padding: 0; }
  .rr-bar { height: var(--sp-3); border-radius: var(--sp-2); background: var(--color-track); overflow: hidden; }
  .rr-fill { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .rr-fill--paused, .rr-fill--warn { background: var(--color-warning); }
  .rr-fill--err { background: var(--color-danger); }
  .rr-line, .rr-details { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); }
  .rr-details { gap: var(--sp-1) var(--sp-6); margin-top: auto; padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }

  /* Panneau latéral : une seule surface, trois parties séparées par leur titre. */
  .rr-panel { min-width: 0; overflow: hidden; background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); font-size: var(--fs-body); font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rr-sec h3 { margin: 0; padding: var(--sp-4) var(--sp-6); font-size: var(--fs-body-lg); font-weight: 600; background: var(--color-layer-2); }
  .rr-sec-body { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-5) var(--sp-6); }
  .rr-chart { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: center; gap: var(--sp-5); }
  .rr-chart > div { display: flex; flex-direction: column; min-width: 0; }
  .rr-chart > div > b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rr-chart > div > span { font-size: var(--fs-xs); }
  .rr-row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); min-width: 0; white-space: nowrap; }
  .rr-disk { display: flex; flex-direction: column; gap: var(--sp-3); }
  .rr-panel :global(.rr-end) { flex: 0 1 160px; min-width: 0; }

  /* Place comptée : le panneau passe sous la liste, ses trois parties côte à côte tant qu'elles tiennent. */
  @container rv (max-width: 759px) {
    .rr-main { grid-template-columns: minmax(0, 1fr); }
    .rr-panel { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto 1fr; }
    .rr-sec:first-child { grid-row: span 2; }
    .rv-title { margin-right: 0; }
    .rv-stats { gap: var(--sp-6); }
    .rr-card { --rr-thumb-w: 160px; }
  }
</style>
