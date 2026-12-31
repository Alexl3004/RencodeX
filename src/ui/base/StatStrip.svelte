<!--
  StatStrip — chiffres clés cliquables : une bande de cases de MÊME taille sur toute la largeur (2 à 4), et le contenu de la
  case choisie en pleine largeur dessous. Remplace <SettingStats> + cartes quand chaque chiffre a ses propres réglages :
  l'information n'est écrite qu'une fois. `fill` : occupe un panneau entier, sans cadre ; la bande reste en haut, le contenu
  défile dessous et gère ses marges. Une case est toujours ouverte ; toutes gardent leur hauteur quand leur texte change.
-->
<script lang="ts" module>
  import type { StatTone } from "./SettingStats.svelte";
  export interface StatCell<Id extends string = string> { id: Id; label: string; value: string; detail: string; tone?: StatTone }
</script>

<script lang="ts" generics="Id extends string">
  import type { Snippet } from "svelte";
  import Button from "./Button.svelte";

  let { items, label, value, onpick, fill = false, children }: {
    items: readonly StatCell<Id>[];
    label: string;
    value: Id;
    onpick: (id: Id) => void;
    fill?: boolean;
    /** Contenu de la case choisie. */
    children: Snippet;
  } = $props();

  const uid = $props.id();
  const current = $derived(items.find((i) => i.id === value));
</script>

<section class={["ss", fill && "ss--fill"]} aria-label={label}>
  <div class="ss-strip" style:--ss-n={items.length}>
    {#each items as it (it.id)}
      {@const on = it.id === value}
      <Button variant="ghost" class={on ? "ss-cell ss-cell--on" : "ss-cell"} onclick={() => onpick(it.id)}
        aria-current={on ? "true" : undefined} aria-controls={on ? `${uid}-body` : undefined}>
        <span class="ss-label">{#if it.tone || !fill}<span class="ss-dot ss-dot--{it.tone ?? 'off'}" aria-hidden="true"></span>{/if}{it.label}</span>
        <span class="ss-value" title={it.value}>{it.value}</span>
        <span class="ss-detail" title={it.detail}>{it.detail}</span>
      </Button>
    {/each}
  </div>
  <div class="ss-body" id="{uid}-body" role="group" aria-label={current?.label}>{@render children()}</div>
</section>

<style>
  .ss { container: win / inline-size; background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); overflow: hidden; }
  /* Filets entre les cases : l'espace de 1px laisse voir le fond de la grille. */
  .ss-strip { display: grid; grid-template-columns: repeat(var(--ss-n), minmax(0, 1fr)); gap: 1px; background: var(--color-border); }
  .ss-strip :global(.btn.ss-cell) {
    display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; gap: var(--sp-1);
    width: 100%; height: 100%; min-height: 0; padding: var(--sp-5) var(--sp-6); border: 0; border-bottom: 2px solid transparent; border-radius: 0;
    background-color: var(--color-layer-1); font-weight: 400; text-align: left;
  }
  .ss-strip :global(.btn.ss-cell:hover) { background-color: var(--color-layer-2); }
  .ss-strip :global(.btn.ss-cell--on), .ss-strip :global(.btn.ss-cell--on:hover) { background-color: var(--color-layer-2); border-bottom-color: var(--color-accent-fill); }
  .ss-strip :global(.btn.ss-cell:focus-visible) { outline-offset: -2px; }
  /* Une ligne chacun, hauteur réservée même sans texte. */
  .ss-label, .ss-value, .ss-detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ss-label { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .ss-value { min-height: 1.3em; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .ss-detail { min-height: 1.42em; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .ss-dot { flex: none; width: var(--sp-3); height: var(--sp-3); border-radius: var(--radius-full); background: var(--color-subtext2); }
  .ss-dot--ok { background: var(--color-success); }
  .ss-dot--warn { background: var(--color-warning); }
  .ss-dot--error { background: var(--color-danger); }
  .ss-dot--busy { background: var(--color-accent-fill); }

  .ss-body { --sr-pad-x: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-5); padding: var(--sp-6); border-top: 1px solid var(--color-border); }
  .ss-body > :global(.setting-row + .setting-row) { padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .ss--fill { flex: 1; display: flex; flex-direction: column; min-height: 0; border: 0; border-radius: 0; }
  .ss--fill .ss-strip { flex: none; border-top: 1px solid var(--color-border); }
  .ss--fill .ss-body { flex: 1; display: block; min-height: 0; padding: 0; overflow-y: auto; scrollbar-gutter: stable; background: var(--color-layer-0); }
  /* Étroit : quatre cases passent à deux par ligne. */
  @container win (max-width: 760px) {
    .ss-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ss-value { font-size: var(--fs-subtitle); }
  }
</style>
