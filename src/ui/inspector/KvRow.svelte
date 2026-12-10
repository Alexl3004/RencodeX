<!--
  KvRow — ligne d'un <KvGroup>, même grammaire que ConfigRow : libellé discret en colonne fixe, valeur à gauche
  (ou contenu libre), description facultative sous la valeur. `lead` = pastille de statut (✓ ! ✕) devant le libellé,
  colorée par `tone`.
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
  <span class="kr-c">
    {#if children}<span class="kr-v">{@render children()}</span>
    {:else if value !== undefined}<span class={["kr-v", mono && "kr-v--mono", `kr-v--${tone}`]}>{value}</span>{/if}
    {#if description}<span class="kr-d kr-d--{tone}">{description}</span>{/if}
  </span>
</div>

<style>
  .kr { display: flex; align-items: baseline; gap: var(--sp-5); min-width: 0; padding: var(--sp-3) var(--sp-5); border-bottom: 1px solid var(--row-line); }
  .kr:last-child { border-bottom-color: transparent; }
  .kr-l { flex: 0 0 var(--irow-label, 7rem); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .kr-lead { display: inline-block; width: 1.1em; margin-right: var(--sp-1); font-family: var(--font-mono), monospace; font-weight: 700; text-align: center; }
  .kr-lead--success { color: var(--color-success); }
  .kr-lead--warn { color: var(--color-warning); }
  .kr-lead--danger { color: var(--color-danger); }
  .kr-c { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .kr-v { font-size: var(--fs-sm); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; color: var(--color-text); user-select: text; }
  .kr-v--mono { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); }
  .kr-v--warn { color: var(--color-warning); }
  .kr-v--danger { color: var(--color-danger); }
  .kr-v--success { color: var(--color-success); }
  .kr-v--muted { color: var(--color-subtext); }
  .kr-d { font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; user-select: text; }
  .kr-d--warn { color: var(--color-warning); }
  .kr-d--danger { color: var(--color-danger); }
</style>
