<script lang="ts">
  import { X } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { Button, Field } from "#components/base";
  import ServicePanel from "./service/ServicePanel.svelte";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { encoder } from "#lib/stores/encoder.svelte";

  let {
    presets,
    defaultPath,
    onRemove,
    onUse,
  }: {
    presets: string[];
    defaultPath: string;
    onRemove: (path: string) => Promise<void>;
    /** Dossier des prochaines vidéos, tout de suite et aux prochains démarrages ; `null` = Téléchargements. */
    onUse: (path: string | null) => Promise<void>;
  } = $props();

  let newPreset = $state("");
  // Dossier où iront les prochaines vidéos. Il peut différer du dossier de cette page après un choix dans le menu Encodage.
  let sessionDir = $derived(encoder.outputDir);

  /** Chemin affiché en `direction: rtl` (ellipse au début, le dossier final reste lisible) : encadré de marques
   *  gauche-à-droite, sans quoi la ponctuation finale passe devant (« …|? » affiché « ?|Q:\… »). */
  const LRM = "\u200E";
  const ltr = (p: string) => `${LRM}${p}${LRM}`;

  async function addPreset() {
    const p = newPreset.trim();
    if (!p) return;
    newPreset = "";
    await onUse(p);
  }

  async function browsePreset() {
    const dir = await openDialog({ directory: true, defaultPath: sessionDir || undefined });
    if (dir && typeof dir === "string") await onUse(dir);
  }

  async function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      await addPreset();
    }
  }
</script>

<!-- Une seule notion : le dossier où iront les prochaines vidéos. Le choisir ici (Parcourir, Ajouter, Utiliser) vaut tout
     de suite et aux prochains démarrages. La liste garde les dossiers déjà choisis, pour y revenir en un clic. -->
<ServicePanel title="Dossiers de sortie" note="Le dossier choisi sert tout de suite, et aux prochains démarrages">
  <div class="add-row">
    <Field bind:value={newPreset} onkeydown={handleKeydown} placeholder="Chemin d'un dossier…" class="add-input" aria-label="Chemin d'un dossier de sortie" />
    <Button variant="secondary" onclick={browsePreset} title="Choisir un dossier et l'utiliser">Parcourir</Button>
    <Button variant="primary" onclick={addPreset} disabled={!newPreset.trim()} title="Utiliser le dossier saisi">Ajouter</Button>
  </div>
  {#if defaultPath && sessionDir && sessionDir !== defaultPath}
    <div class="session-row">
      <span class="session-path" title={sessionDir}>{ltr(sessionDir)}</span>
      <span class="sub">jusqu'à la fermeture</span>
      <Button variant="ghost" size="sm" onclick={() => void onUse(sessionDir)} title="Dossier choisi jusqu'à la fermeture de l'application. Cliquer pour le garder aux prochains démarrages.">Garder ce dossier</Button>
    </div>
  {/if}
  <ul class="preset-list" aria-label="Dossiers déjà choisis" use:listAnimate>
    {#each [...new Set(presets)] as preset (preset)}
      {@const isDefault = preset === defaultPath && preset === sessionDir}
      <li class={["preset-row", isDefault && "on"]}>
        <!-- rtl : la fin du chemin reste visible (le dossier) ; les marques LRM gardent la ponctuation à sa place. -->
        <span class="preset-path mono" title={preset}>{ltr(preset)}</span>
        {#if isDefault}
          <Button variant="ghost" size="sm" class="used" onclick={() => onUse(null)} aria-pressed="true" title="Vos prochaines vidéos iront ici. Cliquer pour revenir à Téléchargements.">Utilisé</Button>
        {:else}
          <Button variant="ghost" size="sm" onclick={() => onUse(preset)} title="Envoyer les prochaines vidéos dans ce dossier">Utiliser</Button>
        {/if}
        <Button variant="ghost" size="sm" class="preset-remove" onclick={() => onRemove(preset)} aria-label="Retirer ce dossier de la liste" title="Retirer ce dossier de la liste (le dossier n'est pas supprimé)"><X class="ico" aria-hidden="true" /></Button>
      </li>
    {:else}
      <li class="empty">Aucun autre dossier. Choisissez-en un avec « Parcourir » : vos prochaines vidéos y iront tout de suite.</li>
    {/each}
  </ul>
  <p class="foot">Les autres dossiers restent proposés dans la revue et le menu Encodage. Retirer un dossier de la liste ne le supprime pas.</p>
</ServicePanel>

<style>
  .add-row { display: flex; gap: var(--sp-3); margin: var(--sp-5) 0; }
  .add-row :global(.add-input) { flex: 1 1 0; min-width: 0; }
  .session-row, .preset-row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-lg); padding: 0 var(--sp-4); border-bottom: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-text); }
  .preset-list { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--color-border); }
  .preset-row.on { background: var(--row-selected); }
  .session-path, .preset-path { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
  .preset-row :global(.btn.used) { color: var(--color-success); }
  .preset-row :global(.btn.preset-remove) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .preset-row :global(.btn.preset-remove:hover) { color: var(--color-danger); }
  .sub { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .empty { padding: var(--sp-5) 0; font-size: var(--fs-sm); color: var(--color-subtext); }
  .foot { margin: auto 0 0; padding-top: var(--sp-5); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
</style>
