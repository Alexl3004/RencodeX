<!--
  RunReview — « Lot en cours », affiché À LA PLACE de la file (colonne centrale) pendant un encodage, comme la revue avant
  encodage et la synthèse de fin dont il reprend la grammaire (bandeau à chiffres, groupes en carte, tableau du lot) ;
  l'inspecteur reste à droite. Remplace le panneau Lot posé par-dessus le bas de la file.
    · bandeau : « Lot en cours » (ou « Lot en pause »), chiffres du lot, « Retour à la file » (Échap) ;
      Pause, Passer et Annuler restent dans la barre du bas (pas de doublon) ;
    · deux cartes égales : En ce moment (vignette de la source rafraîchie ~10 s, fichier, avancement, bascules anti-spoil)
      et Bilan en direct (économisé, vitesse, fin estimée, espace libre des disques écrits, échecs, action à la fin) ;
    · carte Machine : températures et charges du processeur et de la carte graphique, encodeur, mémoires (relevé toutes les
      2 s, tant que la vue est affichée) ; à côté des deux autres si la place le permet, sinon dessous sur toute la largeur ;
    · alerte sous les cartes si l'espace restant devient juste ou insuffisant pour finir le lot (rien ne bloque) ;
    · le lot, fichier par fichier (RenderView).
  S'ouvre au lancement si « Lot en cours au lancement » est actif (`encoder.batchRunAuto`), ou par l'état du lot dans la
  barre du bas (`renderView`). Ne calcule rien de métier : mêmes modèles que l'ancien panneau (renderModel, batchRun).
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { CircleAlert, EyeOff, ImageOff, TriangleAlert } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import RenderView from "#components/encoding/RenderView.svelte";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { fetchDiskReport } from "#lib/stores/encoding/diskSpace";
  import { liveDiskJobs, liveDiskView, type LiveDiskView } from "#lib/encoding/liveDisk";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { shortcutsStore } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { toTimestamp } from "#lib/inspector/previewModel";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import { computeTotalPercent } from "#lib/stores/encoding/progressView";
  import { bilan } from "#lib/encoding/renderModel";
  import { MACHINE_POLL_MS, machineRows, type MachineSample } from "#lib/encoding/machineView";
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
    const done = files.filter((f) => f.status === "done" && f.result && f.result.encode_secs > 0 && f.duration_secs > 0);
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

  // ── Machine : un relevé toutes les 2 s, jamais deux à la fois, aucun si la fenêtre est réduite. Le backend rend les
  // pilotes tout seul quand les demandes cessent. ──
  let machine = $state<MachineSample | null | undefined>(undefined);
  $effect(() => {
    let alive = true;
    let busy = false;
    const read = async () => {
      if (busy || document.hidden) return;
      busy = true;
      const s = await invoke<MachineSample>("read_machine_sensors").catch(() => null);
      busy = false;
      if (alive) machine = s;
    };
    void read();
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
      {#if p && p.file_total > 1}<div><dt>Avancement</dt><dd>{totalPct} %</dd></div>{/if}
      {#if batchRun.startedAt !== null}<div><dt>Démarré à</dt><dd>{clock(batchRun.startedAt)}</dd></div>{/if}
      <div><dt>Fin estimée</dt><dd>{endMs ? clock(endMs) : "—"}</dd></div>
    </dl>
    <span class="rv-gap"></span>
    <Button size="md" onclick={close} title="Revenir à la file (Échap) ; l'encodage continue">Retour à la file</Button>
  </header>

  <div class="rv-scroll">
    <div class="rv-settings">
      <!-- Maquette A : deux cartes de même largeur et même hauteur. -->
      <div class="rv-group" role="group" aria-labelledby="rr-g1">
        <span class="rv-group-title" id="rr-g1">En ce moment</span>
        {#if cur}
          <div class="rr-now">
            <div class="rr-frame">
              {#if showFrame && spoilerGuard.renderHidden && coverUrl}
                <img use:fadeIn class="rr-cover" src={coverUrl} alt="Affiche de l'œuvre" draggable="false" onerror={() => (coverFailed = coverUrl)} />
              {:else if showFrame && frame}
                <img class:rr-veiled={spoilerGuard.renderBlur} src={frame} alt="Image de la source à {mmss(frameSec)}{spoilerGuard.renderBlur ? ' (floutée)' : ''}" draggable="false" />
                <span class="rr-chip">{mmss(frameSec)} / {mmss(cur.duration_secs)}</span>
              {/if}
            </div>
            <div class="rr-now-rows">
              <div class="rv-set"><span>Fichier</span><span class="rv-val rr-name" title={curName}>{curName}</span></div>
              <div class="rv-set"><span>Avancement</span><span class="rv-val rv-strong">{p ? `${Math.floor(p.percent)} %` : "—"}{p && p.speed > 0.05 ? ` · ${frNum(p.speed, 1)}×` : ""}</span></div>
              <div class="rv-set"><span>Aperçu</span>
                <span class="rr-tools">
                  <Button size="sm" variant="ghost" class="rr-tool" aria-pressed={spoilerGuard.renderBlur} disabled={spoilerGuard.renderHidden}
                    title={spoilerGuard.renderBlur ? "Ne plus flouter l'aperçu" : "Flouter l'aperçu (anti-spoil)"} aria-label="Flouter l'aperçu" onclick={() => spoilerGuard.toggleRenderBlur()}>
                    <EyeOff class="ico" aria-hidden="true" />
                  </Button>
                  <Button size="sm" variant="ghost" class="rr-tool" aria-pressed={spoilerGuard.renderHidden}
                    title={spoilerGuard.renderHidden ? "Afficher l'aperçu" : "Masquer l'aperçu (affiche de l'œuvre si détectée)"} aria-label="Masquer l'aperçu" onclick={() => spoilerGuard.toggleRenderHidden()}>
                    <ImageOff class="ico" aria-hidden="true" />
                  </Button>
                </span></div>
            </div>
          </div>
        {:else}
          <p class="rr-wait">{batchRun.timeline ? "Passage au fichier suivant…" : "Démarrage du lot…"}</p>
        {/if}
      </div>
      <div class="rv-group" role="group" aria-labelledby="rr-g2">
        <span class="rv-group-title" id="rr-g2">Bilan en direct</span>
        <div class="rv-set" title="Espace gagné sur les fichiers terminés, sur l'économie estimée du lot entier (taux de compression des terminés)">
          <span>{b.savedMb < 0 ? "Espace perdu" : "Économisé"}</span>
          <span class="rv-val rv-strong" class:rv-ok={b.savedMb > 0} class:rv-warn={b.savedMb < 0}>{b.savedPct === null ? "—" : `${formatSize(Math.abs(b.savedMb))}${savedTotal !== null && savedTotal > 0 && b.savedMb >= 0 ? ` sur ≈ ${formatSize(savedTotal)}` : ""}`}</span></div>
        <div class="rv-set"><span>Vitesse moyenne</span><span class="rv-val">{avgSpeed === null ? "—" : `${frNum(avgSpeed, 1)}×`}</span></div>
        <div class="rv-set" title={disk?.title}><span>Espace libre</span>
          <span class="rv-val" class:rv-warn={disk?.tone === "warn"} class:rv-err={disk?.tone === "err"}>{disk?.text ?? "—"}</span></div>
        {#if b.failed > 0}<div class="rv-set"><span>Échecs</span><span class="rv-val rv-strong rv-err">{b.failed}</span></div>{/if}
        <!-- Même libellé que la revue avant encodage ; « Fin estimée » est déjà dans l'en-tête. -->
        <div class="rv-set"><span>À la fin du lot</span>
          <Select class="rr-end" options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin du lot" /></div>
      </div>
      <div class="rv-group rr-machine" role="group" aria-labelledby="rr-g3">
        <span class="rv-group-title" id="rr-g3">Machine</span>
        <div class="rr-machine-rows">
          {#each machineRows(machine) as r (r.id)}
            <div class="rv-set" title={r.title}><span>{r.label}</span><span class="rv-val" class:rr-dim={r.unavailable}>{r.value}</span></div>
          {/each}
        </div>
      </div>
    </div>

    {#if disk?.alert}
      <!-- Même forme que les points d'attention de la revue avant encodage. -->
      <ul class="rv-alerts" aria-label="Points d'attention du lot">
        <li class="rv-alert rv-alert--{disk.tone === 'err' ? 'error' : 'warn'}" title={disk.title}>
          {#if disk.tone === "err"}<CircleAlert class="ico-sm" aria-hidden="true" />{:else}<TriangleAlert class="ico-sm" aria-hidden="true" />{/if}
          <b>{disk.alert.title}</b><span class="rv-alert-detail">{disk.alert.detail}</span>
        </li>
      </ul>
    {/if}

    <span class="rv-common-title">Le lot, fichier par fichier</span>
    <RenderView />
  </div>
</section>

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

  .rv { --rr-thumb-w: 176px; } /* vignette de la maquette A (≈ 176 × 99) */
  .rv-scroll { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; container: rv / inline-size; }
  .rv-settings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: stretch; gap: var(--sp-6); padding: var(--sp-6) var(--sp-7) 0; }
  .rv-group {
    display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; padding: var(--sp-5) var(--sp-6) var(--sp-6);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .rv-group-title { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); padding-bottom: var(--sp-2); }
  .rv-set { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); min-height: var(--ctl-h-md); font-size: var(--fs-body-lg); color: var(--color-text); }
  .rv-set > span:first-child { flex: none; white-space: nowrap; }
  .rv-val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rv-strong { font-weight: 600; }
  .rv-common-title { padding: var(--sp-6) var(--sp-7) var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }

  /* En ce moment : vignette 16:9 de la source à gauche (anti-spoil : floutée ou remplacée par l'affiche), lignes à droite. */
  .rr-now { display: flex; align-items: flex-start; gap: var(--sp-6); min-width: 0; }
  .rr-now-rows { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
  .rr-frame { flex: none; width: var(--rr-thumb-w); position: relative; aspect-ratio: 16 / 9; border-radius: var(--r-ctl); overflow: hidden; background: var(--color-track); }
  .rr-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rr-frame img.rr-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .rr-frame img.rr-cover { object-fit: contain; }
  .rr-chip { position: absolute; left: var(--sp-3); bottom: var(--sp-3); padding: var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; }
  .rr-tools { display: flex; gap: var(--sp-2); }
  .rr-tools :global(.rr-tool) { padding: var(--sp-2); min-width: 0; }
  :global(.rr-end) { width: 180px; }
  /* Machine : sous les deux cartes, ses lignes se répartissent en colonnes ; à côté d'elles dès qu'il y a la place. */
  .rr-machine { grid-column: 1 / -1; }
  .rr-machine-rows { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 0 var(--sp-7); }
  .rr-dim { color: var(--color-subtext); }
  @container rv (min-width: 1200px) {
    .rv-settings { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .rr-machine { grid-column: auto; }
    .rr-machine-rows { grid-template-columns: minmax(0, 1fr); }
  }
  .rr-wait { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }
</style>
