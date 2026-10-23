<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLInputAttributes, "class" | "size"> {
    size?: "sm" | "md" | "lg";
    /** Police monospace (chemins, hash, valeurs techniques). */
    mono?: boolean;
    invalid?: boolean;
    class?: string;
    el?: HTMLInputElement | null;
  }

  let {
    value = $bindable(),
    size = "md",
    mono = false,
    invalid = false,
    type = "text",
    class: cls = "",
    el = $bindable(null),
    ...rest
  }: Props = $props();
</script>

<!-- Styles : .ctl-input dans app.css (≠ .field, conteneur de label utilisé ailleurs).
     Focus : liseré bas 2 px accent (--shadow-focus), bordure inchangée, jamais d'outline : ne pas en ajouter ici. -->
<input
  bind:this={el}
  bind:value
  {type}
  aria-invalid={invalid || undefined}
  class={["ctl-input", size !== "md" && `ctl-input--${size}`, mono && "mono", cls]}
  {...rest}
/>
