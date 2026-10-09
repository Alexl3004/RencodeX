<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Tone } from "$lib/fileTable/statusView";
  import { lineSpinner, ring2 } from "ldrs";
  lineSpinner.register();
  ring2.register();

  type Props = {
    tone: Tone;
    /** Spinner optionnel affiché avant le libellé. */
    spinner?: "line" | "ring" | null;
    spinnerSpeed?: number;
    children: Snippet;
  };
  let { tone, spinner = null, spinnerSpeed = 1.2, children }: Props = $props();
</script>

<span class="status-pill status-pill--{tone}">
  {#if spinner === "line"}
    <l-line-spinner size="10" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-line-spinner>
  {:else if spinner === "ring"}
    <l-ring-2 size="10" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-ring-2>
  {/if}
  {@render children()}
</span>

<style>
  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    line-height: 1;
    padding: 3px 8px;
    border-radius: var(--radius-full, 999px);
    border: 1px solid transparent;
    white-space: nowrap;
  }
  .status-pill--accent  { color: var(--color-accent);  background: color-mix(in srgb, var(--color-accent) 12%, transparent);  border-color: color-mix(in srgb, var(--color-accent) 25%, transparent); }
  .status-pill--success { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 11%, transparent); border-color: color-mix(in srgb, var(--color-success) 25%, transparent); }
  .status-pill--danger  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 11%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 25%, transparent); }
  .status-pill--warn    { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .status-pill--muted   { color: var(--color-subtext); background: color-mix(in srgb, var(--color-muted) 30%, transparent);   border-color: color-mix(in srgb, var(--color-border) 80%, transparent); }
</style>
