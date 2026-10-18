<!-- Num.svelte — nombre dont les chiffres « roulent » quand la valeur change
     (paquet `@number-flow/svelte`). Pour pourcentages, vitesses, gains.
     Suit Paramètres › Animations : instantané si le niveau est « Aucun » ou si la famille
     « Progression » est coupée ; durées × vitesse globale. Décimale en point, comme `toFixed`. -->
<script lang="ts">
  import NumberFlow from "@number-flow/svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";

  let {
    value,
    decimals = 0,
    prefix = undefined,
    suffix = undefined,
    locales = "en-US",
  }: { value: number; decimals?: number; prefix?: string; suffix?: string; locales?: string } = $props();

  const m = $derived(appearance.resolvedMotion);
  const animated = $derived(m.level !== "none" && m.progress);
  const t = (ms: number) => ({ duration: Math.max(1, Math.round(ms * m.scale)), easing: "ease-out" });
  // « Toujours animer » (Paramètres › Animations) : on ignore le réglage Windows. Réactif.
  const ignoreOs = $derived(appearance.motion.os === "always");
</script>

<NumberFlow
  value={Number.isFinite(value) ? value : 0}
  {prefix}
  {suffix}
  {locales}
  format={{ minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false }}
  {animated}
  respectMotionPreference={!ignoreOs}
  transformTiming={t(450)}
  spinTiming={t(450)}
  opacityTiming={t(250)}
/>
