<!--
  InspectorHeader — en-tête FIXE de l'inspecteur (hors zone de défilement) : titre + sous-ligne, et à droite, pour un
  fichier unique, sa pastille de statut et deux actions rapides.
  Mono : nom du fichier · « type · taille · durée · préréglage ». Multi : « N fichiers sélectionnés » · « taille · durée ».
  `ghost` (aucune cible) : invite discrète, sans sous-ligne ni actions. Hauteur = `--bar-h` dans tous les états (pas de saut de
  mise en page) : le filet du bas reste aligné avec celui de la barre de filtres du tableau.
  Les deux lignes sont tronquées avec « … » ; le texte complet est dans l'infobulle. Contenu décidé par #lib/inspector/headerModel.
  Actions (mono seulement, `path` fourni) : « Copier le chemin » (presse-papiers) et « Ouvrir le dossier » (explorateur,
  repli sur le plus proche dossier existant côté Rust). Statut : même pastille (StatusPill) que la ligne du tableau.
-->
<script lang="ts">
  import { Copy, FolderOpen } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button } from "#components/base";
  import StatusPill from "#components/fileTable/StatusPill.svelte";
  import { appLog } from "#lib/stores/app/appLog";
  import type { Tone } from "#lib/fileTable/statusView";
  import type { InspectorHeaderModel } from "#lib/inspector/headerModel";

  type Props = {
    model: InspectorHeaderModel;
    ghost?: boolean;
    /** Statut du fichier unique ciblé (libellé + teinte) ; absent en multi / fantôme. */
    status?: { label: string; tone: Tone; soft?: boolean } | null;
    /** Chemin du fichier unique ciblé ; absent en multi / fantôme (pas d'actions). */
    path?: string | null;
  };
  let { model, ghost = false, status = null, path = null }: Props = $props();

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

<header class="ih" class:ih-ghost={ghost} data-kind={model.kind}>
  <div class="ih-text">
    <div class="ih-title" title={ghost ? undefined : model.title}>{model.title}</div>
    <!-- Sous-ligne toujours rendue (espace insécable à défaut) : la hauteur de l'en-tête ne varie pas. -->
    <div class="ih-sub" title={model.subtitle || undefined}>{model.subtitle || "\u00A0"}</div>
  </div>
  {#if !ghost && model.kind === "single"}
    <div class="ih-side">
      {#if status}
        <StatusPill tone={status.tone} soft={status.soft ?? false}>{status.label}</StatusPill>
      {/if}
      {#if path}
        <Button variant="ghost" size="sm" class="ih-btn" title="Copier le chemin" aria-label="Copier le chemin du fichier" onclick={copyPath}>
          <Copy class="w-3.5 h-3.5" aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir le dossier" aria-label="Ouvrir le dossier du fichier" onclick={openFolder}>
          <FolderOpen class="w-3.5 h-3.5" aria-hidden="true" />
        </Button>
      {/if}
    </div>
  {/if}
</header>

<style>
  .ih {
    box-sizing: border-box;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    height: var(--bar-h);
    padding: 0 var(--sp-4) 0 var(--sp-5);
    min-width: 0;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
  }
  .ih-text {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1px;
  }
  .ih-title,
  .ih-sub {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.3;
  }
  .ih-title { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .ih-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Fantôme : invite discrète, mais lisible (--color-subtext, pas d'opacité qui ferait tomber le contraste). */
  .ih-ghost .ih-title { font-weight: 400; color: var(--color-subtext); }
  .ih-side { flex: 0 0 auto; display: flex; align-items: center; gap: var(--sp-2); }
  /* Boutons-icônes : carrés, sans remplissage latéral, pour tenir dans la hauteur de la barre. */
  .ih-side :global(.ih-btn) { padding: var(--sp-2); min-width: 0; }
</style>
