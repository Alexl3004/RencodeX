<!-- BotCommandsRef.svelte — rubrique « Commandes à taper dans Discord ». -->
<script lang="ts">
  import { BOT_COMMANDS } from "./botModel";
</script>

<dl class="cmds">
  {#each BOT_COMMANDS as row (row.cmd)}
    <div><dt>{row.cmd}</dt><dd>{row.desc}</dd></div>
  {/each}
</dl>
<p class="cmds-note">
  Tapez / dans le salon de commandes pour les voir. Deux commandes toutes les 10 secondes au maximum, par personne.
  Les consultations et les boutons du panneau répondent en privé.
</p>

<style>
  .cmds { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: var(--sp-3) var(--sp-7); margin: 0; font-size: var(--fs-xs); line-height: 1.5; }
  .cmds div { display: grid; grid-template-columns: calc(var(--ctl-h-lg) * 2) minmax(0, 1fr); }
  .cmds dt { font-family: var(--font-mono), monospace; color: var(--color-text); }
  .cmds dd { margin: 0; color: var(--color-subtext); }
  .cmds-note { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
