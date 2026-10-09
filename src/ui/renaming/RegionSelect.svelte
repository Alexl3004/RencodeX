<script lang="ts">
  /**
   * Sélecteur de région pour une piste audio (FR / CA / aucune), à placer dans
   * FileLangModal, à côté du sélecteur de langue de chaque piste audio
   * (toutes les pistes, pas seulement `und`).
   *
   * Stocké dans `filesStore.regionOverrides` — jamais dans `audioOverrides` :
   * ce dernier est écrit tel quel dans `-metadata language=…` par ffmpeg, qui
   * attend un code ISO. La région ne change que le NOM de fichier.
   */
  import { filesStore } from "$lib/stores/files/files.store.svelte";
  import type { StreamInfo } from "$lib/stores/types";

  let { filePath, stream }: { filePath: string; stream: StreamInfo } = $props();

  // "" = aucune région forcée ni détectée ; "__auto__" = valeur détectée par le backend
  let forced = $derived(filesStore.regionOverrides[filePath]?.[stream.index]);
  let value = $derived(forced === undefined ? "__auto__" : forced);

  function onChange(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value;
    if (v === "__auto__") filesStore.clearRegionOverride(filePath, stream.index);
    else filesStore.setRegionOverride(filePath, stream.index, v);
  }
</script>

<select {value} onchange={onChange} aria-label="Région de la piste" title="Région (nom de fichier uniquement)">
  <option value="__auto__">Auto{stream.region ? ` (${stream.region})` : ""}</option>
  <option value="FR">FR — VFF</option>
  <option value="CA">CA — VFQ</option>
  <option value="">Aucune</option>
</select>
