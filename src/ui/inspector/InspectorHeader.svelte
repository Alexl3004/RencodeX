<!--
  InspectorHeader — en-tête FIXE de l'inspecteur (direction « Studio ») : UNE barre de 40 px (--bar-h), même hauteur et
  même fond que la barre de la file d'attente en face, pour que les filets se prolongent de part et d'autre du séparateur.
    Mono : « Source » + nom du fichier source (infobulle = chemin complet) + actions « Studio » / « Fiche » (fiche détaillée) /
    « Ouvrir le dossier », et un menu « … » pour les réglages d'affichage et le reste (flouter / masquer l'aperçu,
    copier le chemin). Le Studio n'est qu'ici (plus dans le rail des sections).
    Multi : « N fichiers sélectionnés » + sous-ligne du modèle (« taille · durée ») à droite.
    Fantôme : « Aucun fichier sélectionné » en atténué.
  Les faits (type, taille, durée, conteneur) et le nom de sortie ne sont plus ici : ils sont dans les résumés et le
  contenu des sections Infos et Sortie. Contenu décidé par #lib/inspector/headerModel.
-->
<script lang="ts">
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { Clapperboard, Copy, Ellipsis, EyeOff, FlaskConical, FolderOpen, Image, Maximize2, PanelRightClose } from "@lucide/svelte";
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

  const nameText = $derived(ghost ? "Aucun fichier sélectionné" : model.title);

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
    <div class="ih-name" class:ih-ph={ghost} title={ghost ? undefined : model.kind === "single" ? `Fichier source : ${path ?? model.title}` : model.title}>{nameText}</div>
  </div>
  {#if meta}<span class="ih-meta" title={meta}>{meta}</span>{/if}
  {#if model.kind === "single" && path}
    <div class="ih-side">
      <Button variant="ghost" size="sm" class="ih-btn" disabled={!!studioReason}
        title={studioReason ?? withShortcut("Ouvrir le Studio : calage, chapitres, coupes, pistes", "open-studio")} aria-label="Ouvrir le Studio"
        onclick={() => { if (file) openStudio(file); }}>
        <Clapperboard class="ico" aria-hidden="true" />
      </Button>
      {#if onfiche}
        <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir la fiche détaillée (double-clic sur le fichier)" aria-label="Ouvrir la fiche détaillée" onclick={onfiche}>
          <Maximize2 class="ico" aria-hidden="true" />
        </Button>
      {/if}
      <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir le dossier" aria-label="Ouvrir le dossier du fichier" onclick={openFolder}>
        <FolderOpen class="ico" aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="sm" class="ih-btn" title="Plus d'actions" aria-label="Plus d'actions" aria-haspopup="menu"
        aria-expanded={!!more} onclick={openMore}>
        <Ellipsis class="ico" aria-hidden="true" />
      </Button>
    </div>
  {/if}
  <!-- Replier l'inspecteur (comme la colonne de vues) : la file prend toute la largeur ; rouvert depuis la barre de la file. -->
  <span class="ih-sep" aria-hidden="true"></span>
  <Button variant="ghost" size="sm" class="ih-btn" title={withShortcut("Replier l'inspecteur", "toggle-inspector")}
    aria-label="Replier l'inspecteur" onclick={() => inspectorPanel.set(true)}>
    <PanelRightClose class="ico" aria-hidden="true" />
  </Button>
</header>

{#if more}
  <Menu x={more.x} y={more.y} alignEnd label="Plus d'actions" onclose={() => (more = null)}>
    <MenuItem checked={inspectorPreview.shown} checkbox onclick={() => act(() => inspectorPreview.toggle())}>
      <Image class="ico-sm" aria-hidden="true" />Afficher l'aperçu
    </MenuItem>
    <MenuItem checked={spoilerGuard.blur} checkbox disabled={!inspectorPreview.shown}
      note={inspectorPreview.shown ? "Levé pendant la lecture" : "Aperçu masqué"} onclick={() => act(() => spoilerGuard.toggleBlur())}>
      <EyeOff class="ico-sm" aria-hidden="true" />Flouter l'aperçu (anti-spoil)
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
    padding: 0 var(--sp-3) 0 var(--sp-5);
    background: var(--bar-bg);
    border-bottom: 1px solid var(--color-border);
  }
  /* Identité : étiquette « Source » + nom, avec leur propre écart (plus serré que celui des actions). */
  .ih-id { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-3); }
  .ih-name {
    flex: 1 1 0; min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); user-select: text;
  }
  /* Étiquette « Source » : même style que l'étiquette « TMDB » du résumé. */
  .ih-tag { flex: none; font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.04em; color: var(--color-subtext2); }
  .ih-meta { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  /* Libellé de remplacement (aucune cible) : atténué et non gras, mais lisible (pas d'opacité). */
  .ih-ph { font-weight: 400; color: var(--color-subtext); user-select: none; }
  .ih-side { flex: 0 0 auto; display: flex; align-items: center; gap: var(--sp-1); }
  .ih-side :global(.ih-btn), .ih > :global(.ih-btn) { padding: var(--sp-2); min-width: 0; }
  .ih-sep { flex: none; width: 1px; height: var(--sp-6); background: var(--color-border); }
</style>
