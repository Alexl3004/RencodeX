<!--
  RenderSummary — colonne de droite du panneau Lot (LotPanel), à côté du tableau du lot.
  Maquette L1-16 (encodage en cours) :
    · « Bilan en direct » : Économisé (« 748 Mo sur ≈ 2,7 Go »), Vitesse moyenne, Fin estimée ; Échecs s'il y en a ;
    · « Et maintenant » : « À la fin de la file » (action de fin, appliquée tout de suite, suit aussi `/fin` sur Discord).
    Gardé en plus de la maquette, en tête : l'image de la source à la position atteinte (rafraîchie ~10 s) et ses
    bascules anti-spoil (flouter, masquer → affiche de l'œuvre si détectée).
  Le lot terminé a sa propre surface : la revue de fin de lot (EndReview), à la place de la file.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { EyeOff, ImageOff } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { toTimestamp } from "#lib/inspector/previewModel";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import { bilan } from "#lib/encoding/renderModel";
  import { clock } from "#lib/encoding/batchTimeline";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";

  const files = $derived.by(() => {
    const paths = batchRun.paths;
    return paths ? encoder.files.filter((f) => paths.has(f.path)) : [];
  });
  const b = $derived(bilan(files));

  // ── En cours : bilan en direct ──
  /** Économie estimée sur le lot entier (source totale − sortie estimée) ; `null` sans fichier terminé. */
  const savedTotal = $derived(b.outputMb !== null ? files.reduce((s, f) => s + (f.size_mb > 0 ? f.size_mb : 0), 0) - b.outputMb : null);
  /** Vitesse moyenne : durée vidéo des terminés ÷ leur temps d'encodage ; avant le premier terminé, la vitesse actuelle. */
  const avgSpeed = $derived.by(() => {
    const done = files.filter((f) => f.status === "done" && f.result && f.result.encode_secs > 0 && f.duration_secs > 0);
    const enc = done.reduce((s, f) => s + f.result!.encode_secs, 0);
    if (enc > 0) return done.reduce((s, f) => s + f.duration_secs, 0) / enc;
    const sp = encoder.progress?.speed ?? 0;
    return sp > 0.05 ? sp : null;
  });
  const endMs = $derived(batchRun.timeline?.timed ? batchRun.timeline.endMs : null);

  // Action de fin de file (pendant le lot seulement) : appliquée tout de suite, suit aussi `/fin` sur Discord.
  const endOptions = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ value: o.id, label: o.label })));
  function setEnd(v: EndActionId) {
    endAction.set(v).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
  }

  // ── Image de la source à la position atteinte (rafraîchie ~10 s, jamais plus d'une demande à la fois) ──
  const runPath = $derived(batchRun.timeline?.blocks.find((x) => x.state === "run")?.path ?? null);
  const cur = $derived<AppFile | null>(runPath ? (encoder.files.find((f) => f.path === runPath) ?? null) : null);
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
  // Anti-spoil : aperçu masqué → affiche TMDB de l'œuvre si détectée, sinon pas d'image.
  const coverRef = $derived(cur ? workTmdbRef([cur]) : null);
  const coverState = $derived(posters.get(coverRef));
  let coverFailed = $state<string | null>(null);
  const coverUrl = $derived(coverState?.status === "ok" && coverState.url !== coverFailed ? coverState.url : null);
  $effect(() => { if (coverRef && spoilerGuard.renderHidden) posters.request(coverRef); });
  const showFrame = $derived(!spoilerGuard.renderHidden || !!coverUrl);
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

</script>

