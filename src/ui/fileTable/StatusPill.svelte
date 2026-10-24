<!--
  StatusPill — statut d'une ligne : glyphe + texte, sans pastille (audit UI, quick win 5).
  Le glyphe suit le ton ; la couleur n'apparaît que pour une anomalie (warn / danger).
  En cours = spinner, en pause = glyphe Pause neutre. Nom conservé pour ne pas toucher les appelants.
-->
<script lang="ts">
  import { Badge } from "#components/base";
  import type { Snippet } from "svelte";
  import type { Tone } from "#lib/fileTable/statusView";
  import { Pause, CircleCheck, CircleX, TriangleAlert, Circle } from "@lucide/svelte";
  import { lineSpinner, ring2 } from "ldrs";
  lineSpinner.register();
  ring2.register();

  type Props = {
    tone: Tone;
    /** Spinner optionnel affiché avant le libellé. */
    spinner?: "line" | "ring" | null;
    spinnerSpeed?: number;
    /** En pause : glyphe Pause fixe (neutre) à la place du spinner, qui tourne en continu. */
    paused?: boolean;
    /** `false` = aucun glyphe automatique (l'appelant fournit le sien). */
    glyph?: boolean;
    children: Snippet;
  };
  let { tone, spinner = null, spinnerSpeed = 1.2, paused = false, glyph = true, children }: Props = $props();

  // En pause = état neutre ; « accent » (activité) s'affiche en texte normal, le spinner porte le signal.
  const badgeTone = $derived(paused ? "default" : tone === "accent" ? "on" : tone);
  const Glyph = $derived(
    tone === "success" ? CircleCheck : tone === "danger" ? CircleX : tone === "warn" ? TriangleAlert : Circle,
  );
</script>

<Badge tone={badgeTone}>
  {#if paused}
    <Pause class="status-glyph w-3 h-3 shrink-0" aria-hidden="true" />
  {:else if spinner === "line"}
    <l-line-spinner size="12" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-line-spinner>
  {:else if spinner === "ring"}
    <l-ring-2 size="12" stroke="2" speed={spinnerSpeed} color="var(--color-accent)"></l-ring-2>
  {:else if glyph && tone !== "accent"}
    <Glyph class="status-glyph w-3 h-3 shrink-0" aria-hidden="true" />
  {/if}
  {@render children()}
</Badge>
