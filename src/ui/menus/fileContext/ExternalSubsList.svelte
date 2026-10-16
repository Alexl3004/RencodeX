<script lang="ts">
  import { LANG_NAMES } from "$lib/stores/naming";
  import { secondsToOffsetMs } from "$lib/stores/files/externalSub";
  import type { AppFile } from "$lib/stores/types";
  import { FilePlus2, Trash2 } from "@lucide/svelte";
  import { ASSIGNABLE_LANGS, extractSE } from "./contextHelpers";

  type Props = { file: AppFile };
  let { file }: Props = $props();
</script>

<div class="ctx-ext-tracks">
  {#each file.external_subs as ext}
    {@const extSE  = extractSE(ext.path)}
    {@const fileSEclean = file.cleaned?.season_episode ?? ""}
    {@const seMatch = !fileSEclean || extSE.toUpperCase() === fileSEclean.toUpperCase()}
    <div class="ctx-ext-track-row">
      <span class="ctx-ext-track-codec">{ext.codec === "ass" ? "ASS" : "SRT"}</span>
      {#if extSE}
        <span class="se-badge" class:se-badge--mismatch={!seMatch} title={seMatch ? "" : `Épisode vidéo : ${fileSEclean}`}>
          {extSE}
        </span>
      {/if}
      <span class="ctx-ext-track-name" title={ext.path}>
        {ext.path.split(/[\\/]/).pop()}
      </span>
      <select
        class="ctx-ext-track-lang"
        value={ext.language}
        onchange={async (e) => {
          const { filesStore } = await import("$lib/stores/files/files.store.svelte");
          const lang = (e.target as HTMLSelectElement).value;
          filesStore.updateExternalSubLang(file.path, ext.path, lang);
          if (!ext.title || LANG_NAMES[ext.language] === ext.title) {
            if (typeof filesStore.updateExternalSubTitle === "function") {
              filesStore.updateExternalSubTitle(file.path, ext.path, LANG_NAMES[lang] ?? "");
            }
          }
        }}
      >
        {#each ASSIGNABLE_LANGS as [code]}
          <option value={code}>{code.toUpperCase()}</option>
        {/each}
      </select>
      <input
        type="number"
        class="ctx-ext-track-offset"
        step="0.1"
        min="-600"
        max="600"
        placeholder="0"
        title="Décalage de synchronisation en secondes (positif = sous-titres plus tard, négatif = plus tôt)"
        aria-label="Décalage en secondes"
        value={(ext.offset_ms ?? 0) / 1000}
        onchange={async (e) => {
          const { filesStore } = await import("$lib/stores/files/files.store.svelte");
          const input = e.target as HTMLInputElement;
          // Champ vidé / invalide → 0 ; plage bornée à ±10 min.
          const ms = secondsToOffsetMs(input.valueAsNumber);
          filesStore.updateExternalSubOffset(file.path, ext.path, ms);
          input.value = String(ms / 1000);
        }}
      />
      <button
        type="button"
        class="ctx-ext-track-remove"
        title="Supprimer cette piste"
        onclick={async () => {
          const { filesStore } = await import("$lib/stores/files/files.store.svelte");
          filesStore.removeExternalSub(file.path, ext.path);
        }}
      >
        <Trash2 class="w-3 h-3" />
      </button>
    </div>
  {/each}
</div>
