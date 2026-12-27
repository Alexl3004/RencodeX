// stillFrame.svelte.ts — image fixe montrée pendant qu'un saut charge la vidéo (commande `preview_frame`).
// C'est l'image clé la plus proche AVANT la position : ~0,1 à 0,3 s, au lieu d'attendre la lecture. Pendant un
// glisser sur la frise, une seule demande à la fois, toujours pour la dernière position. Petit cache en mémoire.

import { invoke } from "@tauri-apps/api/core";

const CACHE_MAX = 60;

/** Octets JPEG → URL `data:` (la CSP n'autorise pas `blob:` pour les images). */
function toDataUrl(bytes: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("image illisible"));
    r.readAsDataURL(new Blob([bytes], { type: "image/jpeg" }));
  });
}

export function createStillFrame() {
  let src = $state<string | null>(null);
  const cache = new Map<string, string>();
  let wanted: { path: string; sec: number; key: string } | null = null;
  let busy = false;

  /** Demande l'image à `sec` (relatif au début du fichier). L'image précédente reste affichée en attendant. */
  function request(path: string, sec: number) {
    const at = Math.max(0, Math.round(sec * 2) / 2);
    const key = `${path}|${at}`;
    const hit = cache.get(key);
    if (hit) { wanted = null; src = hit; return; }
    wanted = { path, sec: at, key };
    void run();
  }

  async function run() {
    if (busy) return;
    busy = true;
    while (wanted) {
      const w = wanted;
      try {
        const url = await toDataUrl(await invoke<ArrayBuffer>("preview_frame", { path: w.path, startMs: Math.round(w.sec * 1000) }));
        cache.set(w.key, url);
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
        // Encore utile : même une image un peu ancienne aide à se repérer pendant un glisser.
        if (wanted) src = url;
      } catch { /* pas d'image : le lecteur affiche son chargement */ }
      if (wanted === w) wanted = null;
    }
    busy = false;
  }

  /** La vidéo affiche son image : l'image fixe n'a plus lieu d'être. */
  function clear() {
    wanted = null;
    if (src !== null) src = null;
  }

  return {
    get src() { return src; },
    request,
    clear,
  };
}
