<!--
  ExternalSubRows — sous-titres externes d'un fichier, sous le tableau des pistes (onglet Pistes).
  Ils ne sont pas des flux de la source (`AppFile.external_subs`) : sans cette liste, un sous-titre ajouté depuis la
  recherche OpenSubtitles ou « Ajouter un sous-titre… » restait invisible dans Pistes. `onRemove` / `onSync` absents =
  lecture seule (fichier terminé / vue multi). `onSync` ouvre le calage du sous-titre (texte et minutage sur la vidéo).
-->
<script lang="ts">
  import { Captions, X } from "@lucide/svelte";
  import { Badge, Button } from "#components/base";
  import type { ExternalSubRow } from "#lib/inspector/externalSubsModel";

  let { rows, onRemove, onSync, label = "Sous-titres externes" }: {
    rows: readonly ExternalSubRow[];
    onRemove?: (path: string) => void;
    onSync?: (path: string) => void;
    label?: string;
  } = $props();
</script>

{#if rows.length > 0}
  <section class="ext" aria-label={label}>
    <h4 class="ext-head"><Captions class="ico-sm" aria-hidden="true" /> {label} ({rows.length})</h4>
    <ul class="ext-list">
      {#each rows as r (r.path)}
        <li class="ext-row">
          <Badge tone="muted">{r.codec}</Badge>
          <span class="ext-lang">{r.lang}</span>
          {#if r.offset}<span class="ext-offset" title="Décalage de synchronisation">{r.offset}</span>{/if}
          <span class="ext-name" title={r.path}>{r.title || r.fileName}</span>
          {#if r.title}<span class="ext-file" title={r.path}>{r.fileName}</span>{/if}
          {#if onSync}
            <Button size="sm" variant="secondary" class="shrink-0" aria-label={`Caler ${r.fileName}`} title="Voir le sous-titre avec la vidéo et régler son décalage" onclick={() => onSync(r.path)}>Caler…</Button>
          {/if}
          {#if onRemove}
            <Button size="sm" variant="ghost" class="shrink-0" aria-label={`Retirer ${r.fileName}`} title="Retirer ce sous-titre externe" onclick={() => onRemove(r.path)}>
              <X class="ico-sm" aria-hidden="true" />
            </Button>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .ext { border-top: 1px solid var(--row-line); }
  .ext-head { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); padding: var(--sp-2, 8px) var(--sp-3, 12px); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .ext-list { list-style: none; margin: 0; padding: 0; }
  .ext-row { display: flex; align-items: center; gap: var(--sp-2, 8px); min-width: 0; padding: var(--sp-1, 4px) var(--sp-3, 12px); border-top: 1px solid var(--row-line); font-size: var(--fs-sm); }
  .ext-lang { color: var(--color-text); white-space: nowrap; }
  .ext-offset { font-variant-numeric: tabular-nums; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .ext-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .ext-file { max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2); }
</style>
