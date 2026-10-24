<!--
  KvRow — ligne compacte d'un <KvGroup> : libellé à gauche, valeur à droite (ou contenu libre), description
  facultative sous la ligne. `lead` = pastille de statut (✓ ! ✕) devant le libellé, colorée par `tone`.
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  type Tone = "default" | "success" | "warn" | "danger" | "muted";
  interface Props {
    label: string;
    value?: string;
    description?: string;
    tone?: Tone;
    mono?: boolean;
    hint?: string;
    lead?: string;
    children?: Snippet;
  }
  let { label, value, description, tone = "default", mono = false, hint, lead, children }: Props = $props();
</script>

<div class="kr" title={hint}>
  <span class="kr-l">{#if lead}<span class="kr-lead kr-lead--{tone}" aria-hidden="true">{lead}</span>{/if}{label}</span>
  {#if children}<span class="kr-v">{@render children()}</span>
  {:else if value !== undefined}<span class={["kr-v", mono && "kr-v--mono", `kr-v--${tone}`]}>{value}</span>{/if}
  {#if description}<span class="kr-d kr-d--{tone}">{description}</span>{/if}
</div>

<style>
  .kr { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-4); padding: 3px var(--sp-4); font-size: var(--fs-xs); line-height: 1.4; }
  .kr + .kr { border-top: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
  .kr-l { flex: 0 1 auto; min-width: 0; color: var(--color-subtext); }
  .kr-lead { display: inline-block; width: 1.1em; margin-right: 3px; font-family: var(--font-mono), monospace; font-weight: 700; text-align: center; }
  .kr-lead--success { color: var(--color-success); }
  .kr-lead--warn { color: var(--color-warning); }
  .kr-lead--danger { color: var(--color-danger); }
  .kr-v { flex: 1 1 0; min-width: 0; text-align: right; overflow-wrap: anywhere; color: var(--color-text); user-select: text; }
  .kr-v--mono { font-family: var(--font-mono), monospace; }
  .kr-v--warn { color: var(--color-warning); }
  .kr-v--danger { color: var(--color-danger); }
  .kr-v--success { color: var(--color-success); }
  .kr-v--muted { color: var(--color-subtext); }
  .kr-d { flex: 1 1 100%; font-size: var(--fs-2xs); color: var(--color-subtext2); overflow-wrap: anywhere; user-select: text; }
  .kr-d--warn { color: var(--color-warning); }
  .kr-d--danger { color: var(--color-danger); }
</style>
