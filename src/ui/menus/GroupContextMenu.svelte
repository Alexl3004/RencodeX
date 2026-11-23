<!--
  GroupContextMenu — clic droit sur un en-tête de groupe de la file (série, saison, statut).
  Replier / déplier, sélectionner les fichiers prêts du groupe, changer le préréglage de tout le groupe (mêmes garde-fous
  que la puce de l'en-tête), copier les chemins, ouvrir le dossier, retirer le groupe (annulable avec Ctrl+Z).
  Présentation seulement : chaque action est une fonction de FileTable passée en prop (aucune nouvelle logique).
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import {
    ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ListChecks, SlidersHorizontal, Copy, FolderSearch, Trash2,
  } from "@lucide/svelte";
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { formatSize } from "#lib/utils";
  import type { FileGroup } from "#lib/fileTable/sortFilter";
  import type { AppFile } from "#lib/stores/types";
  import "./fileContext/fileContextMenu.css";

  type Props = {
    menu: { x: number; y: number; group: FileGroup; collapsed: boolean } | null;
    onclose: () => void;
    /** Nombre de groupes de la liste (« Replier les autres » n'a de sens qu'à partir de 2). */
    groupCount: number;
    canExpandAll: boolean;
    ontoggle: (key: string) => void;
    oncollapseOthers: (key: string) => void;
    onexpandAll: () => void;
    /** Remplace la sélection par ces fichiers (prêts). */
    onselect: (paths: string[]) => void;
    /** Préréglages proposés, id commun du groupe (`""` = par défaut, `null` = mixte), libellé du préréglage global. */
    presets: readonly { id: string; label: string }[];
    currentPreset: (files: readonly AppFile[]) => string | null;
    globalLabel: string;
    editableCount: (files: readonly AppFile[]) => number;
    onpreset: (files: readonly AppFile[], id: string | null) => void;
    ondelete: (paths: string[]) => void;
  };

  let {
    menu, onclose, groupCount, canExpandAll, ontoggle, oncollapseOthers, onexpandAll, onselect,
    presets, currentPreset, globalLabel, editableCount, onpreset, ondelete,
  }: Props = $props();

  let sub = $state<string | null>(null);
  $effect(() => { void menu; sub = null; });

  const files = $derived(menu?.group.files ?? []);
  const ready = $derived(files.filter((f) => f.status === "ready"));
  const editable = $derived(menu ? editableCount(files) : 0);
  const current = $derived(menu ? currentPreset(files) : null);
  const presetReason = $derived(
    encoder.encoding ? "Indisponible pendant un encodage" : editable === 0 ? "Aucun fichier modifiable : en file, en cours ou terminé" : undefined,
  );
  const deleteReason = $derived(
    encoder.encoding ? "Indisponible pendant un encodage" : encoder.extractingSubs ? "Indisponible pendant une extraction" : undefined,
  );

  function act(fn: () => void) {
    onclose();
    fn();
  }
  async function copyPaths() {
    const text = files.map((f) => f.path).join("\n");
    onclose();
    try {
      await navigator.clipboard.writeText(text);
      notice.show(files.length > 1 ? `${files.length} chemins copiés` : "Chemin copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
  function reveal() {
    const p = files[0]?.path;
    onclose();
    if (p) invoke("reveal_in_explorer", { path: p }).catch((e) => console.error("reveal_in_explorer", e));
  }
</script>

{#if menu}
  {@const g = menu.group}
  <Menu x={menu.x} y={menu.y} {onclose} bind:sub flyLabel="Préréglage du groupe" label="Groupe {g.label}" class="ctx-menu grp-ctx">
    <div class="ctx-filename"><span class="truncate" title={g.label}>{g.parts[0] || g.label}</span></div>
    <div class="ctx-detect-info">
      {[...g.parts.slice(1).filter(Boolean), `${files.length} fichier${files.length > 1 ? "s" : ""}`, formatSize(g.totalSizeMb)].join(" · ")}
    </div>
    <MenuSeparator />

    <MenuItem onclick={() => act(() => ontoggle(g.key))}>
      {#if menu.collapsed}<ChevronRight class="ico-sm shrink-0" /> Déplier{:else}<ChevronDown class="ico-sm shrink-0" /> Replier{/if}
    </MenuItem>
    <MenuItem disabled={groupCount < 2} onclick={() => act(() => oncollapseOthers(g.key))}>
      <ChevronsDownUp class="ico-sm shrink-0" /> Replier les autres groupes
    </MenuItem>
    <MenuItem disabled={!canExpandAll} onclick={() => act(onexpandAll)}>
      <ChevronsUpDown class="ico-sm shrink-0" /> Tout déplier
    </MenuItem>

    <MenuSeparator />

    <MenuItem disabled={ready.length === 0} note={ready.length === 0 ? "Aucun fichier prêt" : undefined} title="Sélectionne les fichiers prêts du groupe (remplace la sélection)"
      onclick={() => act(() => onselect(ready.map((f) => f.path)))}>
      <ListChecks class="ico-sm shrink-0" /> Sélectionner le groupe{ready.length > 0 ? ` (${ready.length})` : ""}
    </MenuItem>
    <MenuItem sub="preset" expanded={sub === "preset"} disabled={!!presetReason} note={presetReason}
      value={current === null ? "Mixte" : current === "" ? "Par défaut" : (presets.find((p) => p.id === current)?.label ?? undefined)}
      onclick={() => (sub = "preset")}>
      <SlidersHorizontal class="ico-sm shrink-0" /> Préréglage
    </MenuItem>

    <MenuSeparator />

    <MenuItem onclick={() => void copyPaths()}>
      <Copy class="ico-sm shrink-0" /> {files.length > 1 ? `Copier les chemins (${files.length})` : "Copier le chemin"}
    </MenuItem>
    <MenuItem onclick={reveal}>
      <FolderSearch class="ico-sm shrink-0" /> Révéler dans l'Explorateur
    </MenuItem>

    <MenuSeparator />

    <MenuItem danger disabled={!!deleteReason} note={deleteReason} title="Retirer ces fichiers de la liste (Ctrl+Z pour annuler)"
      onclick={() => act(() => ondelete(files.map((f) => f.path)))}>
      <Trash2 class="ico-sm shrink-0" /> Retirer le groupe ({files.length})
    </MenuItem>

    {#snippet fly()}
      <MenuItem checked={current === ""} onclick={() => act(() => onpreset(files, null))}>Par défaut ({globalLabel})</MenuItem>
      <MenuSeparator />
      {#each presets as p (p.id)}
        <MenuItem checked={current === p.id} onclick={() => act(() => onpreset(files, p.id))}>{p.label}</MenuItem>
      {/each}
      {#if editable < files.length}
        <MenuSeparator />
        <p class="grp-ctx-note">{files.length - editable} fichier{files.length - editable > 1 ? "s" : ""} non modifiable{files.length - editable > 1 ? "s" : ""} (en file, en cours ou terminé{files.length - editable > 1 ? "s" : ""}) : laissé{files.length - editable > 1 ? "s" : ""} tel{files.length - editable > 1 ? "s" : ""} quel{files.length - editable > 1 ? "s" : ""}.</p>
      {/if}
    {/snippet}
  </Menu>
{/if}

<style>
  .grp-ctx-note { margin: 0; padding: var(--sp-2) var(--sp-4); max-width: 240px; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
