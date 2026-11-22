<!--
  RenderView — vue « Rendu » de la colonne centrale pendant un encodage (à la place de la file, restée montée).
    · barre : bascule File d'attente / Rendu, lot (n fichiers, démarrage), « Ouvrir au lancement » ;
    · fichier en cours : image de la SOURCE à la position atteinte (aperçu existant, rafraîchi ~10 s), nom, détail,
      % et barre, restant du fichier, vitesse, taille estimée (taux des terminés), fin du lot ; « Ignorer ce fichier » ;
    · frise du lot (BatchTimeline, version large) ;
    · tableau du lot : épisode, fichier, état, durée vidéo, temps d'encodage, taille avant → après, gain. Clic : sélection,
      double-clic / Entrée : le fichier dans la file ; clic droit / Maj+F10 : menu du fichier ; ↑ ↓ Début Fin.
  Lecture seule : Pause / Annuler restent dans la barre du bas. Le bilan du lot est à droite (RenderSummary).
  Lot terminé (« Bilan ») : l'en-tête du fichier en cours laisse place au verdict (ton du pire état, n encodés sur N,
  dossier de sortie) et aux chiffres du lot (espace gagné, gain, durée) ; la colonne « État » devient « Résultat » et
  les lignes à voir portent un liseré de couleur. Les actions sont à droite (RenderSummary, « Et maintenant »).
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { EyeOff, ImageOff, SkipForward } from "@lucide/svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { Button, Segmented, Switch } from "#components/base";
  import BatchTimeline from "./BatchTimeline.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { bilanVerdict, doneRatio, estimateOutputMb, outputFolder, rowState, rowTime, shortSecs } from "#lib/encoding/renderModel";
  import { buildBatchSummary, type BatchRowKind } from "#lib/stores/encoding/batchSummary";
  import { revealPath } from "#lib/revealPath";
  import { formatTime } from "#lib/utils";
  import { tileMeta } from "#lib/fileTable/gridModel";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { toTimestamp } from "#lib/inspector/previewModel";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";

  const t = $derived(batchRun.timeline);
  const p = $derived(encoder.progress);
  const byPath = $derived(new Map(encoder.files.map((f) => [f.path, f] as const)));
  const batchFiles = $derived(t ? t.blocks.flatMap((b) => byPath.get(b.path) ?? []) : []);
  const runBlock = $derived(t?.blocks.find((b) => b.state === "run") ?? null);
  const cur = $derived<AppFile | null>(runBlock ? (byPath.get(runBlock.path) ?? null) : null);
  const ratio = $derived(doneRatio(batchFiles));
  const estMb = $derived(cur ? estimateOutputMb(cur.size_mb, ratio) : null);
  const detail = $derived.by(() => {
    if (!cur) return "";
    const preset = filePresetCell(encoder.filePresetState(cur), "", null).text;
    return [tileMeta(cur).info, preset].filter(Boolean).join(" · ");
  });

  // ── Image de la source à la position atteinte (rafraîchie ~10 s, jamais plus d'une demande à la fois) ──
  let frame = $state<string | null>(null);
  let frameSec = $state(0);
  $effect(() => {
    const f = cur;
    // Aperçu masqué (anti-spoil) : aucune image demandée.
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
  // ── Anti-spoil : aperçu masqué → affiche TMDB de l'œuvre si détectée, sinon pas de colonne image ──
  const coverRef = $derived(cur ? workTmdbRef([cur]) : null);
  const coverState = $derived(posters.get(coverRef));
  let coverFailed = $state<string | null>(null);
  const coverUrl = $derived(coverState?.status === "ok" && coverState.url !== coverFailed ? coverState.url : null);
  $effect(() => { if (coverRef && spoilerGuard.renderHidden) posters.request(coverRef); });
  const showFrame = $derived(!spoilerGuard.renderHidden || !!coverUrl);
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // ── Bilan (lot terminé) : mêmes calculs que la fenêtre « Synthèse du lot » ──
  const isBilan = $derived(renderView.isBilan);
  const sv = $derived(isBilan && encoder.summary ? buildBatchSummary(encoder.summary) : null);
  const kindByPath = $derived(new Map((sv?.rows ?? []).map((r) => [r.path, r] as const)));
  const verdict = $derived(sv ? bilanVerdict(sv) : null);
  const folder = $derived(
    isBilan && encoder.summary ? outputFolder(encoder.summary.files.filter((r) => r.status === "ok").map((r) => r.output_path ?? "")) : null,
  );
  const ALERT: Partial<Record<BatchRowKind, string>> = { error: "err", warning: "warn", skipped: "warn" };

  const VIEW_OPTIONS = $derived([{ id: "queue", label: "File d'attente" }, { id: "render", label: isBilan ? "Bilan" : "Rendu" }]);

  // ── Tableau : sélection, clavier, menus ──
  let selected = $state<string | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  function revealInQueue(path: string) {
    inspector.setFocusedPath(path);
    renderView.show(false);
  }
  function openMenu(e: MouseEvent, path: string) {
    e.preventDefault();
    selected = path;
    window.dispatchEvent(new CustomEvent("queue:file-menu", { detail: { x: e.clientX, y: e.clientY, path } }));
  }
  function onRowKey(e: KeyboardEvent, path: string) {
    if (!t) return;
    const i = t.blocks.findIndex((b) => b.path === path);
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(t.blocks.length - 1, i + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = t.blocks.length - 1;
    else if (e.key === "Enter") { e.preventDefault(); revealInQueue(path); return; }
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    selected = t.blocks[next].path;
    listEl?.querySelector<HTMLElement>(`[data-rd-path="${CSS.escape(selected)}"]`)?.focus();
  }
  const tabRow = $derived(selected ?? runBlock?.path ?? t?.blocks[0]?.path ?? null);
</script>

<section class="rd" aria-label={isBilan ? "Bilan du lot terminé" : "Rendu du lot en cours"}>
  <header class="rd-bar">
    <Segmented compact label="Affichage" options={VIEW_OPTIONS} value="render" onchange={(v) => renderView.show(v === "render")} />
    <span class="rd-bar-meta">Lot de {t?.blocks.length ?? 0} fichiers{isBilan && batchRun.startedAt && batchRun.endedAt ? ` · ${clock(batchRun.startedAt)} → ${clock(batchRun.endedAt)}` : batchRun.startedAt ? ` · démarré ${clock(batchRun.startedAt)}` : ""}</span>
    <span class="rd-gap"></span>
    <label class="rd-auto"><span>Ouvrir au lancement</span><Switch checked={renderView.autoOpen} onchange={(v) => renderView.setAutoOpen(v)} label="Ouvrir la vue Rendu au lancement d'un lot" /></label>
  </header>

  <div class="rd-scroll">
    {#if isBilan}
      <div class="rd-bilan">
        <div class="rd-names">
          <span class="rd-kicker rd-tone--{verdict?.tone ?? 'ok'}">{verdict?.kicker ?? "Lot terminé"}</span>
          <span class="rd-title">{verdict?.title ?? `${t?.blocks.length ?? 0} fichiers`}</span>
          {#if folder}
            <span class="rd-detail">Sortie :
              <Button variant="ghost" size="sm" class="rd-folder" title="Ouvrir dans l'Explorateur" onclick={() => void revealPath(folder.dir)}>{folder.dir}</Button>{folder.multiple ? " (plusieurs dossiers)" : ""}
            </span>
          {/if}
        </div>
        {#if sv}
          <dl class="rd-kv rd-kv--bilan">
            <div><dt>Espace gagné</dt><dd class:rd-ok={sv.savedMb > 0}>{sv.savedMb < 0 ? "+" : ""}{formatSize(Math.abs(sv.savedMb))}</dd></div>
            <div><dt>Gain</dt><dd>{sv.gainPct === null ? "—" : `${sv.gainPct >= 0 ? "−" : "+"}${frNum(Math.abs(sv.gainPct), 0)} %`}</dd></div>
            <div><dt>Durée</dt><dd>{formatTime(sv.totalSecs)}</dd></div>
          </dl>
        {/if}
      </div>
    {:else if cur && runBlock}
      <div class="rd-hero" class:rd-hero--noframe={!showFrame}>
        {#if showFrame}
          <div class="rd-frame">
            {#if spoilerGuard.renderHidden && coverUrl}
              <img use:fadeIn class="rd-cover" src={coverUrl} alt="Affiche de l'œuvre" draggable="false" onerror={() => (coverFailed = coverUrl)} />
            {:else if frame}
              <img class:rd-veiled={spoilerGuard.blur} src={frame} alt="Image de la source à {mmss(frameSec)}{spoilerGuard.blur ? ' (floutée)' : ''}" draggable="false" />
              <span class="rd-chip">{mmss(frameSec)} / {mmss(cur.duration_secs)}</span>
            {/if}
          </div>
        {/if}
        <div class="rd-info">
          <div class="rd-top">
            <div class="rd-names">
              <span class="rd-kicker">{encoder.paused ? "En pause" : "En cours"} · {(p?.file_index ?? 0) + 1} sur {p?.file_total ?? t?.blocks.length}</span>
              <span class="rd-name" title={cur.output_name + cur.output_ext}>{cur.output_name}{cur.output_ext}</span>
              <span class="rd-detail">{detail}</span>
            </div>
            <span class="rd-pct">{Math.floor(runBlock.progress * 100)} %</span>
          </div>
          <div class="rd-track" role="progressbar" aria-label="Avancement du fichier" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(runBlock.progress * 100)}>
            <span class="rd-fill" class:rd-fill--paused={encoder.paused} style:width="{runBlock.progress * 100}%"></span>
          </div>
          <dl class="rd-kv">
            <div><dt>Restant (fichier)</dt><dd>{p && p.remaining_file > 0 ? shortSecs(p.remaining_file) : "—"}</dd></div>
            <div><dt>Vitesse</dt><dd>{p && p.speed > 0.05 ? `${frNum(p.speed, 1)}×` : "—"}</dd></div>
            <div title={estMb === null ? "Estimée dès le premier fichier terminé du lot" : "D'après le taux de compression des fichiers terminés du lot"}><dt>Taille estimée</dt><dd>{estMb !== null ? `≈ ${formatSize(estMb)}` : "—"}</dd></div>
            <div><dt>Fin du lot</dt><dd>{t?.timed && t.endMs ? clock(t.endMs) : "—"}</dd></div>
          </dl>
          <div class="rd-actions">
            <Button size="sm" variant="secondary" disabled={encoder.paused || (p?.file_total ?? 0) < 2} onclick={() => encoder.skipEncoding()}
              title={encoder.paused ? "Reprenez l'encodage pour passer au fichier suivant" : "Ignorer ce fichier et passer au suivant"}>
              <SkipForward class="ico-sm" aria-hidden="true" />Ignorer ce fichier
            </Button>
            <span class="rd-gap"></span>
            <Button size="sm" variant="ghost" class="rd-tool" aria-pressed={spoilerGuard.blur} disabled={spoilerGuard.renderHidden}
              title={spoilerGuard.blur ? "Ne plus flouter l'aperçu" : "Flouter l'aperçu (anti-spoil)"}
              aria-label="Flouter l'aperçu" onclick={() => spoilerGuard.toggleBlur()}>
              <EyeOff class="ico" aria-hidden="true" />
            </Button>
            <Button size="sm" variant="ghost" class="rd-tool" aria-pressed={spoilerGuard.renderHidden}
              title={spoilerGuard.renderHidden ? "Afficher l'aperçu" : "Masquer l'aperçu (affiche de l'œuvre si détectée)"}
              aria-label="Masquer l'aperçu" onclick={() => spoilerGuard.toggleRenderHidden()}>
              <ImageOff class="ico" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    {:else}
      <p class="rd-wait">Démarrage du lot…</p>
    {/if}

    <BatchTimeline onpick={(path) => (selected = path)} oncontext={(e, path) => openMenu(e, path)} />

    {#if t}
      <div class="rd-table" role="grid" aria-label="Fichiers du lot" bind:this={listEl}>
        <div class="rd-row rd-row--head" role="row">
          <span role="columnheader">Épisode</span><span role="columnheader">Fichier</span><span role="columnheader">{isBilan ? "Résultat" : "État"}</span>
          <span role="columnheader">Vidéo</span><span role="columnheader">Encodage</span><span role="columnheader">Taille</span><span role="columnheader">Gain</span>
        </div>
        {#each t.blocks as b (b.path)}
          {@const f = byPath.get(b.path)}
          {#if f}
            {@const st = rowState(b, f, encoder.paused)}
            {@const est = b.state === "run" ? estMb : null}
            {@const kr = kindByPath.get(b.path)}
            {@const alert = kr ? ALERT[kr.kind] : undefined}
            <Button variant="ghost" class="rd-row rd-row--{b.state} {alert ? `rd-row--${alert}` : ''} {selected === b.path ? 'rd-row--sel' : ''}" role="row"
              data-rd-path={b.path} tabindex={tabRow === b.path ? 0 : -1} aria-selected={selected === b.path}
              onclick={() => (selected = b.path)} ondblclick={() => revealInQueue(b.path)}
              oncontextmenu={(e) => openMenu(e, b.path)} onkeydown={(e) => onRowKey(e, b.path)} onfocus={() => (selected = b.path)}
              title={kr?.detail ? `${kr.detail}\nDouble-clic ou Entrée : afficher dans la file` : "Double-clic ou Entrée : afficher dans la file"}>
              <span class="c-ep">{f.cleaned?.season_episode || b.label}</span>
              <span class="c-name">{f.output_name}</span>
              <span class="c-st c-st--{st.tone}">{st.text}</span>
              <span class="c-dim">{tileMeta(f).info.split(" · ").pop()}</span>
              <span class="c-dim">{rowTime(b, f)}</span>
              <span class="c-dim">{formatSize(f.size_mb)}{f.result && b.state === "done" ? ` → ${formatSize(f.result.encoded_mb)}` : est !== null ? ` → ≈ ${formatSize(est)}` : ""}</span>
              <span class="c-gain">{b.gain ?? "—"}</span>
            </Button>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .rd { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .rd-bar {
    flex: none; display: flex; align-items: center; gap: var(--sp-5); min-height: var(--bar-h); padding: 0 var(--sp-5);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .rd-bar-meta { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rd-gap { flex: 1 1 auto; }
  .rd-auto { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .rd-scroll { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }

  /* Fichier en cours : image 16:9 à gauche, chiffres à droite ; filet bas. */
  .rd-hero { display: grid; grid-template-columns: minmax(240px, 400px) minmax(0, 1fr); gap: var(--sp-7); padding: var(--sp-6) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .rd-frame { position: relative; aspect-ratio: 16 / 9; border-radius: var(--r-card); overflow: hidden; background: var(--color-track); }
  .rd-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* Anti-spoil : image floutée (agrandie pour cacher le bord flou) ; affiche centrée, entière, sur la piste. */
  .rd-frame img.rd-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .rd-frame img.rd-cover { object-fit: contain; }
  .rd-hero--noframe { grid-template-columns: minmax(0, 1fr); }
  .rd-actions :global(.rd-tool) { padding: var(--sp-2); min-width: 0; }
  .rd-chip { position: absolute; left: var(--sp-4); bottom: var(--sp-4); padding: var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; }
  .rd-info { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; }
  .rd-top { display: flex; align-items: flex-start; gap: var(--sp-6); }
  .rd-names { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; flex: 1; }
  .rd-kicker { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .rd-name { font-family: var(--font-display); font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rd-detail { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .rd-pct { flex: none; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .rd-track { height: 6px; border-radius: 3px; background: var(--color-track); overflow: hidden; }
  .rd-fill { display: block; height: 100%; background: var(--color-accent-fill); }
  .rd-fill--paused { background: var(--color-warning); }
  .rd-kv { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-5); margin: 0; }
  .rd-kv div { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .rd-kv dt { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .rd-kv dd { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rd-actions { display: flex; gap: var(--sp-3); margin-top: auto; }
  /* Bilan : verdict à gauche, chiffres du lot à droite ; même filet que l'en-tête du fichier en cours. */
  .rd-bilan { display: flex; align-items: center; gap: var(--sp-7); padding: var(--sp-6) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .rd-title { font-family: var(--font-display); font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); }
  .rd-tone--ok { color: var(--color-success); }
  .rd-tone--warn { color: var(--color-warning); }
  .rd-tone--err { color: var(--color-danger); }
  .rd-detail :global(.btn.rd-folder) { height: auto; min-height: 0; padding: 0; font-size: inherit; font-weight: 400; color: var(--color-accent); }
  .rd-detail :global(.btn.rd-folder:hover) { background: transparent; text-decoration: underline; }
  .rd-kv--bilan { flex: none; display: flex; gap: var(--sp-7); }
  .rd-kv--bilan dd { font-family: var(--font-display); font-size: var(--fs-subtitle); }
  .rd-ok { color: var(--color-success); }
  .rd-wait { margin: 0; padding: var(--sp-6) var(--sp-5); font-size: var(--fs-sm); color: var(--color-subtext); border-bottom: 1px solid var(--color-border); }

  /* Tableau du lot : grammaire du tableau de la file (en-tête, filets, survol, sélection). */
  .rd-table { display: flex; flex-direction: column; min-width: 760px; }
  .rd :global(.rd-row) {
    display: grid; grid-template-columns: 72px minmax(160px, 1fr) 190px 56px 96px 150px 60px; align-items: center; gap: var(--sp-5);
    width: 100%; height: 34px; min-height: 0; padding: 0 var(--sp-5); border: 0; border-bottom: 1px solid var(--row-line); border-radius: 0;
    font-size: var(--fs-xs); font-weight: 400; text-align: left; color: var(--color-text);
  }
  .rd .rd-row--head { position: sticky; top: 0; z-index: 1; height: var(--head-h); background: var(--head-bg); box-shadow: var(--sh-head); font-weight: 500; color: var(--color-subtext); }
  .rd :global(.btn.rd-row:hover) { background: var(--row-hover); }
  .rd :global(.btn.rd-row--run) { box-shadow: var(--sh-row-bar); }
  /* Lignes à voir (bilan) : liseré gauche de la couleur du résultat ; le retrait compense sa largeur. */
  .rd :global(.btn.rd-row--warn), .rd :global(.btn.rd-row--err) { border-left: 3px solid var(--color-warning); padding-left: calc(var(--sp-5) - 3px); }
  .rd :global(.btn.rd-row--err) { border-left-color: var(--color-danger); }
  .rd :global(.btn.rd-row--sel), .rd :global(.btn.rd-row--sel:hover) { background: var(--row-selected); }
  .rd :global(.btn.rd-row:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .rd :global(.btn.rd-row--next .c-name) { color: var(--color-subtext); }
  .c-ep { font-variant-numeric: tabular-nums; font-weight: 600; }
  .c-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .c-st { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  .c-st--ok { color: var(--color-success); }
  .c-st--warn { color: var(--color-warning); }
  .c-st--err { color: var(--color-danger); }
  .c-st--muted { color: var(--color-subtext); }
  .c-dim { color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .c-gain { color: var(--color-success); font-variant-numeric: tabular-nums; }
</style>
