<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  type Tone = "default" | "on" | "off" | "muted" | "success" | "warn" | "danger";

  interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class" | "children"> {
    tone?: Tone;
    /** Pastille arrondie (statuts). Les badges de métadonnées restent à 4 px. */
    pill?: boolean;
    class?: string;
    children?: Snippet;
  }

  let { tone = "default", pill = false, class: cls = "", children, ...rest }: Props = $props();

  // Styles : famille globale .badge de app.css.
  const TONE: Record<Tone, string> = {
    default: "",
    on: "badge--on",
    off: "badge--off",
    muted: "badge--muted",
    success: "badge--success",
    warn: "badge--warn",
    danger: "badge--danger",
  };
</script>

<span class={["badge", TONE[tone], pill && "badge--pill", cls]} {...rest}>
  {@render children?.()}
</span>
