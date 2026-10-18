<script lang="ts">
  import { FolderInput, FolderOpen, Check, X, Star } from "@lucide/svelte";
  import { listAnimate } from "$lib/actions/listAnimate";
  import Num from "$components/Num.svelte";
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
  <div class="card">
    <h3 class="card-title">Ajouter un chemin</h3>
    <div class="add-row">
      <input
        type="text"
        bind:value={newPreset}
        onkeydown={handleKeydown}
        placeholder="D:\Encodage\Sorties"
        class="field-input"
        aria-label="Nouveau chemin prédéfini"
      />
      <button
        type="button"
        onclick={browsePreset}
        class="btn btn-secondary btn-sq"
        aria-label="Parcourir"
        title="Choisir un dossier"
      >
        <FolderInput class="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onclick={addPreset}
        disabled={!newPreset.trim()}
        class="btn btn-primary btn-sq"
        aria-label="Ajouter le chemin"
        title="Ajouter"
      >
        <Check class="w-3.5 h-3.5" />
      </button>
    </div>
  </div>

  <!-- Liste des presets -->
  <div class="card">
    <h3 class="card-title">
      Chemins enregistrés
      {#if presets.length > 0}<span class="count"><Num value={presets.length} /></span>{/if}
    </h3>
    {#if presets.length > 0}
      <ul class="preset-list" aria-label="Chemins prédéfinis" use:listAnimate>
        {#each [...new Set(presets)] as preset (preset)}
          {@const isDefault = preset === defaultPath}
          <li class="preset-row" class:preset-row--default={isDefault}>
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
            <span class="preset-path" title={preset}>{preset}</span>
            {#if isDefault}
              <span class="default-badge">Défaut</span>
            {/if}
            <button
              type="button"
              onclick={() => onRemove(preset)}
              class="icon-btn-inline icon-btn-inline--danger shrink-0"
              aria-label="Supprimer ce chemin"
            >
              <X class="w-3.5 h-3.5" />
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty"><FolderOpen class="w-3.5 h-3.5" /> Aucun chemin prédéfini</p>
    {/if}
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
  .count { padding: 1px 7px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 500; color: var(--color-subtext2); background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-full); }

  .add-row { display: flex; gap: 8px; }
  .field-input {
    flex: 1; min-width: 0; padding: 8px 12px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
    background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border);
    color: var(--color-text); border-radius: var(--radius-sm); outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .field-input:focus { border-color: var(--color-accent); }
  .btn-sq { padding-left: 12px; padding-right: 12px; }

  .preset-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .preset-row {
    display: flex; align-items: center; gap: 10px; padding: 9px 12px;
    background: var(--color-field, var(--color-surface)); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .preset-row:hover { border-color: var(--color-subtext2); }
  .preset-row--default, .preset-row--default:hover {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface));
  }
  .preset-path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text); }

  .icon-btn-inline {
    color: var(--color-subtext); background: transparent; border: none; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .icon-btn-inline:hover { color: var(--color-text); }
  .icon-btn-inline--danger:hover { color: var(--color-danger); }
  .icon-btn-inline :global(.star-on) { color: var(--color-accent); fill: currentColor; }

  .default-badge {
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); letter-spacing: 0.04em; text-transform: uppercase;
    padding: 2px 8px; flex-shrink: 0; white-space: nowrap;
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel));
    border: 1px solid color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    border-radius: var(--radius-full);
  }

  .empty { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0; padding: 18px; font-size: var(--fs-xs); color: var(--color-subtext); border: 1px dashed var(--color-border); border-radius: var(--radius-sm); }
</style>
