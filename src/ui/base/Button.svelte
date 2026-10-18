<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  type Variant = "default" | "primary" | "secondary" | "ghost" | "danger" | "warn";
  type Size = "sm" | "md" | "lg";

  interface Props extends Omit<HTMLButtonAttributes, "class" | "children"> {
    variant?: Variant;
    size?: Size;
    class?: string;
    el?: HTMLButtonElement | null;
    children?: Snippet;
  }

  let {
    variant = "default",
    size = "md",
    type = "button",
    class: cls = "",
    el = $bindable(null),
    children,
    ...rest
  }: Props = $props();

  // Les styles vivent dans app.css (.btn, .btn-*) : le composant ne fait que choisir les classes.
  const VARIANT: Record<Variant, string> = {
    default: "",
    primary: "btn-primary",
    secondary: "btn-secondary",
    ghost: "btn-ghost",
    danger: "btn-danger",
    warn: "btn-warn",
  };
  const SIZE: Record<Size, string> = { sm: "btn-sm", md: "", lg: "btn-lg" };
</script>

<button bind:this={el} {type} class={["btn", VARIANT[variant], SIZE[size], cls]} {...rest}>
  {@render children?.()}
</button>