<aside class="rs" aria-label="Bilan en direct">
  {#if cur}
    <!-- Gardé (absent de la maquette) : image de la source et bascules anti-spoil. -->
    <section class="rs-sec rs-sec--preview">
      {#if showFrame}
        <div class="rs-frame">
          {#if spoilerGuard.renderHidden && coverUrl}
            <img use:fadeIn class="rs-cover" src={coverUrl} alt="Affiche de l'œuvre" draggable="false" onerror={() => (coverFailed = coverUrl)} />
          {:else if frame}
            <img class:rs-veiled={spoilerGuard.blur} src={frame} alt="Image de la source à {mmss(frameSec)}{spoilerGuard.blur ? ' (floutée)' : ''}" draggable="false" />
            <span class="rs-chip">{mmss(frameSec)} / {mmss(cur.duration_secs)}</span>
          {/if}
        </div>
      {/if}
      <div class="rs-tools">
        <span class="rs-tools-label">Aperçu</span>
        <Button size="sm" variant="ghost" class="rs-tool" aria-pressed={spoilerGuard.blur} disabled={spoilerGuard.renderHidden}
          title={spoilerGuard.blur ? "Ne plus flouter l'aperçu" : "Flouter l'aperçu (anti-spoil)"}
          aria-label="Flouter l'aperçu" onclick={() => spoilerGuard.toggleBlur()}>
          <EyeOff class="ico" aria-hidden="true" />
        </Button>
        <Button size="sm" variant="ghost" class="rs-tool" aria-pressed={spoilerGuard.renderHidden}
          title={spoilerGuard.renderHidden ? "Afficher l'aperçu" : "Masquer l'aperçu (affiche de l'œuvre si détectée)"}
          aria-label="Masquer l'aperçu" onclick={() => spoilerGuard.toggleRenderHidden()}>
          <ImageOff class="ico" aria-hidden="true" />
        </Button>
      </div>
    </section>
  {/if}
  <section class="rs-sec">
    <h3 class="rs-title">Bilan en direct</h3>
    <dl class="rs-kv rs-kv--live">
      <div title="Espace gagné sur les fichiers terminés, sur l'économie estimée du lot entier (taux de compression des terminés)">
        <dt>{b.savedMb < 0 ? "Espace perdu" : "Économisé"}</dt>
        <dd class:rs-warn={b.savedMb < 0}>{b.savedPct === null ? "—" : `${formatSize(Math.abs(b.savedMb))}${savedTotal !== null && savedTotal > 0 && b.savedMb >= 0 ? ` sur ≈ ${formatSize(savedTotal)}` : ""}`}</dd></div>
      <div><dt>Vitesse moyenne</dt><dd>{avgSpeed === null ? "—" : `${frNum(avgSpeed, 1)}×`}</dd></div>
      <div><dt>Fin estimée</dt><dd>{endMs ? clock(endMs) : "—"}</dd></div>
      {#if b.failed > 0}
        <div><dt>Échecs</dt><dd class="rs-err">{b.failed}</dd></div>
      {/if}
    </dl>
  </section>
  <section class="rs-sec">
    <h3 class="rs-title">Et maintenant</h3>
    <div class="rs-row">
      <span class="rs-row-label">À la fin de la file</span>
      <Select options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin de la file" />
    </div>
  </section>
</aside>

<style>
  /* Colonne de droite (maquette L1-16) : sections séparées par un filet en retrait, titres courts en gras,
     paires libellé / valeur sur deux colonnes. */
  .rs { flex: none; width: var(--lot-side-w); min-height: 0; overflow: auto; display: flex; flex-direction: column; background: var(--color-layer-0); border-left: 1px solid var(--color-border); }
  .rs-sec { display: flex; flex-direction: column; gap: var(--sp-4); margin: 0 var(--sp-6); padding: var(--sp-6) 0; border-bottom: 1px solid var(--color-border); }
  .rs-sec:last-child { border-bottom: 0; }
  .rs-title { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .rs-kv { display: flex; flex-direction: column; gap: var(--sp-3); margin: 0; }
  .rs-kv div { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: baseline; gap: var(--sp-3); }
  .rs-kv dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rs-kv dd { margin: 0; font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* En direct, les valeurs sont en gras (maquette L1-16). */
  .rs-kv--live dd { font-weight: 600; }
  .rs-err { color: var(--color-danger) !important; }
  .rs-warn { color: var(--color-warning) !important; }
  .rs-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: center; gap: var(--sp-3); }
  .rs-row-label { font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Aperçu de la source (gardé) : image 16:9, puis libellé et bascules anti-spoil. */
  .rs-sec--preview { gap: var(--sp-3); }
  .rs-frame { position: relative; aspect-ratio: 16 / 9; border-radius: var(--r-card); overflow: hidden; background: var(--color-track); }
  .rs-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* Anti-spoil : image floutée (agrandie pour cacher le bord flou) ; affiche centrée, entière, sur la piste. */
  .rs-frame img.rs-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .rs-frame img.rs-cover { object-fit: contain; }
  .rs-chip { position: absolute; left: var(--sp-4); bottom: var(--sp-4); padding: var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; }
  .rs-tools { display: flex; align-items: center; gap: var(--sp-2); }
  .rs-tools-label { flex: 1 1 auto; font-size: var(--fs-xs); color: var(--color-subtext); }
  .rs-tools :global(.rs-tool) { padding: var(--sp-2); min-width: 0; }
</style>
