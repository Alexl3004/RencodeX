<script lang="ts">
  import { Folder, Trash2 } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { Button, EmptyState, Field, SettingGroup } from "#components/base";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";

  let {
    presets,
    defaultPath,
    onAdd,
    onRemove,
    onSetDefault,
    boxed = false,
  }: {
    presets: string[];
    defaultPath: string;
    onAdd: (path: string) => Promise<void>;
    onRemove: (path: string) => Promise<void>;
    onSetDefault: (path: string | null) => Promise<void>;
    /** Direction B : le groupe tient dans une carte ; les chemins y sont des lignes à plat séparées par des filets. */
    boxed?: boolean;
  } = $props();

  let newPreset = $state("");

  async function addPreset() {
    const p = newPreset.trim();
    if (!p || presets.includes(p)) return;
    newPreset = "";
    await onAdd(p);
  }

  async function browsePreset() {
    const dir = await openDialog({ directory: true });
    if (dir && typeof dir === "string") {
      newPreset = dir;
    }
  }

  async function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      await addPreset();
    }
  }
</script>

<!-- Maquette L4-05 : « Dossiers de sortie » ; champ + Parcourir + Ajouter ; une carte par chemin (dossier, « Défaut » ou
     « Définir par défaut », corbeille). -->
  <SettingGroup {boxed} title="Dossiers de sortie" description="Chemins prédéfinis proposés dans l'inspecteur. Le dossier par défaut sert au démarrage.">
    {#snippet toolbar()}
    <div class="add-row">
      <Field
        bind:value={newPreset}
        onkeydown={handleKeydown}
        placeholder="Nouveau chemin prédéfini…"
        class="add-input"
        aria-label="Nouveau chemin prédéfini"
      />
      <Button variant="secondary" onclick={browsePreset} title="Choisir un dossier">Parcourir</Button>
      <Button variant="primary" onclick={addPreset} disabled={!newPreset.trim()} title="Ajouter ce chemin">Ajouter</Button>
    </div>
    {/snippet}
    {#if presets.length > 0}
      <ul class="preset-list" class:preset-list--flat={boxed} aria-label="Chemins prédéfinis" use:listAnimate>
        {#each [...new Set(presets)] as preset (preset)}
          {@const isDefault = preset === defaultPath}
          <li class="preset-row">
            <Folder class="ico preset-ico" aria-hidden="true" />
            <span class="preset-path" title={preset}>{preset}</span>
            {#if isDefault}
              <Button variant="ghost" size="sm" class="default-pill" onclick={() => onSetDefault(null)} aria-pressed="true"
                title="Dossier par défaut, utilisé au démarrage (repli sur Téléchargements s'il a disparu). Cliquer pour le retirer.">Défaut</Button>
            {:else}
              <Button variant="ghost" size="sm" class="set-default" onclick={() => onSetDefault(preset)} title="Définir comme dossier de sortie par défaut">Définir par défaut</Button>
            {/if}
            <Button variant="ghost" size="sm" class="preset-remove" onclick={() => onRemove(preset)} aria-label="Supprimer ce chemin" title="Supprimer ce chemin">
              <Trash2 class="ico" aria-hidden="true" />
            </Button>
          </li>
        {/each}
      </ul>
    {:else}
      <EmptyState title="Aucun chemin prédéfini" description="Saisissez un dossier ci-dessus ou choisissez-le avec « Parcourir », puis « Ajouter » : il sera proposé dans l'inspecteur." />
    {/if}
  </SettingGroup>

<style>
  .add-row { flex: 1 1 auto; display: flex; gap: var(--sp-3); }
  .add-row :global(.add-input) { flex: 1 1 auto; min-width: 0; margin-right: var(--sp-3); }

  .preset-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .preset-row {
    display: flex; align-items: center; gap: var(--sp-4); min-height: 44px; padding: 0 var(--sp-3) 0 var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .preset-list--flat { gap: 0; margin: var(--sp-3) calc(-1 * var(--sp-5)) calc(-1 * var(--sp-4)); }
  .preset-list--flat .preset-row { background: none; border: 0; border-radius: 0; border-top: 1px solid var(--row-line); }
  .preset-row :global(.preset-ico) { flex: none; color: var(--color-subtext); }
  .preset-path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; font-size: var(--fs-body-lg); color: var(--color-text); }
  .preset-row :global(.btn.default-pill) { min-height: 0; height: var(--ctl-h-sm); padding: 0 var(--sp-4); border-radius: var(--radius-full); background: var(--color-accent-fill); color: var(--color-on-accent); font-size: var(--fs-xs); font-weight: 600; }
  .preset-row :global(.btn.set-default) { font-weight: 400; font-size: var(--fs-xs); color: var(--color-text); }
  .preset-row :global(.btn.preset-remove) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .preset-row :global(.btn.preset-remove:hover) { color: var(--color-danger); }
</style>
