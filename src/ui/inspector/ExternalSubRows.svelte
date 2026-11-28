<!--
  ExternalSubRows — sous-titres externes d'un fichier, sous le tableau des pistes (onglet Pistes).
  Ils ne sont pas des flux de la source (`AppFile.external_subs`) : sans cette liste, un sous-titre ajouté depuis la
  recherche OpenSubtitles ou « Ajouter un sous-titre… » restait invisible dans Pistes. `onRemove` / `onSync` absents =
  lecture seule (fichier terminé / vue multi). `onSync` ouvre le calage du sous-titre (texte et minutage sur la vidéo).
-->
<script lang="ts">
  import { AudioWaveform, Copy, FileText, FolderSearch, X } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import type { ExternalSubRow } from "#lib/inspector/externalSubsModel";
  import { revealPath } from "#lib/revealPath";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";

  let { rows, onRemove, onSync, label = "Externes ajoutés" }: {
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
    <!-- Maquette L2-07 : « Externes ajoutés  1 », puis une ligne par fichier : icône, langue en gras,
         « SRT · titre · décalage + 120 ms », retirer. -->
    <h4 class="ext-head"><span>{label}</span><span class="ext-count">{rows.length}</span></h4>
    <ul class="ext-list">
      {#each rows as r (r.path)}
        <li class="ext-row" oncontextmenu={(e) => openCtx(e, r)}>
          <FileText class="ico ext-ico" aria-hidden="true" />
          <span class="ext-lang">{r.lang}</span>
          <span class="ext-name" title={r.path}>{[r.codec, r.title || r.fileName, r.offset ? `décalage ${r.offset}` : ""].filter(Boolean).join(" · ")}</span>
          {#if onSync}
            <Button size="sm" variant="ghost" class="shrink-0" aria-label={`Caler ${r.fileName}`} title="Voir le sous-titre avec la vidéo et régler son décalage" onclick={() => onSync(r.path)}>Caler…</Button>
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
  /* Maquette L2-07 : section « Externes ajoutés » (titre et nombre), lignes de 36 px. */
  .ext { border-bottom: 1px solid var(--color-border); padding-bottom: var(--sp-4); }
  .ext-head { margin: 0; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-6) var(--sp-6) var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .ext-count { margin-left: auto; font-weight: 400; font-variant-numeric: tabular-nums; }
  .ext-list { list-style: none; margin: 0; padding: 0; }
  .ext-row { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; min-height: 36px; padding: 0 var(--sp-4) 0 var(--sp-6); font-size: var(--fs-xs); }
  .ext-row :global(.ext-ico) { flex: none; color: var(--color-subtext); }
  .ext-lang { flex: 0 0 32px; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .ext-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
</style>
