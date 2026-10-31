<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { FlaskConical, ShieldCheck } from "@lucide/svelte";
  import BotCollapsible from "./BotCollapsible.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";

  let { diag }: { diag: BotDiagnostic } = $props();

  let open = $state(false);

  const tests = [
    { key: "token", label: "Token",           run: () => diag.token() },
    { key: "cmd",   label: "Salon commandes", run: () => diag.cmdChannel() },
    { key: "log",   label: "Salon logs",      run: () => diag.logChannel() },
    { key: "panel", label: "Panneau",         run: () => diag.panel() },
  ];
</script>

{#snippet pill(key: string)}
  {#if key in diag.results}
    <span
      class="test-pill {diag.results[key] ? 'test-pill--ok' : 'test-pill--ko'}"
      role="img"
      aria-label={diag.results[key] ? "Test réussi" : "Test échoué"}
    >{diag.results[key] ? "✓" : "✗"}</span>
  {/if}
{/snippet}

<BotCollapsible icon={FlaskConical} label="Diagnostic" bind:open>
  <div class="diag-body">
    <p class="cred-note diag-note">
      Teste les valeurs saisies ci-dessus (même non sauvegardées). Les salons et le
      panneau reçoivent un vrai message. « Tout tester » inclut le panneau et l'accès.
      Détails dans le Journal.
    </p>

    <div class="diag-grid">
      {#each tests as t (t.key)}
        <button type="button" class="ctrl-btn ctrl-btn--secondary" onclick={t.run} disabled={diag.busy}>
          {t.label}
          {#if diag.busyKey === t.key}
            <Loader size={10} stroke={1.5} color="currentColor" />
          {:else}
            {@render pill(t.key)}
          {/if}
        </button>
      {/each}
      <button type="button" class="ctrl-btn ctrl-btn--success" onclick={() => diag.all()} disabled={diag.busy}>
        Tout tester
        {#if diag.testingAll}<Loader size={10} stroke={1.5} color="currentColor" />{/if}
      </button>
    </div>

    <div class="access-add-row">
      <input
        type="text"
        bind:value={diag.accessInput}
        placeholder="ID utilisateur à tester (config sauvegardée)"
        class="cred-input"
        autocomplete="off"
        inputmode="numeric"
        maxlength="20"
        aria-label="ID utilisateur à tester"
        onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); diag.access(); } }}
      />
      <button type="button" class="save-creds-btn" onclick={() => diag.access()}
        disabled={diag.busy || !diag.accessInput.trim()}>
        <ShieldCheck class="w-3.5 h-3.5" />
        Tester l'accès
        {#if diag.busyKey === "access"}
          <Loader size={10} stroke={1.5} color="currentColor" />
        {:else}
          {@render pill("access")}
        {/if}
      </button>
    </div>
  </div>
</BotCollapsible>
