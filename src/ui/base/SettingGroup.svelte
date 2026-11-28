<script lang="ts">
  import type { Snippet } from "svelte";
  import { useNavSection } from "#lib/ui/settingNav.svelte";

  interface Props {
    title: string;
    description?: string;
    /** « danger » : titre en couleur d'erreur (remise à zéro…). */
    tone?: "default" | "danger";
    /** Contenu libre (aperçu, vignettes…) : simple espacement ; sinon une suite de <SettingRow> séparées par des filets. */
    padded?: boolean;
    /** Avec `padded` : le contenu libre est posé dans une carte (même fond et bordure que les lignes de réglage). */
    card?: boolean;
    /** Direction B : tout le groupe tient dans UNE carte (titre en en-tête, lignes séparées par des filets). */
    boxed?: boolean;
    /** Dans une <SettingGrid> : la carte prend toute la ligne (listes, journaux). */
    wide?: boolean;
    /** Occupe la hauteur restante de sa colonne (page `fit`) ; son contenu (liste) défile dans son cadre. */
    fill?: boolean;
    class?: string;
    /** Barre d'outils entre l'en-tête et le contenu (filtres, menus). */
    toolbar?: Snippet;
    children?: Snippet;
  }

  let { title, description, tone = "default", padded = false, card = false, boxed = false, wide = false, fill = false, class: cls = "", toolbar, children }: Props = $props();

  // Page à navigation (SettingPage `nav`) : le groupe est une section de la liste ; caché tant qu'il n'est pas choisi.
  const section = useNavSection(() => title);
</script>

<!-- Groupe de réglages (maquettes validées L4 / L5) : titre 14/600 et description, puis une carte par ligne de réglage
     (couche 1, filet, rayon de groupe), les cartes empilées avec un petit écart. Les autres contenus (listes, éditeurs,
     aperçus) restent posés tels quels sous le titre. -->
<section
  class={["sg", tone === "danger" && "sg--danger", fill && "sg--fill", boxed && "sg--boxed", wide && "sg--wide", cls]}
  hidden={section.hidden}
  data-tab-panel={section.inNav ? "" : undefined}
  role={section.inNav ? "tabpanel" : undefined}
  aria-label={section.inNav ? title : undefined}
  use:section.panel
>
  <header class="sg-head">
    <h3 class="sg-title">{title}</h3>
    {#if description}<p class="sg-desc">{description}</p>{/if}
  </header>
  {#if toolbar}<div class="sg-toolbar">{@render toolbar()}</div>{/if}
  <div class={["sg-body", padded && "sg-body--padded", padded && card && "sg-body--card"]}>{@render children?.()}</div>
</section>

<style>
  .sg { --sr-pad-x: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-4); }
  .sg[hidden] { display: none; }
  .sg-head { padding-bottom: 0; }
  .sg-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .sg-desc { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .sg-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .sg-body--padded { padding-top: 0; }
  .sg-body--card { padding: var(--sp-4) var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  /* Cartes de réglages : grille de colonnes d'au moins 520 px (1 colonne en fenêtre étroite, 2 en plein écran) ;
     `auto-fit` : un groupe d'une seule ligne garde toute la largeur. */
  .sg-body:not(.sg-body--padded) {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 520px), 1fr));
    gap: var(--sp-2) var(--sp-6);
    align-content: start;
  }
  .sg-body > :global(.setting-row) {
    --sr-min-h: 56px;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .sg-body:not(.sg-body--padded) > :global(.setting-row > .sr-control) { align-self: center; }
  /* Contenus larges sur toute la largeur : tout ce qui n'est pas une ligne simple (listes, éditeurs, aperçus), les lignes
     empilées et celles qui ont un contenu sous elles. */
  .sg-body:not(.sg-body--padded) > :global(:not(.setting-row)),
  .sg-body:not(.sg-body--padded) > :global(.setting-row--stacked),
  .sg-body:not(.sg-body--padded) > :global(.setting-row:has(> .sr-below)) { grid-column: 1 / -1; }
  .sg--danger .sg-title { color: var(--color-danger); }
  /* Direction B : une carte par groupe. En-tête séparé par un filet ; lignes à plat, séparées par des filets ;
     les notes et contenus libres gardent la marge intérieure de la carte. */
  .sg--boxed {
    gap: 0; min-width: 0; overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .sg--boxed > .sg-head { padding: var(--sp-5) var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .sg--boxed > .sg-toolbar { padding: var(--sp-4) var(--sp-5) 0; }
  .sg--boxed > .sg-body { display: flex; flex-direction: column; gap: 0; padding: 0; }
  .sg--boxed > .sg-body.sg-body--padded { padding: var(--sp-5); gap: var(--sp-4); }
  .sg--boxed > .sg-body > :global(.setting-row) { background: none; border: 0; border-radius: 0; }
  .sg--boxed > .sg-body > :global(.setting-row + .setting-row) { border-top: 1px solid var(--row-line); }
  .sg--boxed > .sg-body:not(.sg-body--padded) > :global(:not(.setting-row)) { margin: 0 var(--sp-5) var(--sp-4); }
  /* Contenu posé bord à bord dans la carte (liste à filets, éditeur en deux volets) : classe `sg-flush`. */
  .sg--boxed > .sg-body:not(.sg-body--padded) > :global(.sg-flush) { margin: 0; }
  .sg--fill { flex: 1 1 0; min-height: 0; }
  .sg--fill > .sg-body { flex: 1 1 0; min-height: 0; overflow-y: auto; }
</style>
