<!--
  ExternalSubRows — sous-titres externes d'un fichier, sous le tableau des pistes (onglet Pistes).
  Ils ne sont pas des flux de la source (`AppFile.external_subs`) : sans cette liste, un sous-titre ajouté depuis la
  recherche OpenSubtitles ou « Ajouter un sous-titre… » restait invisible dans Pistes. `onRemove` / `onSync` absents =
  lecture seule (fichier terminé / vue multi). `onSync` ouvre le calage du sous-titre (texte et minutage sur la vidéo).
-->
<script lang="ts">
  import { AudioWaveform, Captions, Copy, FolderSearch, X } from "@lucide/svelte";
  import { Badge, Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import type { ExternalSubRow } from "#lib/inspector/externalSubsModel";
  import { revealPath } from "#lib/revealPath";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";

  let { rows, onRemove, onSync, label = "Sous-titres externes" }: {
    rows: readonly ExternalSubRow[];
    onRemove?: (path: string) => void;
    onSync?: (path: string) => void;
    label?: string;
  } = $props();

  // Clic droit (ou Maj+F10 / touche Menu) sur une ligne : mêmes actions que ses boutons, plus Explorateur et copie du chemin.
  let ctx = $state<{ x: number; y: number; row: ExternalSubRow } | null>(null);
  function openCtx(e: MouseEvent, row: ExternalSubRow) {
    e.preventDefault();
    ctx = { ...menuPoint(e), row };
  }
  /** Lit la ligne visée AVANT de fermer le menu. */
  function ctxAct(fn: (r: ExternalSubRow) => void) {
    if (!ctx) return;
    const r = ctx.row;
    ctx = null;
    fn(r);
  }
  async function copyPath(r: ExternalSubRow) {
    try {
      await navigator.clipboard.writeText(r.path);
      notice.show("Chemin copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
</script>

{#if rows.length > 0}
  <section class="ext" aria-label={label}>
    <h4 class="ext-head"><Captions class="ico-sm" aria-hidden="true" /> {label} ({rows.length})</h4>
    <ul class="ext-list">
      {#each rows as r (r.path)}
        <li class="ext-row" oncontextmenu={(e) => openCtx(e, r)}>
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

{#if ctx}
  {@const r = ctx.row}
  <Menu x={ctx.x} y={ctx.y} label="Sous-titre externe {r.fileName}" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate" title={r.path}>{r.title || r.fileName}</span></div>
    <div class="ctx-detect-info">{[r.codec, r.lang, r.offset].filter(Boolean).join(" · ")}</div>
    <MenuSeparator />
    {#if onSync}
      <MenuItem onclick={() => ctxAct((x) => onSync?.(x.path))}><AudioWaveform class="ico-sm shrink-0" /> Caler…</MenuItem>
      <MenuSeparator />
    {/if}
    <MenuItem onclick={() => ctxAct((x) => void revealPath(x.path))}><FolderSearch class="ico-sm shrink-0" /> Ouvrir dans l'Explorateur</MenuItem>
    <MenuItem onclick={() => ctxAct((x) => void copyPath(x))}><Copy class="ico-sm shrink-0" /> Copier le chemin</MenuItem>
    {#if onRemove}
      <MenuSeparator />
      <MenuItem danger title="Retire ce sous-titre du fichier (le fichier .srt / .ass reste sur le disque)" onclick={() => ctxAct((x) => onRemove?.(x.path))}>
        <X class="ico-sm shrink-0" /> Retirer
      </MenuItem>
    {/if}
  </Menu>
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
