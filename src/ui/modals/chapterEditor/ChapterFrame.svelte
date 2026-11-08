<!--
  ChapterFrame — image fixe à la position courante, pour un fichier que la WebView ne lit pas directement (éditeur de chapitres).
  L'image vient de `generate_thumbnail` (ffmpeg, `-ss` à la MILLISECONDE, 480 px de large) : pas de lecture, mais on se déplace
  image par image et on pose les chapitres sur ce qu'on voit. Les demandes rapprochées (flèche maintenue, frise glissée) sont
  regroupées, la précédente image reste affichée pendant le chargement, et les dernières images sont gardées en mémoire.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { frameRequestMs, thumbTimestampMs } from "#lib/inspector/chapterEditorModel";

  let { path, timeMs, fps = null }: { path: string; timeMs: number; fps?: number | null } = $props();

  const DEBOUNCE_MS = 150;
  const CACHE_MAX = 40;

  let src = $state<string | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);

  const cache = new Map<string, string>();
  let epoch = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastTs = "";

  function put(key: string, b64: string) {
    cache.delete(key);
    cache.set(key, b64);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  }

  async function fetchShot(my: number, ts: string, key: string) {
    try {
      const b64 = await invoke<string>("generate_thumbnail", { path, timestamp: ts });
      put(key, b64); // valable même si une demande plus récente a pris le relais
      if (my !== epoch) return;
      src = b64;
      error = null;
    } catch (e) {
      if (my === epoch) error = `Impossible de générer l'image : ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      if (my === epoch) loading = false;
    }
  }

  function request(ts: string) {
    clearTimeout(timer);
    const my = ++epoch; // toute demande en vol devient obsolète
    lastTs = ts;
    const key = `${path}|${ts}`;
    const hit = cache.get(key);
    if (hit !== undefined) {
      src = hit;
      error = null;
      loading = false;
      return;
    }
    loading = true;
    timer = setTimeout(() => void fetchShot(my, ts, key), DEBOUNCE_MS);
  }

  $effect(() => {
    const ts = thumbTimestampMs(frameRequestMs(timeMs, fps));
    untrack(() => request(ts));
    return () => clearTimeout(timer);
  });
</script>

<div class="frame">
  {#if src}
    <img class="img" src={`data:image/jpeg;base64,${src}`} alt="Vue de la vidéo à la position courante" />
  {/if}
  {#if loading}
    <span class="busy" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /></span>
  {/if}
  {#if error}
    <div class="msg">
      <Note tone="warn">{error}</Note>
      <Button size="sm" variant="secondary" onclick={() => request(lastTs)}>Réessayer</Button>
    </div>
  {/if}
</div>
<p class="hint">Fichier non lisible directement : aperçu par images fixes (pas de lecture). Les flèches avancent d'une image.</p>

<style>
  .frame { position: relative; height: clamp(200px, 34vh, 300px); display: flex; align-items: center; justify-content: center; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2); }
  .img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .busy { position: absolute; top: var(--sp-3, 12px); right: var(--sp-3, 12px); display: flex; }
  .msg { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-2, 8px); padding: var(--sp-3, 12px); background: var(--color-layer-2); }
  .hint { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
