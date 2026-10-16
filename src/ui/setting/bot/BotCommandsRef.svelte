<script lang="ts">
  import { Terminal } from "@lucide/svelte";
  import BotCollapsible from "./BotCollapsible.svelte";
  import { BOT_COMMANDS } from "./botModel";

  let open = $state(false);
</script>

<BotCollapsible icon={Terminal} label="Commandes Discord disponibles" bind:open>
  <div class="commands-body">
    {#each BOT_COMMANDS as row (row.cmd)}
      <div class="cmd-row">
        <code class="cmd-name">{row.cmd}</code>
        <span class="cmd-desc">{row.desc}</span>
      </div>
    {/each}
    <div class="cmd-note">
      Limite : 2 commandes / 10 s par utilisateur · Les boutons via <code class="cmd-name-inline">!panel</code> répondent de façon éphémère.
    </div>
  </div>
</BotCollapsible>
