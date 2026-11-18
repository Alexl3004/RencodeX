<!--
  EmptyState (table) — « empty » (direction Studio, écran « vide ») : premier écran au lancement, centré dans la zone de
  la liste (qui est aussi la zone de dépôt, FileTable).
    · Zone de dépôt encadrée (filet pointillé) : icône, titre, formats, « Ajouter des fichiers » (accent) et « Ajouter un
      dossier » ;
    · Dossiers récents (#lib/stores/app/recentFolders) : un clic rescanne le dossier (évènement `app:scan-folder`, même
      chemin que « Ajouter un dossier », voir ShortcutManager) ;
    · Raccourcis ACTUELS (personnalisables) : Ajouter, Commandes, et le lien « Visite guidée ».
  « no-results » : des fichiers existent mais la recherche / les filtres les masquent — dit lesquels. Même centrage.
-->
<script lang="ts">
  import { Copy, Download, Folder, FolderPlus, FolderSearch, Plus, X } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { shortcutKeys } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { VIDEO_EXTENSIONS } from "#lib/fileTable/fileDrop";
  import { recentFolders, type RecentFolder } from "#lib/stores/app/recentFolders.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { revealPath } from "#lib/revealPath";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";

  type Props = {
    /** "empty" : aucun fichier — "no-results" : aucun résultat après filtrage. */
    variant: "empty" | "no-results";
    /** Variante « no-results » : libellés des filtres actifs (« naruto », Terminé, HEVC…). */
    activeFilters?: string[];
    /** Variante « no-results » : vide la recherche et les filtres (sinon pas de bouton). */
    onClearFilters?: () => void;
  };
  let { variant, activeFilters = [], onClearFilters }: Props = $props();

  // Même chemin que le clavier / la palette : mêmes gardes (ex. encodage en cours).
  function run(id: "add-files" | "scan-folder") {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }
  function rescan(path: string) {
    window.dispatchEvent(new CustomEvent("app:scan-folder", { detail: path }));
  }

  // Clic droit (ou Maj+F10 / touche Menu) sur un dossier récent : ajouter, ouvrir, copier, retirer de la liste.
  let ctx = $state<{ x: number; y: number; folder: RecentFolder } | null>(null);
  function openCtx(e: MouseEvent, folder: RecentFolder) {
    e.preventDefault();
    ctx = { ...menuPoint(e), folder };
  }
  /** Lit le dossier visé AVANT de fermer le menu. */
  function ctxAct(fn: (f: RecentFolder) => void) {
    if (!ctx) return;
    const f = ctx.folder;
    ctx = null;
    fn(f);
  }
  async function copyPath(f: RecentFolder) {
    try {
      await navigator.clipboard.writeText(f.path);
      notice.show("Chemin copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }

  // Raccourcis lus dans le store : suivent les personnalisations, absents s'ils sont retirés.
  let addKeys = $derived(shortcutKeys("add-files"));
  let paletteKeys = $derived(shortcutKeys("command-palette"));
  const formats = VIDEO_EXTENSIONS.map((e) => e.toUpperCase()).join(" · ");
</script>

{#snippet keys(parts: string[] | null | undefined)}
  {#if parts && parts.length > 0}
    <span class="kbd-group" aria-label="Raccourci : {parts.join(' plus ')}">
      {#each parts as k, i}{#if i > 0}<span class="kbd-plus" aria-hidden="true">+</span>{/if}<kbd class="kbd" aria-hidden="true">{k}</kbd>{/each}
    </span>
  {/if}
{/snippet}

<!-- Remplit toute la hauteur du conteneur parent -->
<div class="empty-state-full">
  <div class="empty-state" role="status">
    {#if variant === "empty"}
      <!-- Zone de dépôt : le dépôt fonctionne partout dans la liste, ce cadre ne fait que le montrer. -->
      <div class="drop-zone">
        <Download class="drop-ico" aria-hidden="true" />
        <p class="empty-title">Déposez des vidéos ou un dossier</p>
        <p class="empty-hint">{formats} · les séries sont regroupées automatiquement</p>
        <div class="empty-actions">
          <Button variant="primary" size="lg" onclick={() => run("add-files")}><Plus class="ico" aria-hidden="true" />Ajouter des fichiers</Button>
          <Button variant="secondary" size="lg" onclick={() => run("scan-folder")}><FolderPlus class="ico" aria-hidden="true" />Ajouter un dossier</Button>
        </div>
      </div>

      {#if recentFolders.list.length > 0}
        <div class="recent">
          <p class="recent-title">Dossiers récents</p>
          {#each recentFolders.list as f (f.path)}
            <Button variant="ghost" class="recent-row" title="Ajouter les vidéos de {f.path}" onclick={() => rescan(f.path)} oncontextmenu={(e) => openCtx(e, f)}>
              <Folder class="ico" aria-hidden="true" />
              <span class="recent-path">{f.path}</span>
              <span class="recent-count">{f.count} fichier{f.count > 1 ? "s" : ""}</span>
            </Button>
          {/each}
        </div>
      {/if}

      <div class="empty-keys">
        {#if addKeys && addKeys.length > 0}<span class="key-item">{@render keys(addKeys)} Ajouter</span>{/if}
        {#if paletteKeys && paletteKeys.length > 0}<span class="key-item">{@render keys(paletteKeys)} Commandes</span>{/if}
        <Button variant="ghost" size="sm" class="tour-link" onclick={() => void windows.open({ id: "help-tour" })}>Visite guidée</Button>
      </div>
    {:else}
      <p class="empty-title empty-title--sm">Aucun fichier ne correspond</p>
      {#if activeFilters.length > 0}
        <p class="empty-hint">Filtres actifs : {activeFilters.join(", ")}</p>
      {:else}
        <p class="empty-hint">La recherche ou les filtres masquent tous les fichiers</p>
      {/if}
      {#if onClearFilters}
        <div class="empty-actions empty-actions--sm">
          <Button variant="secondary" size="sm" onclick={onClearFilters}>Effacer les filtres</Button>
        </div>
      {/if}
    {/if}
  </div>
</div>

{#if ctx}
  {@const f = ctx.folder}
  <Menu x={ctx.x} y={ctx.y} label="Dossier récent {f.path}" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={f.path}>{f.path.split(/[\\/]/).filter(Boolean).pop() ?? f.path}</span></div>
    <div class="ctx-detect-info">{f.count} fichier{f.count > 1 ? "s" : ""} au dernier ajout</div>
    <MenuSeparator />
    <MenuItem onclick={() => ctxAct((x) => rescan(x.path))}><FolderPlus class="ico-sm shrink-0" /> Ajouter les vidéos</MenuItem>
    <MenuItem onclick={() => ctxAct((x) => void revealPath(x.path))}><FolderSearch class="ico-sm shrink-0" /> Ouvrir dans l'Explorateur</MenuItem>
    <MenuItem onclick={() => ctxAct((x) => void copyPath(x))}><Copy class="ico-sm shrink-0" /> Copier le chemin</MenuItem>
    <MenuSeparator />
    <MenuItem title="Le dossier lui-même n'est pas touché" onclick={() => ctxAct((x) => recentFolders.forget(x.path))}><X class="ico-sm shrink-0" /> Retirer de la liste</MenuItem>
  </Menu>
{/if}

<style>
  /* Le parent (.flex-1.overflow-auto.flex.flex-col) étire cet enfant via flex: 1 ;
     min-height: 100% garantit qu'il occupe toute la zone visible même si le calcul
     flex est capricieux dans une webview. */
  .empty-state-full {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100%;
    width: 100%;
    /* Légèrement au-dessus du centre géométrique : centre optique (le bas de la zone est occupé par la barre d'état). */
    padding: var(--sp-7) var(--sp-6) calc(var(--sp-7) * 2);
    box-sizing: border-box;
  }
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
    width: min(560px, 100%);
    text-align: center;
  }
  .empty-title {
    margin: 0;
    font-size: var(--fs-subtitle);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-title--sm { font-size: var(--fs-body-lg); }
  .empty-hint {
    margin: 0;
    font-size: var(--fs-body);
    color: var(--color-subtext);
  }
  /* Deux actions côte à côte ; repassent l'une sous l'autre si la liste est étroite. */
  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: var(--sp-4);
    margin-top: var(--sp-6);
  }
  .empty-actions--sm { margin-top: var(--sp-4); }

  /* Zone de dépôt : filet pointillé de 1 px, rayon des groupes ; ni fond ni ombre (contenu posé). */
  .drop-zone {
    box-sizing: border-box;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-7) var(--sp-6);
    border: 1px dashed var(--color-border2);
    border-radius: var(--r-card);
  }
  .drop-zone :global(.drop-ico) { width: 32px; height: 32px; margin-bottom: var(--sp-2); color: var(--color-subtext); }
  .drop-zone .empty-actions { margin-top: var(--sp-4); }
  .drop-zone :global(.btn) { gap: var(--sp-3); }

  /* Dossiers récents : lignes de liste, pas de cartes. */
  .recent { width: 100%; display: flex; flex-direction: column; margin-top: var(--sp-6); text-align: left; }
  .recent-title { margin: 0 0 var(--sp-2); padding: 0 var(--sp-4); font-size: var(--fs-caption); color: var(--color-subtext); }
  .recent :global(.btn.recent-row) {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; height: var(--ctl-h-md); min-height: 0; padding: 0 var(--sp-4);
    border: 0; border-bottom: 1px solid var(--row-line); border-radius: 0;
    font-size: var(--fs-sm); font-weight: 400; color: var(--color-text); text-align: left;
  }
  .recent :global(.btn.recent-row .ico) { flex: none; color: var(--color-subtext); }
  /* Chemin tronqué par le DÉBUT : la fin (le nom du dossier) reste lisible. */
  .recent-path { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
  .recent-count { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }

  /* Raccourcis sur une ligne, sous le reste. */
  .empty-keys {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--sp-3) var(--sp-6);
    margin-top: var(--sp-6); font-size: var(--fs-caption); color: var(--color-subtext);
  }
  .key-item { display: inline-flex; align-items: center; gap: var(--sp-3); }
  .empty-keys :global(.btn.tour-link) { font-size: var(--fs-caption); font-weight: 400; color: var(--color-subtext); }
  .empty-keys :global(.btn.tour-link:hover) { color: var(--color-text); }
</style>
