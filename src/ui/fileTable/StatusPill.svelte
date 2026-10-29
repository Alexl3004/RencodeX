<!--
  StatusPill — statut d'une ligne : pastille teintée (glyphe + texte), couleur = état.
  accent = activité · success = terminé · warn / danger = anomalie · muted = en attente.
  `soft` : « Prêt » — pastille neutre (un état nominal en masse ne se colore pas).
  En cours = spinner, en pause = glyphe Pause. Nom conservé pour ne pas toucher les appelants.
-->
<script lang="ts">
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
    /** Pastille neutre pour un état nominal (« Prêt »). */
    soft?: boolean;
    children: Snippet;
  };
  let { tone, spinner = null, spinnerSpeed = 1.2, paused = false, glyph = true, soft = false, children }: Props = $props();

  const chipTone = $derived(paused ? "warn" : soft ? "soft" : tone);
  const Glyph = $derived(
    tone === "success" ? CircleCheck : tone === "danger" ? CircleX : tone === "warn" ? TriangleAlert : Circle,
  );
</script>

<span class="status-chip status-chip--{chipTone}">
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
</span>
