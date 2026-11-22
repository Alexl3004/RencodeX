<!--
  Button — bouton de l'app (styles dans app.css : .btn, .btn-*). Le composant ne fait que choisir les classes.
  `busy` : action en cours (WinUI : anneau dans le bouton). Le libellé reste à sa place mais invisible — la largeur ne
  bouge pas et les lecteurs d'écran le lisent toujours —, l'anneau (Loader de l'app) s'affiche au centre, les clics
  sont ignorés (`aria-busy` + `aria-disabled`) sans retirer le focus, contrairement à `disabled`.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import Loader from "../Loader.svelte";

  type Variant = "default" | "primary" | "secondary" | "ghost" | "danger" | "warn";
  type Size = "sm" | "md" | "lg";

  interface Props extends Omit<HTMLButtonAttributes, "class" | "children"> {
    variant?: Variant;
    size?: Size;
    class?: string;
    el?: HTMLButtonElement | null;
    /** Action en cours : anneau centré, libellé masqué (largeur conservée), clics ignorés. */
    busy?: boolean;
    children?: Snippet;
  }

  let {
    variant = "default",
    size = "md",
    type = "button",
    class: cls = "",
    el = $bindable(null),
    busy = false,
    onclick,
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

  function handleClick(e: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }) {
    if (busy) { e.preventDefault(); return; }
    onclick?.(e);
  }
</script>

<!-- style-allow : c'est le composant <Button> lui-même --><button
  bind:this={el}
  {type}
  class={["btn", VARIANT[variant], SIZE[size], busy && "btn--busy", cls]}
  aria-busy={busy || undefined}
  aria-disabled={busy || undefined}
  {...rest}
  onclick={handleClick}
>
  {#if busy}
    <span class="btn-busy-label">{@render children?.()}</span>
    <span class="btn-busy-ring"><Loader size={size === "sm" ? 12 : 14} /></span>
  {:else}
    {@render children?.()}
  {/if}
</button>
