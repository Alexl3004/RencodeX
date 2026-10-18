<script lang="ts">
  import { Badge } from "$components/base";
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

<Badge pill tone={tone === "accent" ? "on" : tone}>
  {#if spinner === "line"}
    <l-line-spinner size="10" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-line-spinner>
  {:else if spinner === "ring"}
    <l-ring-2 size="10" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-ring-2>
  {/if}
  {@render children()}
</Badge>
