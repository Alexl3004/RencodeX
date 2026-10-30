<!--
  InspectorHeader — en-tête FIXE de l'inspecteur (hors zone de défilement) : titre + sous-ligne.
  Mono : nom du fichier · « type · taille · durée ». Multi : « N fichiers sélectionnés » · « taille · durée ».
  `ghost` (aucune cible) : invite discrète, sans sous-ligne. Hauteur = `--bar-h` dans tous les états (pas de saut de
  mise en page) : le filet du bas reste aligné avec celui de la barre de filtres du tableau.
  Les deux lignes sont tronquées avec « … » ; le texte complet est dans l'infobulle. Contenu décidé par #lib/inspector/headerModel.
-->
<script lang="ts">
  import type { InspectorHeaderModel } from "#lib/inspector/headerModel";

  let { model, ghost = false }: { model: InspectorHeaderModel; ghost?: boolean } = $props();
</script>

<header class="ih" class:ih-ghost={ghost} data-kind={model.kind}>
  <div class="ih-title" title={ghost ? undefined : model.title}>{model.title}</div>
  <!-- Sous-ligne toujours rendue (espace insécable à défaut) : la hauteur de l'en-tête ne varie pas. -->
  <div class="ih-sub" title={model.subtitle || undefined}>{model.subtitle || "\u00A0"}</div>
</header>

<style>
  .ih {
    box-sizing: border-box;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1px;
    height: var(--bar-h);
    padding: 0 var(--sp-5);
    min-width: 0;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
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
</style>
