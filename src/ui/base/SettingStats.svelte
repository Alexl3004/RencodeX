<!--
  SettingStats — bandeau de chiffres clés en tête d'une page Paramètres (direction B) : 2 à 4 tuiles, chacune un libellé,
  une valeur et un détail facultatif ; une pastille colorée dit l'état (ok, avertissement, erreur, inactif, en cours).
  Lecture seule : les actions restent dans les cartes de la page.
-->
<script lang="ts">
  export type StatTone = "ok" | "warn" | "error" | "off" | "busy";
  export type StatItem = { label: string; value: string; detail?: string; tone?: StatTone; mono?: boolean };

  let { items, label = "Chiffres clés" }: { items: StatItem[]; label?: string } = $props();
</script>

<dl class="sst" aria-label={label}>
  {#each items as it (it.label)}
    <div class="sst-tile">
      <dt class="sst-label">
        {#if it.tone}<span class="sst-dot sst-dot--{it.tone}" aria-hidden="true"></span>{/if}
        {it.label}
      </dt>
      <dd class="sst-value">{it.value}</dd>
      {#if it.detail}<dd class={["sst-detail", it.mono && "font-mono"]} title={it.detail}>{it.detail}</dd>{/if}
    </div>
  {/each}
</dl>

<style>
  .sst { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--sp-5); }
  .sst-tile {
    min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .sst-label { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .sst-value { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .sst-detail { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sst-dot { flex: none; width: var(--sp-3); height: var(--sp-3); border-radius: var(--radius-full); background: var(--color-subtext2); }
  .sst-dot--ok { background: var(--color-success); }
  .sst-dot--warn { background: var(--color-warning); }
  .sst-dot--error { background: var(--color-danger); }
  .sst-dot--busy { background: var(--color-accent-fill); }
</style>
