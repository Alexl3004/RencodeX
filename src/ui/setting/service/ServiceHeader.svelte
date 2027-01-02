<!-- ServiceHeader.svelte — tête des pages de réglages : état en clair, précision dessous, actions à droite, et une ligne d'alerte avec sa solution. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, detail, detailOk = false, color, mark, instant = false, actions, alert, alertActions }: {
    title: string;
    detail: string;
    /** La précision annonce une réussite (test de connexion). */
    detailOk?: boolean;
    /** Couleur de la pastille d'état : un token. */
    color?: string;
    /** Icône ou initiale, dans le rond. Absente (file d'attente) : texte seul. */
    mark?: Snippet;
    /** Page sans bouton « Enregistrer » : le dit, avant les actions. */
    instant?: boolean;
    actions?: Snippet;
    alert?: { title: string; text: string; tone: "warning" | "danger" } | null;
    alertActions?: Snippet;
  } = $props();
</script>

<div class="svh" style:--status-color={color}>
  {#if mark}<span class="svh-av" aria-hidden="true">{@render mark()}<span class="svh-dot"></span></span>{/if}
  <div class="svh-text" aria-live="polite">
    <h1>{title}</h1>
    <div class={["svh-detail", detailOk && "svh-detail--ok"]} title={detail}>{detail}</div>
  </div>
  {#if instant}<span class="svh-auto">Enregistré aussitôt</span>{/if}
  {@render actions?.()}
</div>
{#if alert}
  <div class="svh-err" role="alert" style:--alert-color="var(--color-{alert.tone})">
    <span class="svh-why"><strong>{alert.title}</strong> {alert.text}</span>
    {@render alertActions?.()}
  </div>
{/if}

<style>
  .svh { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-5); padding: var(--sp-6) var(--sp-7) var(--sp-5); background: var(--color-layer-1); }
  /* Sans fond : le rouge d'alerte reste lisible (≥ 4,5:1) dans tous les thèmes clairs. */
  .svh :global(.btn.btn-danger:not(:hover, :active)) { background-color: transparent; border-color: var(--color-border2); }
  .svh-av {
    position: relative; flex: none; display: grid; place-items: center; width: var(--ctl-h-lg); height: var(--ctl-h-lg);
    border: 1px solid var(--color-border2); border-radius: var(--radius-full); background: var(--color-layer-3);
    font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text);
  }
  .svh-dot {
    position: absolute; right: -2px; bottom: -2px; box-sizing: border-box; width: 14px; height: 14px;
    border: 3px solid var(--color-layer-1); border-radius: var(--radius-full); background: var(--status-color);
  }
  .svh-auto { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .svh-text { flex: 1 1 0; min-width: calc(var(--ctl-h-lg) * 4); }
  h1 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; color: var(--color-text); }
  .svh-detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-height: calc(var(--fs-xs) * 1.42); font-size: var(--fs-xs); line-height: 1.42; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .svh-err { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); padding: 0 var(--sp-7) var(--sp-4); background: var(--color-layer-1); font-size: var(--fs-sm); color: var(--color-text); }
  .svh-why { flex: 1 1 calc(var(--ctl-h-lg) * 6); min-width: 0; overflow-wrap: anywhere; }
  .svh-why strong { font-weight: 600; color: var(--alert-color); }
  .svh-detail--ok { color: var(--color-success); }
</style>
