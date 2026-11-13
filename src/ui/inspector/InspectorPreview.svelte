<!--
  InspectorPreview — aperçu image de l'inspecteur (direction Studio), fichier unique analysé.
    Image 16:9 pleine largeur à la position choisie, timecode en surimpression ; curseur de position (0 → durée) sous
    l'image : une nouvelle image arrive après une courte pause, les images déjà vues sont en cache (session).
    Fichier terminé dont la sortie est connue : avant / après au MÊME instant, poignée verticale à glisser (ou ← / →).
  Images : commande EXISTANTE `generate_thumbnail` (480 px, position à la seconde) — de quoi se repérer et comparer à
  grands traits, pas juger finement la qualité. Logique pure : #lib/inspector/previewModel.
-->
<script lang="ts" module>
  /** Cache de session partagé entre fichiers : « chemin|HH:MM:SS » → data URI ; `null` = échec. Borné. */
  const CACHE_MAX = 120;
  const cache = new Map<string, string | null>();
  function put(key: string, v: string | null) {
    cache.delete(key);
    cache.set(key, v);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  }
</script>

<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { ImageOff } from "@lucide/svelte";
  import Loader from "#components/Loader.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { formatSize } from "#lib/utils";
  import { clampSecond, previewMode, shortTimecode, startSecond, toTimestamp } from "#lib/inspector/previewModel";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";

  let { file }: { file: AppFile } = $props();

  const mode = $derived(previewMode(file));
  const duration = $derived(file.duration_secs);
  const outPath = $derived(file.result?.output_path ?? null);

  let sec = $state(0);
  let split = $state(50);
  let srcA = $state<string | null>(null);
  let srcB = $state<string | null>(null);
  let failA = $state(false);
  let failB = $state(false);
  let loading = $state(false);

  // Nouveau fichier : position de départ (10 %), comparateur au milieu.
  let lastPath = "";
  $effect(() => {
    if (file.path === lastPath) return;
    lastPath = file.path;
    sec = startSecond(file.duration_secs);
    split = 50;
  });

  async function shot(path: string, ts: string): Promise<string | null> {
    const key = `${path}|${ts}`;
    if (cache.has(key)) return cache.get(key) ?? null;
    try {
      const src = toJpegDataUri(await invoke<string>("generate_thumbnail", { path, timestamp: ts }));
      put(key, src);
      return src;
    } catch {
      put(key, null);
      return null;
    }
  }

  // Images à la position courante : immédiates si en cache, sinon après 250 ms sans mouvement du curseur.
  let epoch = 0;
  $effect(() => {
    const path = file.path;
    const out = mode === "compare" ? outPath : null;
    const ts = toTimestamp(sec);
    const my = ++epoch;
    const cachedA = cache.get(`${path}|${ts}`);
    const cachedB = out ? cache.get(`${out}|${ts}`) : undefined;
    if (cachedA !== undefined && (!out || cachedB !== undefined)) {
      srcA = cachedA; failA = cachedA === null;
      srcB = cachedB ?? null; failB = !!out && cachedB === null;
      loading = false;
      return;
    }
    loading = true;
    const t = setTimeout(async () => {
      const [a, b] = await Promise.all([shot(path, ts), out ? shot(out, ts) : Promise.resolve(null)]);
      if (my !== epoch) return;
      srcA = a; failA = a === null;
      srcB = b; failB = !!out && b === null;
      loading = false;
    }, 250);
    return () => clearTimeout(t);
  });

  const compare = $derived(mode === "compare" && !!srcB);
</script>

{#if mode !== "none"}
  <div class="pv">
    <div class="pv-view">
      {#if srcA}
        <img class="pv-img" src={srcA} alt="Image de la source à {shortTimecode(sec)}" draggable="false" />
      {:else if failA}
        <span class="pv-ph"><ImageOff class="ico" aria-hidden="true" />Image indisponible</span>
      {/if}
      {#if compare}
        <img class="pv-img pv-img--out" src={srcB} alt="Image de la sortie à {shortTimecode(sec)}" draggable="false" style:clip-path="inset(0 0 0 {split}%)" />
        <span class="pv-split" style:left="{split}%" aria-hidden="true"></span>
        <span class="pv-tag pv-tag--l">Source · {formatSize(file.size_mb)}</span>
        <span class="pv-tag pv-tag--r">Sortie{file.result?.encoded_mb ? ` · ${formatSize(file.result.encoded_mb)}` : ""}</span>
        <!-- Poignée : un curseur natif transparent sur toute l'image (glisser n'importe où, ou ← / → au clavier). -->
        <input class="pv-range" type="range" min="0" max="100" step="1" bind:value={split} aria-label="Comparer la source et la sortie" />
      {:else if mode === "compare" && failB}
        <span class="pv-tag pv-tag--r">Sortie indisponible</span>
      {/if}
      {#if loading}<span class="pv-loading"><Loader size={16} stroke={2} color="var(--color-text)" /></span>{/if}
      <span class="pv-tc">{shortTimecode(sec)}</span>
    </div>
    <div class="pv-scrub">
      <span class="pv-time">{shortTimecode(sec)}</span>
      <input
        class="pv-pos"
        type="range"
        min="0"
        max={Math.max(0, Math.floor(duration) - 1)}
        step="1"
        value={sec}
        oninput={(e) => (sec = clampSecond(Number((e.currentTarget as HTMLInputElement).value), duration))}
        aria-label="Position de l'aperçu"
        aria-valuetext={shortTimecode(sec)}
      />
      <span class="pv-time">{shortTimecode(duration)}</span>
    </div>
  </div>
{/if}

<style>
  .pv { flex: none; padding: var(--sp-4) var(--sp-5) var(--sp-3); border-bottom: 1px solid var(--color-border); }
  .pv-view {
    position: relative; overflow: hidden; aspect-ratio: 16 / 9; width: 100%;
    display: flex; align-items: center; justify-content: center;
    border-radius: var(--r-ctl); background: var(--color-viewer);
  }
  .pv-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .pv-ph { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .pv-split { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--color-text); pointer-events: none; }
  .pv-tag, .pv-tc {
    position: absolute; padding: 0 var(--sp-3); height: 18px; border-radius: var(--r-ctl);
    background: var(--scrim); font-size: var(--fs-2xs); line-height: 18px; color: var(--color-text);
    font-variant-numeric: tabular-nums; pointer-events: none;
  }
  .pv-tag--l { top: var(--sp-3); left: var(--sp-3); }
  .pv-tag--r { top: var(--sp-3); right: var(--sp-3); }
  .pv-tc { bottom: var(--sp-3); left: var(--sp-3); font-family: var(--font-mono); }
  .pv-loading { position: absolute; bottom: var(--sp-3); right: var(--sp-3); display: inline-flex; }
  /* Curseur du comparateur : invisible, couvre l'image (glisser n'importe où). Focus clavier : liseré sur l'image. */
  .pv-range { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; }
  .pv-view:has(.pv-range:focus-visible) { outline: 2px solid var(--color-accent); outline-offset: 2px; }

  .pv-scrub { display: flex; align-items: center; gap: var(--sp-4); margin-top: var(--sp-3); }
  /* Aperçu compact : image et curseur bornés et centrés (la fiche reste visible sans défiler). */
  .pv-view, .pv-scrub { width: min(100%, 360px); margin-inline: auto; }
  .pv-time { flex: none; font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .pv-pos { flex: 1 1 0; min-width: 0; height: 16px; margin: 0; accent-color: var(--color-accent); }
</style>
