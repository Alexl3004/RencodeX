<!-- Num.svelte — nombre dont les chiffres « roulent » quand la valeur change
     (paquet `@number-flow/svelte`). Pour pourcentages, vitesses, gains, compteurs.
     Suit Paramètres › Apparence › Animations : instantané si le niveau est « Aucun » ou si la famille
     « Progression » est coupée ; durées × vitesse globale. Décimale en point, comme `toFixed`.
     `countUp` : à l'affichage, les chiffres partent de 0 (ou de `from`) et roulent jusqu'à la valeur
     (cartes de statistiques, bilan de lot). Sans animation, la valeur finale est posée d'emblée.
     `once` (avec `countUp`) : seul ce premier défilement est animé ; les changements suivants sont instantanés. -->
<script lang="ts">
  import NumberFlow from "@number-flow/svelte";
  import { onMount } from "svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";

  let {
    value,
    decimals = 0,
    prefix = undefined,
    suffix = undefined,
    locales = "en-US",
    countUp = false,
    from = 0,
    grouping = false,
    instant = false,
    once = false,
  }: {
    value: number;
    decimals?: number;
    prefix?: string;
    suffix?: string;
    locales?: string;
    /** Fait rouler les chiffres de `from` vers `value` au premier affichage. */
    countUp?: boolean;
    from?: number;
    /** Séparateur de milliers (1 234). Désactivé par défaut : les valeurs courantes sont courtes. */
    grouping?: boolean;
    /** Jamais animé : valeur qui change souvent sous l'effet du clavier (Ctrl+A, Suppr, Ctrl+Z), ex. bouton Lancer. */
    instant?: boolean;
    /** Avec `countUp` : anime le défilement initial, puis plus aucun changement (donnée qu'on lit). */
    once?: boolean;
  } = $props();

  const m = $derived(appearance.resolvedMotion);
  // `settled` : passe à vrai une fois le défilement initial joué (`once`) → valeur posée sans animation ensuite.
  let settled = $state(false);
  const animated = $derived(!instant && !settled && m.level !== "none" && m.progress);
  const t = (ms: number) => ({ duration: Math.max(1, Math.round(ms * m.scale)), easing: "ease-out" });
  // « Toujours animer » (Paramètres › Apparence › Animations) : on ignore le réglage Windows. Réactif.
  const ignoreOs = $derived(appearance.motion.os === "always");

  const safe = $derived(Number.isFinite(value) ? value : 0);
  // `armed` : tant qu'il est faux (premier rendu), on affiche `from` ; il passe à vrai juste après
  // l'insertion dans le DOM, ce qui déclenche l'animation de NumberFlow.
  let armed = $state(false);
  onMount(() => {
    if (!countUp || !animated) { armed = true; return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const id = requestAnimationFrame(() => {
      armed = true;
      if (once) timer = setTimeout(() => (settled = true), Math.round(500 * m.scale));
    });
    return () => { cancelAnimationFrame(id); clearTimeout(timer); };
  });
  const shown = $derived(countUp && !armed ? from : safe);
</script>

<span class="num">
  <NumberFlow
    value={shown}
    {prefix}
    {suffix}
    {locales}
    format={{ minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping }}
    {animated}
    respectMotionPreference={!ignoreOs}
    transformTiming={t(450)}
    spinTiming={t(450)}
    opacityTiming={t(250)}
  />
</span>

<style>
  /* Chiffres tabulaires : la largeur ne « saute » pas pendant que les chiffres roulent. */
  .num { display: contents; font-variant-numeric: tabular-nums; }
</style>
