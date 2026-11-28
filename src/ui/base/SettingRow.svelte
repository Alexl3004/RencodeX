<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import HelpTip from "./HelpTip.svelte";

  interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class" | "children" | "title"> {
    title: string;
    description?: string;
    /** id du contrôle associé : le titre devient un <label for>. */
    for?: string;
    /** Contrôle sous le texte au lieu d'être à droite (champs larges, listes). */
    stacked?: boolean;
    disabled?: boolean;
    /** Titre en police mono (noms de variables, chemins). */
    mono?: boolean;
    /** « warn » : la description est une mise en garde (ex. réglage limité). */
    descriptionTone?: "default" | "warn";
    /**
     * Aide détaillée : une icône « ? » après le titre affiche une bulle au survol ou au focus (HelpTip). Paragraphes
     * séparés par une ligne vide. La description courte reste affichée sous le titre ; la bulle donne le détail.
     */
    help?: string;
    class?: string;
    /** Icône optionnelle à gauche du titre. */
    icon?: Snippet;
    /** Contenu pleine largeur sous la ligne (aperçu, bouton « Tester »…). */
    below?: Snippet;
    /** Contrôle (switch, select, bouton…), affiché à droite. */
    children?: Snippet;
  }

  let {
    title,
    description,
    for: forId,
    stacked = false,
    disabled = false,
    mono = false,
    descriptionTone = "default",
    help,
    class: cls = "",
    icon,
    below,
    children,
    ...rest
  }: Props = $props();
</script>

<div class={["setting-row", stacked && "setting-row--stacked", disabled && "setting-row--disabled", cls]} {...rest}>
  {#if icon}<span class="sr-icon">{@render icon()}</span>{/if}
  <div class="sr-text">
    <div class="sr-head">
      {#if forId}
        <label class={["sr-title", mono && "font-mono"]} for={forId}>{title}</label>
      {:else}
        <div class={["sr-title", mono && "font-mono"]}>{title}</div>
      {/if}
      {#if help}
        <HelpTip {title} text={help} />
      {/if}
    </div>
    {#if description}<div class={["sr-desc", descriptionTone === "warn" && "sr-desc--warn"]}>{description}</div>{/if}
  </div>
  {#if children}<div class="sr-control">{@render children()}</div>{/if}
  {#if below}<div class="sr-below">{@render below()}</div>{/if}
</div>

<style>
  .setting-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3) var(--sp-5);
    min-height: var(--sr-min-h, 48px);
    /* Marge horizontale : 0 dans un SettingGroup (lignes alignées sur le titre du groupe), --sp-6 ailleurs. */
    padding: var(--sp-4) var(--sr-pad-x, var(--sp-6));
    box-sizing: border-box;
  }
  .sr-icon { display: inline-flex; flex-shrink: 0; color: var(--color-subtext); }
  .sr-text { flex: 1 1 220px; min-width: 0; }
  .sr-title {
    font-size: var(--fs-body-lg);
    color: var(--color-text);
    line-height: 1.3;
  }
  .sr-head { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .sr-desc {
    margin-top: 2px;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.35;
  }
  .sr-desc--warn { color: var(--color-warning); }
  .sr-below { flex: 1 1 100%; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .sr-below:empty { display: none; }
  /* Le contrôle reste à droite ; faute de place, il passe sous le texte. */
  .sr-control { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-4); margin-left: auto; max-width: 100%; }

  .setting-row--stacked { align-items: stretch; }
  .setting-row--stacked .sr-text { flex-basis: 100%; }
  .setting-row--stacked .sr-control { flex: 1 1 100%; justify-content: flex-start; margin-left: 0; }

  /* Désactivée : le texte s'atténue par la couleur (contraste ≥ 4,5:1, pas d'opacité) ; seuls les contrôles s'estompent. */
  .setting-row--disabled { pointer-events: none; }
  .setting-row--disabled .sr-title,
  .setting-row--disabled .sr-desc,
  .setting-row--disabled .sr-icon { color: var(--color-subtext2); }
  .setting-row--disabled .sr-control,
  .setting-row--disabled .sr-below { opacity: .5; }
</style>
