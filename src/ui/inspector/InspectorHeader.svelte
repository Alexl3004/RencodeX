<!--
  InspectorHeader — en-tête FIXE de l'inspecteur (direction « Studio ») : UNE barre de 40 px (--bar-h), même hauteur et
  même fond que la barre de la file d'attente en face, pour que les filets se prolongent de part et d'autre du séparateur.
    Mono (maquette L2-01) : « Source » + nom du fichier source, coupé au milieu pour garder l'épisode
    (« The Exiled Heavy Knight… S01E22 » ; infobulle = chemin complet), puis « Ouvrir le dossier », « Fiche détaillée »
    et un menu « … » : Ouvrir le Studio (gardé, absent de la maquette), réglages d'affichage (aperçu, flou), essai
    d'encodage, copier le chemin.
    Multi : « N fichiers sélectionnés » + sous-ligne du modèle (« taille · durée ») à droite.
    Fantôme : « Aucun fichier sélectionné » en atténué.
  Les faits (type, taille, durée, conteneur) et le nom de sortie ne sont plus ici : ils sont dans les résumés et le
  contenu des sections Infos et Sortie. Contenu décidé par #lib/inspector/headerModel.
-->
<script lang="ts">
  import { shortcutLabel, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { Clapperboard, Copy, Ellipsis, EyeOff, FlaskConical, Folder, Image, Maximize2, PanelRightClose } from "@lucide/svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { appLog } from "#lib/stores/app/appLog";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { openStudio, studioUnavailableReason } from "#lib/sync/openStudio";
  import type { InspectorHeaderModel } from "#lib/inspector/headerModel";
  import { inspectorPreview } from "#lib/stores/app/inspectorPreview.svelte";
  import { sampleEncode } from "#lib/stores/encoding/sampleEncode.svelte";

  type Props = {
    model: InspectorHeaderModel;
    ghost?: boolean;
    /** Chemin du fichier unique ciblé ; absent en multi / fantôme (pas d'actions). */
    path?: string | null;
    /** « Fiche » : ouvre la fiche détaillée du fichier (en place de la file), sur la section affichée. */
    onfiche?: () => void;
  };
  let { model, ghost = false, path = null, onfiche }: Props = $props();

  // Fantôme : pas de nom dans l'en-tête, le titre « Aucun fichier sélectionné » est dans le contenu (maquette L1-01).
  const nameText = $derived(ghost ? "" : model.title);
  /** Coupe au milieu (maquette L2-01) : le début s'abrège, la fin à partir de l'épisode (« S01E22 ») reste visible. */
  const nameSplit = $derived.by(() => {
    if (model.kind !== "single" || ghost) return null;
    const m = /\bS\d{1,2}E\d{1,4}\b/i.exec(nameText);
    if (!m || m.index === 0) return null;
    const tail = nameText.slice(m.index, m.index + m[0].length);
    return { head: nameText.slice(0, m.index).replace(/[\s._-]+$/, ""), tail };
  });

  // « Ouvrir le Studio » : caler l'audio et les sous-titres, ajouter un sous-titre (même chemin que le menu du fichier).
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);
  const studioReason = $derived(file ? studioUnavailableReason(file, encoder.encoding) : "Fichier introuvable");
  const meta = $derived(model.kind === "multi" ? model.subtitle : "");

  // Menu « … » : ouvert sous le bouton, aligné sur son bord droit (bord de la fenêtre).
  let more = $state<{ x: number; y: number } | null>(null);
  function openMore(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    more = { x: r.right, y: r.bottom + 2 };
  }
  function act(fn: () => void) {
    more = null;
    fn();
  }

  async function copyPath() {
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      appLog(`Chemin copié : ${path}`, "info");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
    }
  }

  function openFolder() {
    if (!path) return;
    invoke("reveal_in_explorer", { path }).catch((e) => console.error("reveal_in_explorer", e));
  }
</script>

