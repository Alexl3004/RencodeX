<!--
  StudioSummary — colonne du Studio quand rien n'est sélectionné : le fichier d'un coup d'œil.
    · Audio : les pistes, celle écoutée (et réglée par le calage audio) marquée ; cliquer en écoute une autre.
    · Sous-titres : les pistes, celle affichée sur la frise marquée ; cliquer en affiche une autre.
    · Chapitres, Coupes : le compte ; cliquer ouvre leur réglage.
  Un point signale ce qui est modifié et pas encore appliqué. Aucune règle ici : le cadre (StudioFrame) agit.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import type { SyncEntry } from "#lib/inspector/syncEntries";
  import { shortDelay } from "#lib/inspector/syncEntries";
  import type { ToolId } from "#lib/sync/studioStage.svelte";

  let {
    audio, subtitles, listenKey, subtitleKey, chapters, cuts, pending, onaudio, onsubtitle, onopen,
  }: {
    audio: readonly SyncEntry[];
    subtitles: readonly SyncEntry[];
    /** Clé de la piste audio écoutée / du sous-titre affiché. */
    listenKey: string | null;
    subtitleKey: string | null;
    /** « 2 chapitres », « Aucun passage retiré »… */
    chapters: string;
    cuts: string;
    /** Outils avec des modifications en attente. */
    pending: ReadonlySet<ToolId>;
    onaudio: (e: SyncEntry) => void;
    onsubtitle: (e: SyncEntry) => void;
    onopen: (id: ToolId) => void;
  } = $props();
</script>

{#snippet track(e: SyncEntry, on: boolean, tag: string, pick: (e: SyncEntry) => void)}
  <Button variant="ghost" class={on ? "ss-row ss-row--on" : "ss-row"} aria-current={on ? "true" : undefined} title={e.label} onclick={() => pick(e)}>
    <span class="ss-l">{e.label}</span>
    {#if e.delayMs !== 0}<span class="ss-d">{shortDelay(e.delayMs)}</span>{/if}
    {#if on}<span class="ss-tag">{tag}</span>{/if}
  </Button>
{/snippet}

{#snippet head(title: string, id: ToolId)}
  <h3 class="ss-h">{title}{#if pending.has(id)}<span class="ss-dot" title="Modifié, pas encore appliqué" aria-label="modifié"></span>{/if}</h3>
{/snippet}

<div class="ss">
  <section class="ss-sec" aria-label="Pistes audio">
    {@render head("Audio", "audio")}
    {#if audio.length === 0}
      <p class="ss-empty">Aucune piste audio</p>
    {:else}
      {#each audio as e (e.key)}{@render track(e, e.key === listenKey, "écoutée", onaudio)}{/each}
    {/if}
  </section>

  <section class="ss-sec" aria-label="Sous-titres">
    {@render head("Sous-titres", "subtitle")}
    {#if subtitles.length === 0}
      <p class="ss-empty">Aucun sous-titre : « Ajouter » en cherche un.</p>
    {:else}
      {#each subtitles as e (e.key)}{@render track(e, e.key === subtitleKey, "affiché", onsubtitle)}{/each}
    {/if}
  </section>

  <section class="ss-sec" aria-label="Chapitres">
    {@render head("Chapitres", "chapters")}
    <Button variant="ghost" class="ss-row" onclick={() => onopen("chapters")}><span class="ss-l">{chapters}</span><span class="ss-go">Régler</span></Button>
  </section>

  <section class="ss-sec" aria-label="Coupes">
    {@render head("Coupes", "cut")}
    <Button variant="ghost" class="ss-row" onclick={() => onopen("cut")}><span class="ss-l">{cuts}</span><span class="ss-go">Régler</span></Button>
  </section>

  <p class="ss-hint">Cliquez une réplique, un chapitre ou un passage sur la frise pour le régler ; Échap revient ici.</p>
</div>

<style>
  .ss { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-6); padding: var(--sp-5) var(--sp-4); }
  .ss-sec { display: flex; flex-direction: column; gap: var(--sp-1); }
  .ss-h { display: flex; align-items: center; gap: var(--sp-3); margin: 0 0 var(--sp-2); padding: 0 var(--sp-5); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .ss-dot { width: var(--sp-3); height: var(--sp-3); border-radius: 50%; background: var(--color-warning); }
  .ss :global(.btn.ss-row) {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4); width: 100%;
    height: var(--ctl-h-md); min-height: 0; padding: 0 var(--sp-5); border: 0; border-radius: var(--r-ctl); font-weight: 400; text-align: left;
  }
  .ss :global(.btn.ss-row--on) { background: var(--color-layer-2); box-shadow: var(--sh-row-bar); }
  .ss-l { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .ss-d { flex: none; font-size: var(--fs-xs); color: var(--color-warning); font-variant-numeric: tabular-nums; }
  .ss-tag, .ss-go { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ss-empty { margin: 0; padding: 0 var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ss-hint { margin: auto 0 0; padding: 0 var(--sp-5); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
