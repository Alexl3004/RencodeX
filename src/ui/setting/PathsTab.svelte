<script lang="ts">
  import { Folder, Trash2 } from "@lucide/svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { Button, EmptyState, Field, SettingGroup } from "#components/base";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { encoder } from "#lib/stores/encoder.svelte";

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
  // Dossier de la session en cours (choisi dans l'inspecteur, la revue ou le menu) : distinct du « Défaut » du démarrage.
  let sessionDir = $derived(encoder.outputDir);

  /** Chemin affiché en `direction: rtl` (ellipse au début, le dossier final reste lisible) : encadré de marques
   *  gauche-à-droite, sans quoi la ponctuation finale passe devant (« …|? » affiché « ?|Q:\… »). */
  const LRM = "\u200E";
  const ltr = (p: string) => `${LRM}${p}${LRM}`;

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
     « Définir par défaut », corbeille). Trois notions, un seul vocabulaire : dossiers prédéfinis (la liste), Défaut (le
     dossier pris à chaque démarrage), dossier de la session (celui du lot en cours, changeable sans toucher au défaut). -->
  <SettingGroup {boxed} title="Dossiers de sortie" description="Les dossiers prédéfinis sont proposés dans l'inspecteur, la revue et le menu Encodage. « Défaut » est le dossier pris à chaque démarrage ; en changer pendant la session ne le modifie pas.">
    {#snippet toolbar()}
    <div class="add-row">
      <Field
        bind:value={newPreset}
        onkeydown={handleKeydown}
        placeholder="Nouveau dossier prédéfini…"
        class="add-input"
        aria-label="Nouveau dossier prédéfini"
      />
      <Button variant="secondary" onclick={browsePreset} title="Choisir un dossier">Parcourir</Button>
      <Button variant="primary" onclick={addPreset} disabled={!newPreset.trim()} title="Ajouter ce dossier">Ajouter</Button>
    </div>
    {/snippet}
    <div class="session-row">
      <span class="session-cap">Session en cours</span>
      <span class="session-path" title={sessionDir}>{ltr(sessionDir || "—")}</span>
      {#if defaultPath && sessionDir && sessionDir !== defaultPath}
        <Button variant="ghost" size="sm" class="session-reset" onclick={() => void encoder.resetOutputDirToDefault()}
          title="Reprendre le dossier « Défaut » pour la session en cours">Revenir au défaut</Button>
      {/if}
    </div>
    {#if presets.length > 0}
      <ul class="preset-list" class:preset-list--flat={boxed} aria-label="Dossiers prédéfinis" use:listAnimate>
        {#each [...new Set(presets)] as preset (preset)}
          {@const isDefault = preset === defaultPath}
          <li class="preset-row">
            <Folder class="ico preset-ico" aria-hidden="true" />
            <!-- rtl : la fin du chemin reste visible (le dossier) ; les marques LRM gardent la ponctuation à sa place. -->
            <span class="preset-path" title={preset}>{ltr(preset)}</span>
            {#if isDefault}
              <Button variant="ghost" size="sm" class="default-pill" onclick={() => onSetDefault(null)} aria-pressed="true"
                title="Dossier par défaut, utilisé au démarrage (repli sur Téléchargements s'il a disparu). Cliquer pour le retirer.">Défaut</Button>
            {:else}
              <Button variant="ghost" size="sm" class="set-default" onclick={() => onSetDefault(preset)} title="Définir comme dossier de sortie par défaut">Définir par défaut</Button>
            {/if}
            <Button variant="ghost" size="sm" class="preset-remove" onclick={() => onRemove(preset)} aria-label="Retirer ce dossier de la liste" title="Retirer ce dossier de la liste (le dossier n'est pas supprimé)">
              <Trash2 class="ico" aria-hidden="true" />
            </Button>
          </li>
        {/each}
      </ul>
    {:else}
      <EmptyState title="Aucun dossier prédéfini" description="Saisissez un dossier ci-dessus ou choisissez-le avec « Parcourir », puis « Ajouter » : il sera proposé dans l'inspecteur, la revue et le menu Encodage." />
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
