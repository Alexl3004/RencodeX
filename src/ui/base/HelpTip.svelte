<!--
  HelpTip — icône « ? » qui affiche une bulle d'aide AU SURVOL (après 300 ms, pour ne pas clignoter en traversant la
  page) et au FOCUS clavier. La bulle reste ouverte tant que la souris est sur l'icône ou sur la bulle ; Échap la ferme,
  elle seule : la modale qui la contient reste ouverte.
  Rendue dans un Portal en position fixe : jamais coupée par un panneau qui défile. Placée sous l'icône, au-dessus si la
  place manque, bornée à la fenêtre.
  `title=""` sur l'icône : l'infobulle globale (GlobalTooltip, qui lit l'aria-label des boutons sans texte) ne
  s'affiche pas par-dessus la bulle.
  Usage : <HelpTip title="AQ spatiale" text={"Paragraphe 1\n\nParagraphe 2"} />
-->
<script lang="ts">
  import { tick } from "svelte";
  import { Portal } from "@skeletonlabs/skeleton-svelte";
  import { CircleHelp } from "@lucide/svelte";
  import Button from "./Button.svelte";

  let { title, text, width = 300 }: {
    /** Titre de la bulle (le nom du réglage). */
    title: string;
    /** Texte ; paragraphes séparés par une ligne vide. */
    text: string;
    /** Largeur de la bulle en px (bornée à la fenêtre). */
    width?: number;
  } = $props();

  const OPEN_DELAY = 300;
  const CLOSE_DELAY = 120;
  const GAP = 6;
  const MARGIN = 12;

  const id = `helptip-${Math.random().toString(36).slice(2, 9)}`;
  let open = $state(false);
  let anchor = $state<HTMLElement | null>(null);
  let bubble = $state<HTMLElement | null>(null);
  let pos = $state<{ x: number; y: number } | null>(null);
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => { clearTimeout(openTimer); clearTimeout(closeTimer); });

  const paragraphs = $derived(text.split(/\n\s*\n/));

  function show(delay: number) {
    clearTimeout(closeTimer);
    if (open) return;
    clearTimeout(openTimer);
    openTimer = setTimeout(() => { open = true; void place(); }, delay);
  }
  function hide(delay: number) {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { open = false; pos = null; }, delay);
  }

  /** Sous l'icône, alignée sur son bord gauche ; au-dessus si la place manque ; toujours dans la fenêtre. */
  async function place() {
    await tick();
    if (!anchor || !bubble) return;
    const a = anchor.getBoundingClientRect();
    const b = bubble.getBoundingClientRect();
    const x = Math.max(MARGIN, Math.min(a.left, window.innerWidth - b.width - MARGIN));
    const below = a.bottom + GAP;
    const y = below + b.height + MARGIN <= window.innerHeight ? below : Math.max(MARGIN, a.top - GAP - b.height);
    pos = { x, y };
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      clearTimeout(openTimer);
      open = false;
      pos = null;
    }
  }
</script>

<!-- En capture : Échap ferme la bulle avant la modale, même ouverte au survol (focus ailleurs). -->
<svelte:window onkeydowncapture={onKey} />

<span class="helptip-anchor" bind:this={anchor}>
  <Button
    variant="ghost"
    size="sm"
    class="helptip-btn"
    aria-label="Aide : {title}"
    title=""
    aria-describedby={open ? id : undefined}
    onmouseenter={() => show(OPEN_DELAY)}
    onmouseleave={() => hide(CLOSE_DELAY)}
    onfocus={() => show(0)}
    onblur={() => hide(0)}
    onclick={() => show(0)}
  ><CircleHelp class="helptip-ico" aria-hidden="true" /></Button>
</span>

{#if open}
  <Portal>
    <div
      {id}
      bind:this={bubble}
      class="helptip"
      class:helptip--placed={!!pos}
      role="tooltip"
      style:--helptip-w="{width}px"
      style:left="{pos?.x ?? 0}px"
      style:top="{pos?.y ?? 0}px"
      onmouseenter={() => show(0)}
      onmouseleave={() => hide(CLOSE_DELAY)}
    >
      <p class="helptip-title">{title}</p>
      {#each paragraphs as para, i (i)}<p class="helptip-text">{para}</p>{/each}
    </div>
  </Portal>
{/if}

<style>
  .helptip-anchor { display: inline-flex; flex: none; }
  /* Icône discrète (texte secondaire), 20 px ; accent au survol ou quand la bulle est ouverte. */
  .helptip-anchor :global(.btn.helptip-btn) {
    width: calc(var(--sp-6) + var(--sp-2)); height: calc(var(--sp-6) + var(--sp-2)); min-height: 0; padding: 0;
    color: var(--color-subtext2);
  }
  .helptip-anchor :global(.btn.helptip-btn:hover),
  .helptip-anchor :global(.btn.helptip-btn[aria-describedby]) { color: var(--color-accent); }
  .helptip-anchor :global(.helptip-ico) { width: 14px; height: 14px; }

  /* Bulle (Portal : hors du scope, d'où :global). Même surface que les volets (Flyout). */
  :global(.helptip) {
    position: fixed; z-index: var(--z-popup);
    display: flex; flex-direction: column; gap: var(--sp-3);
    width: var(--helptip-w); max-width: calc(100vw - 2 * var(--sp-5));
    padding: var(--sp-4) var(--sp-5); border-radius: var(--r-card); border: 1px solid var(--color-border2);
    background: var(--color-layer-3); box-shadow: var(--sh-popover);
    font-family: var(--font-ui), sans-serif;
    visibility: hidden;
  }
  :global(.helptip.helptip--placed) { visibility: visible; }
  :global(.helptip-title) { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  :global(.helptip-text) { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
