<!--
  PresetInfoSegment — « H.265 · CRF 22 » à droite du sélecteur de préréglage (lot D1). LECTURE SEULE.
  Rendu À L'INTÉRIEUR du déclencheur du popover existant : un clic ouvre donc le même popover que le sélecteur
  (aucun second chemin d'édition, aucun handler propre). Masqué quand la case du préréglage devient étroite.
-->
<script lang="ts">
  interface Props {
    /** Texte déjà formaté (`formatCrfSegment`). */
    text: string;
    /** Infobulle : valeurs distinctes réelles. */
    title?: string;
  }

  let { text, title }: Props = $props();
</script>

<span class="preset-info" {title}>{text}</span>

<style>
  .preset-info {
    flex: 0 1 auto;
    min-width: 0;
    padding-left: 6px;
    border-left: 1px solid var(--color-border2);
    color: var(--color-subtext);
    font-size: var(--fs-xs);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Case étroite : le nom prime sur le détail. */
  @container (max-width: 230px) {
    .preset-info { display: none; }
  }
</style>
