<script lang="ts">
  import type { HTMLInputAttributes, HTMLTextareaAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLInputAttributes, "class" | "size"> {
    size?: "sm" | "md" | "lg";
    /** Police monospace (chemins, hash, valeurs techniques). */
    mono?: boolean;
    invalid?: boolean;
    class?: string;
    el?: HTMLInputElement | null;
    /** Texte sur plusieurs lignes (zone de saisie redimensionnable verticalement). `rows` : hauteur initiale. */
    multiline?: boolean;
    rows?: number;
  }

  let {
    value = $bindable(),
    size = "md",
    mono = false,
    invalid = false,
    type = "text",
    class: cls = "",
    el = $bindable(null),
    multiline = false,
    rows = 3,
    ...rest
  }: Props = $props();

  const classes = $derived(["ctl-input", size !== "md" && `ctl-input--${size}`, multiline && "ctl-input--multi", mono && "mono", cls]);
</script>

<!-- Styles : .ctl-input dans app.css (≠ .field, conteneur de label utilisé ailleurs).
     Focus : liseré bas 2 px accent (--shadow-focus), bordure inchangée, jamais d'outline : ne pas en ajouter ici. -->
{#if multiline}
  <textarea
    bind:value
    {rows}
    aria-invalid={invalid || undefined}
    class={classes}
    {...rest as HTMLTextareaAttributes}
  ></textarea>
{:else}
  <input
    bind:this={el}
    bind:value
    {type}
    aria-invalid={invalid || undefined}
    class={classes}
    {...rest}
  />
{/if}
