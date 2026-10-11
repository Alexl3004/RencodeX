<script lang="ts">
  import { FolderInput, Check, X, Star } from "@lucide/svelte";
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

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Chemins de sortie</h2>
      <p class="section-desc">
        Ces chemins apparaîtront dans le menu de la DropZone, en plus de
        l'historique récent. Marquez-en un comme dossier de sortie par
        défaut pour qu'il soit utilisé automatiquement au démarrage — sans
        défaut, l'application retombe sur Téléchargements. Si le dossier
        par défaut a été supprimé ou déplacé, l'app revient aussi sur
        Téléchargements et vous prévient.
      </p>
    </div>
  </header>

  <!-- Champ d'ajout -->
  <div class="flex gap-2 mb-2">
    <input
      type="text"
      bind:value={newPreset}
      onkeydown={handleKeydown}
      placeholder="D:\Encodage\Sorties"
      class="field-input flex-1 px-3 py-2"
      aria-label="Nouveau chemin prédéfini"
    />
    <button
      type="button"
      onclick={browsePreset}
      class="btn btn-secondary font-mono text-[length:var(--fs-xs)] px-3"
      aria-label="Parcourir"
      title="Choisir un dossier"
    >
      <FolderInput class="w-3.5 h-3.5" />
    </button>
    <button
      type="button"
      onclick={addPreset}
      disabled={!newPreset.trim()}
      class="btn btn-primary font-mono text-[length:var(--fs-xs)] px-3"
      aria-label="Ajouter le chemin"
      title="Ajouter"
    >
      <Check class="w-3.5 h-3.5" />
    </button>
  </div>

  <!-- Liste des presets -->
  {#if presets.length > 0}
    <div class="space-y-1" role="list" aria-label="Chemins prédéfinis">
      {#each presets as preset}
        {@const isDefault = preset === defaultPath}
        <div
          class="flex items-center gap-2 px-3 py-2 rounded-[var(--radius-sm)] preset-row"
          class:preset-row--default={isDefault}
          style="background: var(--color-surface); border: 1px solid {isDefault ? 'var(--color-accent)' : 'var(--color-border)'};"
          role="listitem"
        >
          <button
            type="button"
            onclick={() => onSetDefault(isDefault ? null : preset)}
            class="icon-btn-inline shrink-0"
            aria-pressed={isDefault}
            aria-label={isDefault
              ? "Retirer comme dossier par défaut"
              : "Définir comme dossier de sortie par défaut"}
            title={isDefault
              ? "Dossier par défaut — cliquer pour retirer"
              : "Définir comme dossier de sortie par défaut"}
          >
            <Star class="w-3.5 h-3.5 {isDefault ? 'star-on' : ''}" />
          </button>
          <span
            class="font-mono text-[length:var(--fs-xs)] flex-1 min-w-0 truncate"
            style="color: var(--color-text); direction: rtl; text-align: left;"
            title={preset}>{preset}</span
          >
          {#if isDefault}
            <span class="default-badge">Défaut</span>
          {/if}
          <button
            type="button"
            onclick={() => onRemove(preset)}
            class="icon-btn-inline shrink-0"
            aria-label="Supprimer ce chemin"
          >
            <X class="w-3 h-3" />
          </button>
        </div>
      {/each}
    </div>
  {:else}
    <p
      class="font-mono text-[length:var(--fs-xs)] text-center py-2"
      style="color: var(--color-subtext); opacity: 0.5;"
    >
      Aucun chemin prédéfini
    </p>
  {/if}
</section>

<style>
  .content-section {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 4px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }

  .field-input {
    font-family: "Geist Mono", monospace;
    font-size: var(--fs-xs);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .field-input:focus {
    border-color: var(--color-accent);
  }

  .icon-btn-inline {
    color: var(--color-subtext);
    background: transparent;
    border: none;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .icon-btn-inline:hover {
    color: var(--color-text);
  }

  .preset-row--default {
    background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface)) !important;
  }

  .default-badge {
    font-family: "Geist Mono", monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border-radius: var(--radius-xs);
    padding: 2px 6px;
    flex-shrink: 0;
    white-space: nowrap;
  }
</style>
