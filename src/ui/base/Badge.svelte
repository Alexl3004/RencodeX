<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  type Tone = "default" | "on" | "off" | "muted" | "success" | "warn" | "danger";

  interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class" | "children"> {
    tone?: Tone;
    /** @deprecated Sans effet : plus de pastille (audit UI, quick win 5). Conservé pour ne pas casser les appelants. */
    pill?: boolean;
    class?: string;
    children?: Snippet;
  }

  let { tone = "default", pill: _pill = false, class: cls = "", children, ...rest }: Props = $props();

  // Styles : famille globale .badge de app.css (texte brut ; couleur = anomalie seulement : warn / danger).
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

<span class={["badge", TONE[tone], cls]} {...rest}>
  {@render children?.()}
</span>
