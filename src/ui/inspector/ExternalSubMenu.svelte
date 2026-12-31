<!--
  ExternalSubMenu — clic droit sur un sous-titre venu d'un fichier (ExternalSubRows, SubtitleFileLines) : caler, ouvrir son
  dossier, copier son chemin, le retirer. Une action absente n'est pas proposée.
-->
<script lang="ts">
  import { AudioWaveform, Copy, FolderSearch, X } from "@lucide/svelte";
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { revealPath } from "#lib/revealPath";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";

  let { x, y, path, name, info, onSync, onRemove, onclose }: {
    x: number;
    y: number;
    path: string;
    name: string;
    /** Format, langue, décalage. */
    info: string;
    onSync?: () => void;
    onRemove?: () => void;
    onclose: () => void;
  } = $props();

  /** Lit l'action AVANT de fermer : le parent démonte ce menu. */
  function act(fn: () => void) {
    onclose();
    fn();
  }
  async function copyPath(p: string) {
    try {
      await navigator.clipboard.writeText(p);
      notice.show("Chemin copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
</script>

<Menu {x} {y} label="Sous-titre externe {name}" class="ctx-menu" {onclose}>
  <div class="ctx-filename"><span class="truncate" title={path}>{name}</span></div>
  <div class="ctx-detect-info">{info}</div>
  <MenuSeparator />
  {#if onSync}
    {@const sync = onSync}
    <MenuItem onclick={() => act(sync)}><AudioWaveform class="ico-sm shrink-0" /> Caler…</MenuItem>
    <MenuSeparator />
  {/if}
  <MenuItem onclick={() => { const p = path; act(() => void revealPath(p)); }}><FolderSearch class="ico-sm shrink-0" /> Ouvrir dans l'Explorateur</MenuItem>
  <MenuItem onclick={() => { const p = path; act(() => void copyPath(p)); }}><Copy class="ico-sm shrink-0" /> Copier le chemin</MenuItem>
  {#if onRemove}
    {@const remove = onRemove}
    <MenuSeparator />
    <MenuItem danger title="Retire ce sous-titre du fichier (le fichier .srt / .ass reste sur le disque)" onclick={() => act(remove)}>
      <X class="ico-sm shrink-0" /> Retirer
    </MenuItem>
  {/if}
</Menu>
