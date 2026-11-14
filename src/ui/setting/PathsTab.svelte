<script lang="ts">
  import { FolderInput, FolderOpen, Check, X, Star } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { Button, EmptyState, Field, SettingGroup } from "#components/base";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";

  let {
    presets,
    defaultPath,
    onAdd,
    onRemove,
    onSetDefault,
  }: {
    presets: string[];
    defaultPath: string;
    onAdd: (path: string) => Promise<void>;
    onRemove: (path: string) => Promise<void>;
    onSetDefault: (path: string | null) => Promise<void>;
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

<!-- Sans conteneur : la fenêtre place ces groupes dans sa colonne (page en colonnes). -->

  <!-- Champ d'ajout -->
  <SettingGroup title="Ajouter un chemin" padded>
    <div class="add-row">
      <Field
        bind:value={newPreset}
        onkeydown={handleKeydown}
        placeholder="D:\Encodage\Sorties"
        mono
        class="add-input"
        aria-label="Nouveau chemin prédéfini"
      />
      <Button variant="secondary" onclick={browsePreset} aria-label="Parcourir" title="Choisir un dossier">
        <FolderInput class="ico" aria-hidden="true" />
      </Button>
      <Button variant="primary" onclick={addPreset} disabled={!newPreset.trim()} aria-label="Ajouter le chemin" title="Ajouter">
        <Check class="ico" aria-hidden="true" />
      </Button>
    </div>
  </SettingGroup>

  <!-- Liste des chemins : lignes séparées par des filets (pas de cadres) ; le défaut est marqué par l'étoile et « Défaut ». -->
  <SettingGroup title={presets.length > 0 ? `Chemins enregistrés (${presets.length})` : "Chemins enregistrés"}>
    {#if presets.length > 0}
      <ul class="preset-list" aria-label="Chemins prédéfinis" use:listAnimate>
        {#each [...new Set(presets)] as preset (preset)}
          {@const isDefault = preset === defaultPath}
          <li class="preset-row">
            <Button
              variant="ghost"
              size="sm"
              class="preset-star"
              onclick={() => onSetDefault(isDefault ? null : preset)}
              aria-pressed={isDefault}
              aria-label={isDefault
                ? "Retirer comme dossier par défaut"
                : "Définir comme dossier de sortie par défaut"}
              title={isDefault
                ? "Dossier par défaut — cliquer pour retirer"
                : "Définir comme dossier de sortie par défaut"}
            >
              <Star class="ico {isDefault ? 'star-on' : ''}" aria-hidden="true" />
            </Button>
            <span class="preset-path" title={preset}>{preset}</span>
            {#if isDefault}
              <span class="default-badge" title="Utilisé au démarrage. Si le dossier a disparu, repli sur Téléchargements (vous êtes prévenu).">Défaut</span>
            {/if}
            <Button variant="ghost" size="sm" class="preset-remove" onclick={() => onRemove(preset)} aria-label="Supprimer ce chemin" title="Supprimer ce chemin">
              <X class="ico" aria-hidden="true" />
            </Button>
          </li>
        {/each}
      </ul>
    {:else}
      <EmptyState title="Aucun chemin prédéfini" />
    {/if}
  </SettingGroup>

<style>
  .add-row { display: flex; gap: var(--sp-3); }
  .add-row :global(.add-input) { flex: 1 1 auto; min-width: 0; }

  .preset-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .preset-row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--sr-min-h, 40px); }
  .preset-row + .preset-row { border-top: 1px solid var(--row-line); }
  .preset-path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }
  .preset-row :global(.star-on) { color: var(--color-accent); fill: currentColor; }
  .preset-row :global(.btn.preset-remove:hover) { color: var(--color-danger); }

  /* « Défaut » : texte simple, comme les autres badges (pas de pastille teintée). */
  .default-badge { flex-shrink: 0; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
