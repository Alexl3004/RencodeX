<script lang="ts">
  import type { Snippet } from "svelte";
  import { Info, TriangleAlert } from "@lucide/svelte";

  interface Props {
    /** « warn » : mise en garde (icône et texte d'avertissement). */
    tone?: "info" | "warn";
    class?: string;
    children?: Snippet;
  }

  let { tone = "info", class: cls = "", children }: Props = $props();
</script>

<p class={["note", tone === "warn" && "note--warn", cls]} role={tone === "warn" ? "alert" : "note"}>
  {#if tone === "warn"}<TriangleAlert class="ico-sm" aria-hidden="true" />{:else}<Info class="ico-sm" aria-hidden="true" />{/if}
  <span>{@render children?.()}</span>
</p>

<style>
  .note { display: flex; align-items: flex-start; gap: 6px; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .note :global(svg) { flex-shrink: 0; margin-top: 3px; color: var(--color-subtext2); }
  .note--warn { color: var(--color-warning); }
  .note--warn :global(svg) { color: var(--color-warning); }
  .note :global(code) { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); }
</style>
