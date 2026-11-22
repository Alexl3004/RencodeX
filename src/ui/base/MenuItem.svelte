<!--
  MenuItem — entrée d'un <Menu> (bouton `role="menuitem"` hors tabulation : la navigation se fait
  aux flèches, gérée par <Menu>).
  Le contenu (icône, libellé, raccourci…) est libre. `hint` affiche un raccourci textuel à droite (uniquement un
  raccourci RÉEL de cette entrée) ; pour un raccourci configurable, mettre <ShortcutKbd> dans le contenu.
  `checked` (défini) : l'entrée devient un radio de menu (`menuitemradio`, `aria-checked`) ; la coche (colonne de
  14 px) est dessinée ici. Avec `checkbox`, c'est une case à cocher de menu (`menuitemcheckbox`) : plusieurs peuvent
  être cochées, et basculer l'une ne ferme pas le menu (c'est à l'appelant de le fermer).
  Alignement « icône partout ou nulle part » dans un même menu : une entrée qui n'a pas la coche / l'icône de ses
  voisines réserve sa colonne avec `reserve` (« check », « icon » ou « both ») ; les libellés restent alignés.
  `value` : valeur courante affichée à droite d'une entrée de sous-menu.
  `readonly` : ligne d'état (ex. « Personnalisé » cochée) : non activable, non focalisable, pleine opacité.
  Entrée qui ouvre le sous-menu latéral : `sub="nom"` (ancre de positionnement) + `expanded` ; le chevron est dessiné ici.
  `current` : l'entrée ouvre la section affichée (`aria-current="page"`, liseré d'accent comme le rail).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { Check, ChevronRight } from "@lucide/svelte";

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
    /** Avec `checked` : case à cocher (`menuitemcheckbox`) plutôt que radio. */
    checkbox?: boolean;
    /** Raccourci textuel affiché à droite (ex. « Ctrl+C »). */
    hint?: string;
    /** Valeur courante affichée à droite (« Équilibré », « Aucune »…), en sous-texte. */
    value?: string;
    /** Colonnes de tête à réserver (14 px chacune) quand l'entrée n'a pas la coche / l'icône de ses voisines. */
    reserve?: "check" | "icon" | "both";
    /** Ligne d'état en lecture seule : non activable, pleine opacité. */
    readonly?: boolean;
    /** Raison courte affichée sous le libellé (typiquement pourquoi l'entrée est désactivée). */
    note?: string;
    /** Section actuellement affichée (`aria-current="page"`) : liseré d'accent à gauche, comme le rail. */
    current?: boolean;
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
    checkbox = false,
    hint,
    value,
    reserve,
    readonly = false,
    note,
    current = false,
    type = "button",
    disabled,
    class: cls = "",
    children,
    ...rest
  }: Props = $props();
</script>

<!-- style-allow : entrée de menu (survol/focus Windows 11), non couverte par Button --><button
  {type}
  role={checked === undefined ? "menuitem" : checkbox ? "menuitemcheckbox" : "menuitemradio"}
  aria-checked={checked}
  tabindex="-1"
  disabled={disabled || readonly}
  class={["menu-item", readonly && "menu-item--readonly", danger && "menu-item--danger", section && "menu-item--section", wrap && "menu-item--wrap", note && "menu-item--note", current && "menu-item--current", cls]}
  aria-current={current ? "page" : undefined}
  data-sub={sub}
  aria-haspopup={sub ? "menu" : undefined}
  aria-expanded={sub ? !!expanded : undefined}
  {...rest}
