<!--
  FileLines — une ligne par fichier (nom à gauche, information à droite) quand plusieurs fichiers sont inspectés.
  Un clic ouvre le fichier seul, sur le même onglet.
-->
<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";

  export interface FileLine { path: string; name: string; value: string; warning?: string | null }

  let { lines }: { lines: readonly FileLine[] } = $props();
</script>

<ul class="fl">
  {#each lines as l (l.path)}
    <li>
      <Button variant="ghost" class="fl-b" title={[l.path, l.warning, "Cliquez pour ouvrir ce fichier seul."].filter(Boolean).join("\n")} onclick={() => inspector.focusSingle(l.path)}>
        <span class="fl-n">{l.name}</span>
        {#if l.warning}<TriangleAlert class="ico-sm fl-w" aria-label={l.warning} />{/if}
        <span class="fl-v">{l.value}</span>
      </Button>
    </li>
  {/each}
</ul>

<style>
  .fl { margin: 0; padding: 0; list-style: none; }
  .fl :global(.btn.fl-b) {
    display: flex; justify-content: flex-start; gap: var(--sp-4); width: 100%; height: auto; min-height: var(--ctl-h-md);
    padding: var(--sp-1) var(--sp-6); border-radius: 0; font-weight: 400; text-align: left;
  }
  .fl-n { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .fl-v { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .fl :global(.fl-w) { flex: none; color: var(--color-warning); }
</style>
