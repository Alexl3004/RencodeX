<!--
  RemovedWordsPanel — premier panneau de Nommage › Mots exclus : le nom du fichier choisi dans la file (sinon le nom
  essayé au Banc d'essai, ou un exemple), ses mots retirés barrés, et le titre qui en reste.
-->
<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Button, Note } from "#components/base";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import { TEMPLATE_KIND_LABELS } from "#lib/stores/app/namingMenuModel";
  import { markWords } from "#lib/renaming/nameOrigin";
  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import { nameTrial } from "#lib/renaming/nameTrial.svelte";

  $effect(() => nameTrial.watch());
  const row = $derived(nameTrial.current);
  const title = $derived(nameTrial.active ? "Dans le nom essayé" : nameExample.file ? "Dans le fichier choisi" : "Dans un exemple");
  const parts = $derived(row ? markWords(row.raw, nameTrial.removedOf(row)) : []);
</script>

<ServicePanel {title}>
  {#snippet actions()}
    {#if nameTrial.active}
      <Button variant="ghost" onclick={() => nameTrial.reset()}><X class="ico-sm" aria-hidden="true" />{nameExample.file ? "Revenir au fichier choisi" : "Revenir à l'exemple"}</Button>
    {/if}
  {/snippet}
  {#if nameTrial.error}<Note tone="warn">Ce nom n'a pas pu être lu : {nameTrial.error}</Note>{/if}
  <dl role="status" aria-live="polite">
    <dt>Nom d'origine</dt>
    <dd class="rw-src">{#each parts as p, i (i)}{#if p.on}<s>{p.text}</s>{:else}{p.text}{/if}{/each}</dd>
    <dt>Titre obtenu</dt>
    <dd class="rw-title"><b>{row ? row.cleaned.title || "Aucun titre" : ""}</b><span>{row ? TEMPLATE_KIND_LABELS[row.kind] : ""} · barré : retiré du titre</span></dd>
  </dl>
</ServicePanel>

<style>
  dl { display: grid; grid-template-columns: calc(var(--ctl-h-lg) * 2.5) minmax(0, 1fr); column-gap: var(--sp-5); margin: 0; font-size: var(--fs-body-lg); line-height: 1.42; }
  dt, dd { margin: 0; padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); overflow-wrap: anywhere; }
  /* Un seul filet par ligne, sur toute la largeur. */
  dt { margin-right: calc(var(--sp-5) * -1); font-size: var(--fs-xs); line-height: 20px; color: var(--color-subtext); }
  dt:last-of-type, dd:last-of-type { padding-bottom: 0; }
  .rw-src { color: var(--color-subtext); }
  s { color: var(--color-danger); }
  .rw-title { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--sp-1) var(--sp-5); min-height: 20px; }
  b { font-weight: 600; color: var(--color-text); }
  .rw-title span { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
