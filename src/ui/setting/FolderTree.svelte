<!--
  FolderTree — schéma d'un chemin en arborescence (dossiers puis fichier). Purement visuel : reçoit des noms déjà
  calculés (illustration des schémas, ou chemin réel de l'aperçu Rust). `tags` : petite étiquette à droite de chaque
  dossier sous la racine (« titre », « saison »…), alignée sur `folders`.
-->
<script lang="ts">
  import { Film, Folder } from "@lucide/svelte";

  let { root, folders, file = "", tags = [], compact = false, label = "Arborescence" }: {
    root: string;
    folders: readonly string[];
    file?: string;
    tags?: readonly (string | undefined)[];
    compact?: boolean;
    label?: string;
  } = $props();
</script>

<ul class={["ft", compact && "ft--compact"]} aria-label={label}>
  <li class="ft-row" style="--lvl: 0"><Folder size={compact ? 12 : 15} /><span class="ft-name">{root}</span></li>
  {#each folders as name, i (i)}
    <li class="ft-row" style="--lvl: {i + 1}">
      <span class="ft-elbow"></span><Folder size={compact ? 12 : 15} /><span class="ft-name">{name}</span>
      {#if tags[i]}<span class="ft-tag">{tags[i]}</span>{/if}
    </li>
  {/each}
  {#if file}
    <li class="ft-row ft-row--file" style="--lvl: {folders.length + 1}">
      <span class="ft-elbow"></span><Film size={compact ? 12 : 15} /><span class="ft-name">{file}</span>
    </li>
  {/if}
</ul>

<style>
  .ft { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
  .ft--compact { gap: 3px; }
  .ft-row { display: flex; align-items: center; gap: 6px; min-width: 0; padding-left: calc(var(--lvl) * 16px); font-size: var(--fs-sm, 13px); color: var(--color-text); }
  .ft--compact .ft-row { gap: 4px; padding-left: calc(var(--lvl) * 12px); font-size: var(--fs-xs); }
  .ft-row :global(svg) { flex-shrink: 0; color: var(--color-subtext); }
  .ft-row--file, .ft-row--file :global(svg) { color: var(--color-subtext); }
  .ft-name { min-width: 0; overflow-wrap: anywhere; }
  .ft-tag { margin-left: auto; flex-shrink: 0; padding-left: var(--sp-3, 10px); font-size: var(--fs-2xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-subtext2); }
  .ft-elbow { flex-shrink: 0; width: 8px; height: 8px; margin: -4px 0 0 -2px; border-left: 1px solid var(--color-subtext2); border-bottom: 1px solid var(--color-subtext2); }
</style>
