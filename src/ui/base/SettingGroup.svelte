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
    /** Occupe la hauteur restante de sa colonne (page `fit`) ; son contenu (liste) défile dans son cadre. */
    fill?: boolean;
    class?: string;
    /** Barre d'outils entre l'en-tête et le contenu (filtres, menus). */
    toolbar?: Snippet;
    children?: Snippet;
  }

  let { title, description, tone = "default", padded = false, fill = false, class: cls = "", toolbar, children }: Props = $props();

  // Page à navigation (SettingPage `nav`) : le groupe est une section de la liste ; caché tant qu'il n'est pas choisi.
  const section = useNavSection(() => title);
</script>

<!-- Groupe de réglages (direction Studio) : titre et description, un filet, puis les lignes séparées par des filets fins.
     Pas de carte : la séparation vient des filets et de la typographie (règle du skill rencodex-design). Les lignes n'ont
     pas de marge horizontale (`--sr-pad-x: 0`) : elles s'alignent sur le titre. -->
<section
  class={["sg", tone === "danger" && "sg--danger", fill && "sg--fill", cls]}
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
  <div class={["sg-body", padded && "sg-body--padded"]}>{@render children?.()}</div>
</section>

<style>
  .sg { --sr-pad-x: 0px; display: flex; flex-direction: column; gap: var(--sp-3); }
  .sg[hidden] { display: none; }
  .sg-head { padding-bottom: var(--sp-3); border-bottom: 1px solid var(--color-border); }
  .sg-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .sg-desc { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .sg-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .sg-head + .sg-body { margin-top: calc(var(--sp-3) * -1); }  /* les lignes commencent juste sous le filet */
  .sg-body--padded { padding-top: var(--sp-4); }
  /* Lignes de réglages empilées : filet fin entre deux lignes. */
  .sg-body > :global(.setting-row + .setting-row) { border-top: 1px solid var(--row-line); }
  .sg--danger .sg-title { color: var(--color-danger); }
  .sg--fill { flex: 1 1 0; min-height: 0; }
  .sg--fill > .sg-body { flex: 1 1 0; min-height: 0; overflow-y: auto; }
</style>