>
  {#if checked !== undefined}<span class="menu-item-check" aria-hidden="true">{#if checked}<Check class="ico-sm" />{/if}</span>{/if}
  {#if reserve === "check" || reserve === "both"}<span class="menu-item-check" aria-hidden="true"></span>{/if}
  {#if reserve === "icon" || reserve === "both"}<span class="menu-item-check" aria-hidden="true"></span>{/if}
  {@render children?.()}
  {#if value}<span class="menu-item-value">{value}</span>{/if}
  {#if hint}<span class="menu-item-hint">{hint}</span>{/if}
  {#if sub}<ChevronRight class="ico-sm menu-item-chevron shrink-0" />{/if}
  {#if note}<span class="menu-item-note">{note}</span>{/if}
</button>

<style>
  /* Entrée « Windows 11 » : le menu a 4 px de marge, l'entrée a des coins --radius-sm (comme les options de <Select>)
     et un voile uniforme au survol. */
  .menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 28px;
    padding: 4px 8px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    background: transparent;
    border: none;
    border-radius: var(--radius-sm);
    color: var(--color-text);
    text-align: left;
    outline: none;
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  /* Survol et focus clavier partagent le même repère : <Menu> donne le focus à l'entrée survolée. */
  .menu-item:hover:not(:disabled),
  .menu-item:focus:not(:disabled),
  .menu-item[aria-expanded="true"] {
    background: var(--menu-item-hover);
  }
  /* Appui : le fond revient sous le survol, le texte s'atténue (voir --press-veil dans app.css). */
  .menu-item:active:not(:disabled) {
    background: var(--menu-item-press);
    color: var(--color-subtext);
    transition: none;
  }
  .menu-item:focus-visible:not(:disabled) {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }
  .menu-item:disabled { color: var(--color-text-disabled); }
  .menu-item--readonly:disabled { color: var(--color-subtext); }
  .menu-item--section { font-weight: 500; }
  .menu-item--wrap { padding-block: 5px; }
  /* Entrée avec raison : la note passe sous le libellé (alignée sur le texte, après la colonne d'icône) ;
     désactivée, elle s'estompe par la couleur et non par l'opacité, pour que la raison reste lisible. */
  .menu-item--note { flex-wrap: wrap; row-gap: 0; padding-block: 5px; }
  .menu-item--note:disabled { color: var(--color-subtext2); }
  .menu-item-note {
    flex: 0 0 100%;
    padding-left: 22px;
    font-size: var(--fs-xs);
    line-height: 1.3;
    color: var(--color-subtext2);
  }

  .menu-item--danger { color: var(--color-danger); }

  /* Section affichée : même repère que le rail et la navigation des espaces (liseré d'accent de 3 px à gauche). */
  .menu-item--current { position: relative; }
  .menu-item--current::before {
    content: "";
    position: absolute;
    left: 0;
    top: var(--sp-3);
    bottom: var(--sp-3);
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
  }

  /* Colonne de tête de 14 px : coche (ou espace réservé) ; l'icône de l'entrée a la même largeur (w-3.5). */
  .menu-item-check { display: inline-flex; align-items: center; width: 14px; height: 14px; flex-shrink: 0; color: var(--color-accent); }
  .menu-item:disabled .menu-item-check { color: inherit; }
  /* Icône d'entrée : un cran sous le libellé, elle reprend la couleur du texte au survol. */
  .menu-item > :global(svg:not(.menu-item-chevron)) { color: var(--color-subtext); }
  .menu-item:hover:not(:disabled) > :global(svg:not(.menu-item-chevron)),
  .menu-item:focus:not(:disabled) > :global(svg:not(.menu-item-chevron)) { color: inherit; }
  .menu-item--danger > :global(svg:not(.menu-item-chevron)) { color: inherit; }
  .menu-item > :global(svg) { flex-shrink: 0; }

  .menu-item-value {
    margin-left: auto;
    padding-left: 16px;
    max-width: 55%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--fs-xs);
    font-variant-numeric: tabular-nums;
    color: var(--color-subtext);
  }
  .menu-item-hint {
    margin-left: auto;
    padding-left: 16px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    letter-spacing: 0.02em;
    color: var(--color-subtext2);
    white-space: nowrap;
  }
  /* Chevron : poussé à droite s'il est seul, collé à la valeur / au raccourci sinon. */
  .menu-item > :global(.menu-item-chevron) { margin-left: auto; color: var(--color-subtext2); }
  .menu-item-value + :global(.menu-item-chevron),
  .menu-item-hint + :global(.menu-item-chevron) { margin-left: 0; }
</style>
