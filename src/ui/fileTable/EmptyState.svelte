<!--
  EmptyState (table) — « empty » : premier écran au lancement, sur toute la zone de la liste (qui est aussi la zone de
  dépôt, FileTable). Zone de dépôt à gauche, réglages et dossiers récents en panneaux à droite ; une seule colonne si la
  place manque.
    · Zone de dépôt encadrée (filet pointillé) : icône, titre, formats, « Ajouter des fichiers » (accent) et « Ajouter un
      dossier » ;
    · Dossiers récents (#lib/stores/app/recentFolders) : un clic rescanne le dossier (évènement `app:scan-folder`, même
      chemin que « Ajouter un dossier », voir ShortcutManager) ;
    · Raccourcis ACTUELS (personnalisables) d'ajout, écrits dans la zone (maquette L1-01).
  « no-results » : des fichiers existent mais la recherche / les filtres les masquent — dit lesquels. Même centrage.
-->
<script lang="ts">
  import { Copy, Folder, FolderPlus, FolderSearch, Plus, Upload, X } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { shortcutKeys } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { VIDEO_EXTENSIONS } from "#lib/fileTable/videoFormats";
  import { recentFolders, type RecentFolder } from "#lib/stores/app/recentFolders.svelte";
  import { revealPath } from "#lib/revealPath";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";
  import NextFilesSettings from "#components/inspector/NextFilesSettings.svelte";

  type Props = {
    /** "empty" : aucun fichier — "no-results" : aucun résultat après filtrage. */
    variant: "empty" | "no-results";
    /** Variante « no-results » : libellés des filtres actifs (« naruto », Terminé, HEVC…). */
    activeFilters?: string[];
    /** Variante « no-results » : vide la recherche et les filtres (sinon pas de bouton). */
    onClearFilters?: () => void;
    /** Variante « empty » : des fichiers survolent la fenêtre — la zone de dépôt s'allume (« Relâchez pour ajouter »). */
    dragOver?: boolean;
    /** Chemins survolant la fenêtre, quand le glisser natif les donne : le titre dit combien (maquette L1-02). */
    dragPaths?: string[];
  };
  let { variant, activeFilters = [], onClearFilters, dragOver = false, dragPaths = [] }: Props = $props();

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
  // « Ctrl+O pour ouvrir des fichiers · Ctrl+Maj+O pour un dossier » (absent si le raccourci est retiré).
  const keyText = (parts: string[] | null | undefined) => (parts && parts.length > 0 ? parts.join("+").replace(/Shift|⇧/g, "Maj") : null);
  let keyLine = $derived.by(() => {
    const add = keyText(shortcutKeys("add-files"));
    const scan = keyText(shortcutKeys("scan-folder"));
    return [add && `${add} pour ouvrir des fichiers`, scan && `${scan} pour un dossier`].filter(Boolean).join(" · ");
  });
  // « Relâchez pour ajouter 5 fichiers » : « fichiers » seulement si tous sont des vidéos (un dossier n'est pas un
  // fichier) ; le nombre d'œuvres et la taille de la maquette ne sont connus qu'après l'analyse, donc absents.
  let dragTitle = $derived.by(() => {
    const n = dragPaths.length;
    if (n === 0) return "Relâchez pour ajouter les vidéos";
    const allVideos = dragPaths.every((p) => VIDEO_EXTENSIONS.includes(p.split(".").pop()?.toLowerCase() ?? ""));
    const noun = allVideos ? "fichier" : "élément";
    return `Relâchez pour ajouter ${n} ${noun}${n > 1 ? "s" : ""}`;
  });
  // Hauteur de la zone au repos : gardée pendant le survol, où boutons et raccourcis disparaissent et le titre se centre.
  let restH = $state(0);
  const formats = VIDEO_EXTENSIONS.map((e) => e.toUpperCase()).join(", ");
</script>

