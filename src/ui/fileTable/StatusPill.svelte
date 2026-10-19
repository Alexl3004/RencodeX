<script lang="ts">
  import { Badge } from "$components/base";
  import type { Snippet } from "svelte";
  import type { Tone } from "$lib/fileTable/statusView";
  import { Pause } from "@lucide/svelte";
  import { lineSpinner, ring2 } from "ldrs";
  lineSpinner.register();
  ring2.register();

  type Props = {
    tone: Tone;
    /** Spinner optionnel affiché avant le libellé. */
    spinner?: "line" | "ring" | null;
    spinnerSpeed?: number;
    /** En pause : le spinner (qui tourne en continu) est remplacé par une icône fixe. */
    paused?: boolean;
    children: Snippet;
  };
  let { tone, spinner = null, spinnerSpeed = 1.2, paused = false, children }: Props = $props();
</script>

<Badge pill tone={paused ? "warn" : tone === "accent" ? "on" : tone}>
  {#if paused && spinner}
    <Pause class="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
  {:else if spinner === "line"}
    <l-line-spinner size="10" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-line-spinner>
  {:else if spinner === "ring"}
    <l-ring-2 size="10" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-ring-2>
  {/if}
  {@render children()}
</Badge>