<!-- AppearanceStatusGroup.svelte — Paramètres › Apparence › Couleurs d'état :
     pastilles succès / avertissement / erreur. Le titre du groupe est l'ancre de recherche
     « Couleurs d'état » (settingsIndex.ts) : ne pas le renommer sans mettre l'index à jour. -->
<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { Button, SettingGroup, SettingRow } from "$components/base";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";

  const STATUS = [
    { key: "success", label: "Succès" },
    { key: "warning", label: "Avertissement" },
    { key: "danger",  label: "Erreur" },
  ] as const;
</script>

<SettingGroup title="Couleurs d'état" description="Couleurs des messages de réussite, d'avertissement et d'erreur.">
  <SettingRow title="Pastilles de couleur" description="Cliquez sur une pastille pour la modifier.">
    <div class="status-row">
      {#each STATUS as st}
        {@const color = appearance.statusColor(st.key)}
        <label class="status-item" title={st.label}>
          <span class="swatch" style="background: {color};">
            <input
              type="color"
              value={color}
              aria-label="Couleur : {st.label}"
              oninput={(e) => appearance.setStatus(st.key, (e.currentTarget as HTMLInputElement).value)}
            />
          </span>
          <span>{st.label}</span>
        </label>
      {/each}
      {#if Object.keys(appearance.status).length}
        <Button size="sm" variant="ghost" onclick={() => appearance.clearStatus()} title="Rétablir les couleurs d'état">
          <RotateCcw size={12} /> Rétablir
        </Button>
      {/if}
    </div>
  </SettingRow>
</SettingGroup>

<style>
  .status-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-4); }
  .status-item {
    display: inline-flex; align-items: center; gap: var(--sp-4); padding: 2px 10px 2px 3px;
    font-size: var(--fs-sm); color: var(--color-text); cursor: pointer;
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .swatch { position: relative; width: 20px; height: 20px; overflow: hidden; flex-shrink: 0; border: 1px solid var(--color-border2); border-radius: 50%; }
  .swatch input { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); opacity: 0; cursor: pointer; border: none; padding: 0; }
</style>