<!-- Remplit toute la hauteur du conteneur parent -->
<div class="empty-state-full" class:empty-state-full--board={variant === "empty"}>
  <!-- Région live seulement pour « aucun résultat » (court) : l'état vide complet serait relu en entier. -->
  <div class="empty-state" class:board={variant === "empty"} role={variant === "no-results" ? "status" : undefined}>
    {#if variant === "empty"}
      <!-- Zone de dépôt : le dépôt fonctionne partout dans la liste, ce cadre ne fait que le montrer. -->
      <div class="drop-zone" data-tour="drop" class:drop-zone--over={dragOver} style:min-height={dragOver && restH ? `${restH}px` : undefined} bind:offsetHeight={() => restH, (h) => { if (!dragOver) restH = h; }}>
        <Upload class="drop-ico" aria-hidden="true" />
        {#if dragOver}
          <p class="empty-title">{dragTitle}</p>
          <p class="empty-hint">Les séries sont regroupées automatiquement</p>
        {:else}
          <p class="empty-title">Déposez vos vidéos ici</p>
          <p class="empty-hint">{formats} · fichiers ou dossiers entiers</p>
        {/if}
        <div class="empty-actions" class:drop-gone={dragOver}>
          <Button variant="primary" onclick={() => run("add-files")}><Plus class="ico" aria-hidden="true" />Ajouter des fichiers</Button>
          <Button variant="secondary" onclick={() => run("scan-folder")}><Folder class="ico" aria-hidden="true" />Ajouter un dossier</Button>
        </div>
        <!-- Raccourcis ACTUELS (personnalisables), dans la zone (maquette L1-01). -->
        {#if keyLine}<p class="drop-keys" class:drop-gone={dragOver}>{keyLine}</p>{/if}
      </div>

      <div class="side">
      <!-- File vide : l'inspecteur est masqué, ses réglages des prochains fichiers sont ici, dans l'ordre de lecture. -->
      <section class="next panel" data-tour="next-files" class:empty-actions--hidden={dragOver} aria-labelledby="next-title">
        <h2 class="recent-title" id="next-title">Réglages des prochains fichiers</h2>
        <NextFilesSettings />
      </section>
      {#if recentFolders.list.length > 0}
        <section class="recent panel" aria-labelledby="recent-title" class:empty-actions--hidden={dragOver}>
          <h2 class="recent-title" id="recent-title">Dossiers récents</h2>
          {#each recentFolders.list as f (f.path)}
            <Button variant="ghost" class="recent-row" title="Ajouter les vidéos de {f.path}" onclick={() => rescan(f.path)} oncontextmenu={(e) => openCtx(e, f)}>
              <Folder class="ico" aria-hidden="true" />
              <span class="recent-path">{f.path}</span>
              <span class="recent-count">{f.count} fichier{f.count > 1 ? "s" : ""}</span>
            </Button>
          {/each}
        </section>
      {/if}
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
  /* File vide : deux colonnes de panneaux, pleine hauteur. */
  .empty-state-full--board { align-items: stretch; justify-content: flex-start; min-height: 0; padding: var(--sp-6) 0 0; container: board / inline-size; }
  .empty-state.board { flex: 1 1 auto; display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); align-items: stretch; gap: var(--sp-6); width: 100%; }
  .side { display: flex; flex-direction: column; gap: var(--sp-6); min-width: 0; }
  .panel { box-sizing: border-box; padding: var(--sp-6); border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2); text-align: left; }
  .side > :last-child { flex: 1 1 auto; }
  @container board (width < 860px) { .empty-state.board { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(auto, 1fr) auto; } }
  .empty-title {
    margin: 0;
    font-size: var(--fs-body-lg);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty-title--sm { font-size: var(--fs-body-lg); }
  .empty-hint {
    margin: 0;
    font-size: var(--fs-xs);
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
    padding: calc(var(--sp-7) + var(--sp-5)) var(--sp-6);
    justify-content: center;
    background: var(--color-layer-2);
    border: 1px dashed var(--color-border2);
    border-radius: var(--r-card);
    /* Retour au survol de fichiers : couleurs seulement (l'épaisseur du filet change d'un coup, sinon il passerait
       par 1,5 px et le contenu, compensé au pixel près, tremblerait). */
    transition: border-color var(--dur-fast) var(--ease), background-color var(--dur-fast) var(--ease);
  }
  .drop-zone :global(.drop-ico) { width: 28px; height: 28px; margin-bottom: var(--sp-3); color: var(--color-subtext); transition: color var(--dur-fast) var(--ease); }
  .drop-zone .empty-actions { margin-top: var(--sp-5); }
  .drop-keys { margin: var(--sp-6) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Survol de fichiers (maquette L1-02) : fond plus clair (couche des groupes), filet pointillé épais couleur du texte ;
     boutons, raccourcis et dossiers récents s'effacent en gardant leur place (rien ne saute). */
  .drop-zone--over {
    border: 2px dashed var(--color-text); background: var(--color-layer-3);
    padding: calc(var(--sp-7) + var(--sp-5) - 1px) calc(var(--sp-6) - 1px);  /* compense le filet de 2 px : le contenu ne bouge pas */
  }
  .drop-zone--over :global(.drop-ico) { color: var(--color-text); }
  .empty-actions--hidden { visibility: hidden; }
  .drop-gone { display: none; }
  .drop-zone--over { justify-content: center; }
  .drop-zone :global(.btn) { gap: var(--sp-3); }

  /* Dossiers récents (maquette L1-01) : lignes sans filet, voile au survol, coins arrondis. */
  .recent { flex: 1 1 auto; display: flex; flex-direction: column; gap: 1px; }
  .recent-title { margin: 0 0 var(--sp-5); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .recent :global(.btn.recent-row) {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; height: var(--ctl-h-md); min-height: 0; padding: 0 var(--sp-4);
    border: 0; border-radius: var(--r-ctl); background-color: transparent;
    font-size: var(--fs-sm); font-weight: 400; color: var(--color-text); text-align: left;
  }
  .recent :global(.btn.recent-row .ico) { flex: none; color: var(--color-subtext); }
  /* Chemin tronqué par le DÉBUT : la fin (le nom du dossier) reste lisible. */
  .recent-path { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
  .recent-count { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }

</style>
