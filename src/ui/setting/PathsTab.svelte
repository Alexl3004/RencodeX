<script lang="ts">
  import { Folder, Trash2 } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { Button, EmptyState, Field, SettingGroup } from "#components/base";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { encoder } from "#lib/stores/encoder.svelte";

  let {
    presets,
    defaultPath,
    onRemove,
    onUse,
    boxed = false,
  }: {
    presets: string[];
    defaultPath: string;
    onRemove: (path: string) => Promise<void>;
    /** Dossier des prochaines vidéos, tout de suite et aux prochains démarrages ; `null` = Téléchargements. */
    onUse: (path: string | null) => Promise<void>;
    /** Direction B : le groupe tient dans une carte ; les chemins y sont des lignes à plat séparées par des filets. */
    boxed?: boolean;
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
  <SettingGroup {boxed} title="Dossiers de sortie" description="Le dossier choisi sert tout de suite et aux prochains démarrages. Les autres restent dans la liste, proposés aussi dans la revue et le menu Encodage.">
    {#snippet toolbar()}
    <div class="add-row">
      <Field
        bind:value={newPreset}
        onkeydown={handleKeydown}
        placeholder="Chemin d'un dossier…"
        class="add-input"
        aria-label="Chemin d'un dossier de sortie"
      />
      <Button variant={newPreset.trim() ? "secondary" : "primary"} onclick={browsePreset} title="Choisir un dossier et l'utiliser">Parcourir</Button>
      <Button variant={newPreset.trim() ? "primary" : "secondary"} onclick={addPreset} disabled={!newPreset.trim()} title="Utiliser le dossier saisi">Ajouter</Button>
    </div>
    {/snippet}
    <div class="session-row">
      <span class="session-cap">Vos prochaines vidéos iront dans</span>
      <span class="session-path" title={sessionDir}>{ltr(sessionDir || "—")}</span>
      {#if defaultPath && sessionDir && sessionDir !== defaultPath}
        <Button variant="ghost" size="sm" class="session-reset" onclick={() => void onUse(sessionDir)}
          title="Dossier choisi jusqu'à la fermeture de l'application. Cliquer pour le garder aux prochains démarrages.">Garder ce dossier</Button>
      {/if}
    </div>
    {#if presets.length > 0}
      <ul class="preset-list" class:preset-list--flat={boxed} aria-label="Dossiers déjà choisis" use:listAnimate>
        {#each [...new Set(presets)] as preset (preset)}
          {@const isDefault = preset === defaultPath && preset === sessionDir}
          <li class="preset-row">
            <Folder class="ico preset-ico" aria-hidden="true" />
            <!-- rtl : la fin du chemin reste visible (le dossier) ; les marques LRM gardent la ponctuation à sa place. -->
            <span class="preset-path" title={preset}>{ltr(preset)}</span>
            {#if isDefault}
              <Button variant="ghost" size="sm" class="default-pill" onclick={() => onUse(null)} aria-pressed="true"
                title="Vos prochaines vidéos iront ici. Cliquer pour revenir à Téléchargements.">Utilisé</Button>
            {:else}
              <Button variant="ghost" size="sm" class="set-default" onclick={() => onUse(preset)} title="Envoyer les prochaines vidéos dans ce dossier">Utiliser</Button>
            {/if}
            <Button variant="ghost" size="sm" class="preset-remove" onclick={() => onRemove(preset)} aria-label="Retirer ce dossier de la liste" title="Retirer ce dossier de la liste (le dossier n'est pas supprimé)">
              <Trash2 class="ico" aria-hidden="true" />
            </Button>
          </li>
        {/each}
      </ul>
    {:else}
      <EmptyState title="Aucun autre dossier" description="Choisissez un dossier avec « Parcourir » : vos prochaines vidéos y iront tout de suite." />
    {/if}
  </SettingGroup>

<style>
  .add-row { flex: 1 1 auto; display: flex; gap: var(--sp-3); }
  .add-row :global(.add-input) { flex: 1 1 auto; min-width: 0; margin-right: var(--sp-3); }

  /* Dossier de la session : une ligne de texte au-dessus de la liste (pas une carte), même grammaire que les chemins. */
  .session-row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); margin-bottom: var(--sp-3); }
  .session-cap { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .session-path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; font-size: var(--fs-body); color: var(--color-text); }
  .session-row :global(.btn.session-reset) { flex: none; font-weight: 400; font-size: var(--fs-xs); }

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
