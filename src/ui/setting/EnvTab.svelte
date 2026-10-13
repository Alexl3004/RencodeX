<script lang="ts">
  import { Check, Terminal } from "@lucide/svelte";

  type EffectiveConfig = {
    ffmpeg_path: string;
    discord_token_set: boolean;
    discord_log_channel_id: string;
    discord_cmd_channel_id: string;
  };

  type SavedConfig = {
    ffmpeg_path: string;
    discord_log_channel_id: string;
    discord_cmd_channel_id: string;
  };

  let {
    effective,
    form,
  }: {
    effective: EffectiveConfig | null;
    form: SavedConfig;
  } = $props();

  const vars = $derived([
    {
      key: "RENCODEX_FFMPEG_PATH",
      active: !!effective?.ffmpeg_path,
    },
    {
      key: "RENCODEX_DISCORD_TOKEN",
      active: effective?.discord_token_set,
    },
    {
      key: "RENCODEX_DISCORD_LOG_CHANNEL",
      active: !!effective?.discord_log_channel_id,
    },
    {
      key: "RENCODEX_DISCORD_CMD_CHANNEL",
      active: !!effective?.discord_cmd_channel_id,
    },
  ]);
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Variables d'environnement</h2>
      <p class="section-desc">
        Surcharge de la configuration via les variables système détectées au
        démarrage.
      </p>
    </div>
  </header>

  <div class="card">
    <h3 class="card-title">Variables détectées</h3>
    <ul class="env-list" aria-label="Variables d'environnement actives">
      {#each vars as v}
        <li class="env-row" class:env-row--on={v.active}>
          <span class="env-icon" aria-hidden="true"><Terminal class="w-3.5 h-3.5" /></span>
          <code class="env-key">{v.key}</code>
          <span
            class="env-pill"
            class:env-pill--on={v.active}
            aria-label={v.active ? "Variable définie" : "Variable non définie"}
          >
            {#if v.active}<Check class="w-3 h-3" />Définie{:else}Non définie{/if}
          </span>
        </li>
      {/each}
    </ul>
  </div>
</section>

<style>
  .content-section { padding: 28px 32px; display: flex; flex-direction: column; gap: 16px; }
  .section-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 4px; padding-bottom: 20px; border-bottom: 1px solid var(--color-border); }
  .section-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 6px; }
  .section-desc { font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.6; max-width: 380px; margin: 0; }

  .card { padding: 18px 20px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .card-title { display: flex; align-items: center; gap: 9px; margin: 0 0 14px; font-size: var(--fs-md); font-weight: 600; letter-spacing: -0.01em; color: var(--color-text); }
  .card-title::before { content: ""; width: 3px; height: 14px; border-radius: 1px; background: var(--color-accent); }

  .env-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .env-row {
    display: flex; align-items: center; gap: 10px; padding: 10px 12px;
    background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  }
  .env-row--on { border-color: color-mix(in srgb, var(--color-success) 30%, var(--color-border)); }
  .env-icon { display: inline-flex; color: var(--color-subtext2); }
  .env-key { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }

  /* Pastille d'état : même style que les badges de l'onglet Encodage. */
  .env-pill {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; white-space: nowrap;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); letter-spacing: 0.04em;
    color: var(--color-subtext2); background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-full);
  }
  .env-pill--on {
    color: var(--color-success);
    border-color: color-mix(in srgb, var(--color-success) 30%, var(--color-border));
    background: color-mix(in srgb, var(--color-success) 8%, var(--color-panel));
  }
</style>