<header class="ih" data-kind={model.kind}>
  <!-- Fichier unique : le nom affiché ici est celui de la SOURCE (la file montre le nom de sortie) ; on le dit. -->
  <div class="ih-id">
    {#if model.kind === "single" && !ghost}<span class="ih-tag">Source</span>{/if}
    <div class="ih-name" class:ih-ph={ghost} class:ih-name--split={!!nameSplit} title={ghost ? undefined : model.kind === "single" ? `Fichier source : ${path ?? model.title}` : model.title}>
      {#if nameSplit}<span class="ih-head">{nameSplit.head}</span><span class="ih-tail">{nameSplit.tail}</span>{:else}{nameText}{/if}
    </div>
  </div>
  {#if meta}<span class="ih-meta" title={meta}>{meta}</span>{/if}
  {#if ghost}
    <!-- Aucune cible (maquette L1-01) : les actions restent à leur place, inactives. -->
    <div class="ih-side">
      <Button variant="ghost" size="sm" class="ih-btn" disabled title="Aucun fichier sélectionné" aria-label="Ouvrir le dossier du fichier"><Folder class="ico" aria-hidden="true" /></Button>
      <Button variant="ghost" size="sm" class="ih-btn" disabled title="Aucun fichier sélectionné" aria-label="Ouvrir la fiche détaillée"><Maximize2 class="ico" aria-hidden="true" /></Button>
      <Button variant="ghost" size="sm" class="ih-btn" disabled title="Aucun fichier sélectionné" aria-label="Plus d'actions"><Ellipsis class="ico" aria-hidden="true" /></Button>
    </div>
  {:else if model.kind === "single" && path}
    <div class="ih-side">
      <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir le dossier" aria-label="Ouvrir le dossier du fichier" onclick={openFolder}>
        <Folder class="ico" aria-hidden="true" />
      </Button>
      {#if onfiche}
        <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir la fiche détaillée (double-clic sur le fichier)" aria-label="Ouvrir la fiche détaillée" onclick={onfiche}>
          <Maximize2 class="ico" aria-hidden="true" />
        </Button>
      {/if}
      <Button variant="ghost" size="sm" class="ih-btn" title="Plus d'actions" aria-label="Plus d'actions" aria-haspopup="menu"
        aria-expanded={!!more} onclick={openMore}>
        <Ellipsis class="ico" aria-hidden="true" />
      </Button>
    </div>
  {/if}
  <!-- Replier l'inspecteur (comme la colonne de vues) : la file prend toute la largeur ; rouvert depuis la barre de la file. -->
  <Button variant="ghost" size="sm" class="ih-btn" title={withShortcut("Replier l'inspecteur", "toggle-inspector")}
    aria-label="Replier l'inspecteur" onclick={() => inspectorPanel.set(true)}>
    <PanelRightClose class="ico" aria-hidden="true" />
  </Button>
</header>

{#if more}
  <Menu x={more.x} y={more.y} alignEnd label="Plus d'actions" onclose={() => (more = null)}>
    <!-- Le Studio, retiré de la barre par la maquette L2-01, reste accessible ici (et par son raccourci). -->
    <MenuItem reserve="check" disabled={!!studioReason} note={studioReason ?? undefined}
      hint={shortcutLabel("open-studio") ?? undefined} onclick={() => act(() => { if (file) openStudio(file); })}>
      <Clapperboard class="ico-sm" aria-hidden="true" />Ouvrir le Studio
    </MenuItem>
    <MenuSeparator />
    <MenuItem checked={inspectorPreview.shown} checkbox onclick={() => act(() => inspectorPreview.toggle())}>
      <Image class="ico-sm" aria-hidden="true" />Afficher l'aperçu
    </MenuItem>
    <!-- Vaut aussi pour les vignettes de la file : reste actif quand l'aperçu de l'inspecteur est masqué.
         « Lot en cours » a son propre réglage (spoilerGuard.renderBlur). -->
    <MenuItem checked={spoilerGuard.blur} checkbox
      note="File et inspecteur · levé pendant la lecture" onclick={() => act(() => spoilerGuard.toggleBlur())}>
      <EyeOff class="ico-sm" aria-hidden="true" />Flouter les aperçus (anti-spoil)
    </MenuItem>
    <MenuSeparator />
    <MenuItem reserve="check" disabled={file?.status !== "ready" || encoder.encoding || sampleEncode.running}
      note={file?.status !== "ready" ? "Fichier pas prêt" : encoder.encoding ? "Encodage en cours" : sampleEncode.running ? "Essai en cours" : undefined}
      onclick={() => act(() => { if (file) void sampleEncode.start(file.path); })}>
      <FlaskConical class="ico-sm" aria-hidden="true" />Lancer un essai d'encodage (30 s)
    </MenuItem>
    <MenuItem reserve="check" onclick={() => act(() => void copyPath())}>
      <Copy class="ico-sm" aria-hidden="true" />Copier le chemin
    </MenuItem>
  </Menu>
{/if}

<style>
  /* Barre de tête : hauteur et fond de la barre de la file (--bar-h, --bar-bg), filet compris. */
  .ih {
    box-sizing: border-box;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--sp-4);
    min-width: 0;
    height: var(--bar-h);
    padding: 0 var(--sp-2) 0 var(--sp-6);
    background: var(--bar-bg);
    border-bottom: 1px solid var(--color-border);
  }
  /* Identité : étiquette « Source » + nom, avec leur propre écart (plus serré que celui des actions). */
  .ih-id { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-5); }
  .ih-name {
    flex: 1 1 0; min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); user-select: text;
  }
  /* Coupe au milieu : le début se termine par « … », l'épisode reste entier. */
  .ih-name--split { display: flex; }
  .ih-head { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ih-tail { flex: none; padding-left: 0.3em; }
  /* Étiquette « Source » (maquette L2-01) : texte courant atténué. */
  .ih-tag { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ih-meta { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  /* Libellé de remplacement (aucune cible) : atténué et non gras, mais lisible (pas d'opacité). */
  .ih-ph { font-weight: 400; color: var(--color-subtext); user-select: none; }
  .ih-side { flex: 0 0 auto; display: flex; align-items: center; gap: var(--sp-2); }
  /* Boutons d'icône de 28 px (maquette). */
  .ih-side :global(.ih-btn), .ih > :global(.ih-btn) { width: 28px; height: 28px; min-height: 0; padding: 0; min-width: 0; color: var(--color-subtext); }
  .ih-side :global(.ih-btn:hover:not(:disabled)), .ih > :global(.ih-btn:hover) { color: var(--color-text); }
</style>
