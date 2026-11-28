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
      Tapez <code class="cmd-name-inline">/</code> dans le salon de commandes pour les voir · Limite : 2 commandes / 10 s par utilisateur · Consultations et boutons du panneau répondent en privé.
    </div>
  </div>
</BotCollapsible>
