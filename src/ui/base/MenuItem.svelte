<!--
  MenuItem — entrée d'un <Menu> (bouton `role="menuitem"` hors tabulation : la navigation se fait
  aux flèches, gérée par <Menu>).
  Le contenu (icône, libellé, raccourci, chevron de sous-menu…) est libre. `hint` affiche un
  raccourci textuel à droite ; pour un raccourci configurable, mettre <ShortcutKbd> dans le contenu.
  `checked` (défini) : l'entrée devient un radio de menu (`menuitemradio`, `aria-checked`) ; la coche visuelle est
  au contenu. Pour une entrée qui ouvre le sous-menu latéral : `sub="nom"` (ancre du sous-menu) + `expanded`.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLButtonAttributes, "class" | "children" | "role" | "tabindex"> {
    /** Action destructive (rouge). */
    danger?: boolean;
    /** Entrée « de section » (ouvre un sous-menu) : un cran plus appuyée. */
    section?: boolean;
    /** Libellé long : retour à la ligne autorisé. */
    wrap?: boolean;
    /** Nom du sous-menu que cette entrée ouvre (ancre de positionnement et navigation → / ←). */
    sub?: string;
    /** Sous-menu ouvert. */
    expanded?: boolean;
    /** Radio de menu : `true` / `false` = coché / non coché ; absent = entrée ordinaire. */
    checked?: boolean;
    /** Raccourci textuel affiché à droite (ex. « Ctrl+C »). */
    hint?: string;
    class?: string;
    children?: Snippet;
  }

  let {
    danger = false,
    section = false,
    wrap = false,
    sub,
    expanded,
    checked,
    hint,
    type = "button",
    class: cls = "",
    children,
    ...rest
  }: Props = $props();
</script>

<!-- style-allow : entrée de menu (survol/focus Windows 11), non couverte par Button --><button
  {type}
  role={checked === undefined ? "menuitem" : "menuitemradio"}
  aria-checked={checked}
  tabindex="-1"
  class={["menu-item", danger && "menu-item--danger", section && "menu-item--section", wrap && "menu-item--wrap", cls]}
  data-sub={sub}
  aria-haspopup={sub ? "menu" : undefined}
  aria-expanded={sub ? !!expanded : undefined}
  {...rest}
>
  {@render children?.()}
  {#if hint}<span class="menu-item-hint">{hint}</span>{/if}
</button>

<style>
  .menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 4px 12px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    background: transparent;
    border: none;
    color: var(--color-text);
    text-align: left;
    transition:
      background calc(0.08s * var(--motion-scale, 1)),
      color calc(0.08s * var(--motion-scale, 1));
  }
  .menu-item:hover:not(:disabled),
  .menu-item:focus:not(:disabled),
  .menu-item[aria-expanded="true"] {
    background: var(--color-panel2);
    color: var(--color-accent);
  }
  .menu-item:disabled { opacity: 0.4; cursor: not-allowed; }
  .menu-item--section { font-weight: 500; }
  .menu-item--wrap { padding-block: 5px; }

  .menu-item--danger { color: var(--color-danger); }
  .menu-item--danger:hover:not(:disabled),
  .menu-item--danger:focus:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger) 10%, var(--color-panel2));
    color: var(--color-danger);
  }

  .menu-item-hint {
    margin-left: auto;
    padding-left: 16px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.8;
    white-space: nowrap;
  }
</style>
