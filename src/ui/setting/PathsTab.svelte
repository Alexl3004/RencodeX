<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Button, Field } from "#components/base";
  import ServiceChoices from "./service/ServiceChoices.svelte";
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

  /** « Téléchargements » : aucun dossier choisi. */
  const DOWNLOADS = "";
  const current = $derived(!defaultPath ? DOWNLOADS : defaultPath === sessionDir ? defaultPath : null);
  const choices = $derived([...new Set([...presets, ...(defaultPath ? [defaultPath] : [])])].map((p) => ({ id: p, label: p, desc: p === current ? "Utilisé" : "Proposé dans la revue et le menu Encodage" }))
    .concat({ id: DOWNLOADS, label: "Téléchargements", desc: current === DOWNLOADS ? "Utilisé" : "Le dossier de Windows" }));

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

<!-- Une seule notion : le dossier où iront les prochaines vidéos. Le choisir ici (Parcourir, saisie ou liste) vaut tout
     de suite et aux prochains démarrages. La liste garde les dossiers déjà choisis, pour y revenir en un clic. -->
<ServicePanel title="Dossiers de sortie" note="Le dossier choisi sert tout de suite, et aux prochains démarrages">
  <div class="add-row">
    <Field bind:value={newPreset} onkeydown={handleKeydown} placeholder="Chemin d'un dossier…" class="add-input" aria-label="Chemin d'un dossier de sortie" />
    {#if newPreset.trim()}<Button variant="primary" onclick={addPreset} title="Utiliser le dossier saisi">Ajouter</Button>{/if}
    <Button variant="secondary" onclick={browsePreset} title="Choisir un dossier et l'utiliser">Parcourir</Button>
  </div>
  {#if sessionDir && defaultPath && sessionDir !== defaultPath}
    <div class="session-row">
      <span class="session-path" title={sessionDir}>{ltr(sessionDir)}</span>
      <span class="sub">jusqu'à la fermeture</span>
      <Button variant="ghost" size="sm" onclick={() => void onUse(sessionDir)} title="Dossier choisi jusqu'à la fermeture de l'application. Cliquer pour le garder aux prochains démarrages.">Garder ce dossier</Button>
    </div>
  {/if}
  <ServiceChoices label="Dossier des prochaines vidéos" options={choices} value={current ?? "?"} onchange={(p) => void onUse(p || null)}>
    {#snippet action(p)}
      {#if p !== DOWNLOADS}<Button variant="ghost" size="sm" class="preset-remove" onclick={() => onRemove(p)} aria-label="Retirer {p} de la liste" title="Retirer de la liste (le dossier n'est pas supprimé)"><X class="ico" aria-hidden="true" /></Button>{/if}
    {/snippet}
  </ServiceChoices>
  <p class="foot">Retirer un dossier de la liste ne le supprime pas.</p>
</ServicePanel>

<style>
  .add-row { display: flex; gap: var(--sp-3); margin: var(--sp-5) 0; }
  .add-row :global(.add-input) { flex: 1 1 0; min-width: 0; }
  .session-row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-lg); border-top: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-text); }
  .session-path { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
  :global(.btn.preset-remove) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  :global(.btn.preset-remove:hover) { color: var(--color-danger); }
  .sub { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .foot { margin: auto 0 0; padding-top: var(--sp-5); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
</style>
