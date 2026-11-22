<!--
  WorkContextMenu — clic droit (ou Maj+F10 / touche Menu) sur une œuvre de la colonne de vues (QueueViews).
  Afficher l'œuvre dans la file, sélectionner ses fichiers prêts, changer le type ou le préréglage de toute l'œuvre,
  copier les chemins, révéler le dossier, retirer l'œuvre (annulable avec Ctrl+Z).
  Présentation seulement : préréglage, sélection, retrait et affichage sont les fonctions de FileTable passées en prop
  (mêmes que GroupContextMenu) ; le type passe par `encoder.setContentKind` + `setAnimation`, comme le sélecteur
  « Type » de l'inspecteur (InspectorSummary), avec les mêmes garde-fous (`canSetContentKind`).
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Eye, ListChecks, Clapperboard, SlidersHorizontal, Copy, FolderSearch, Trash2 } from "@lucide/svelte";
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { formatSize } from "#lib/utils";
  import { filesOfWork, type WorkView } from "#lib/fileTable/queueViewsModel";
  import { detectProfileKey, isProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import type { AppFile } from "#lib/stores/types";
  import "./fileContext/fileContextMenu.css";

  type Props = {
    menu: { x: number; y: number; work: WorkView } | null;
    onclose: () => void;
    onreveal: (w: WorkView) => void;
    /** Remplace la sélection par ces fichiers (prêts). */
    onselect: (paths: string[]) => void;
    /** Préréglages proposés, id commun (`""` = par défaut, `null` = mixte), libellé du préréglage global. */
    presets: readonly { id: string; label: string }[];
    currentPreset: (files: readonly AppFile[]) => string | null;
    globalLabel: string;
    editableCount: (files: readonly AppFile[]) => number;
    onpreset: (files: readonly AppFile[], id: string | null) => void;
    ondelete: (paths: string[]) => void;
  };

  let { menu, onclose, onreveal, onselect, presets, currentPreset, globalLabel, editableCount, onpreset, ondelete }: Props = $props();

  // Deux sous-menus : `bind:sub` pour que le survol (géré par Menu) dise lequel est ouvert.
  let sub = $state<string | null>(null);
  $effect(() => { void menu; sub = null; });

  const files = $derived(menu ? filesOfWork(encoder.files, menu.work) : []);
  const ready = $derived(files.filter((f) => f.status === "ready"));
  const sizeMb = $derived(files.reduce((n, f) => n + (f.size_mb || 0), 0));
  const busyReason = $derived(encoder.encoding ? "Indisponible pendant un encodage" : undefined);

  // ── Préréglage (mêmes garde-fous que l'en-tête de groupe) ──
  const editable = $derived(menu ? editableCount(files) : 0);
  const current = $derived(menu ? currentPreset(files) : null);
  const presetReason = $derived(busyReason ?? (editable === 0 ? "Aucun fichier modifiable : en file, en cours ou terminé" : undefined));

  // ── Type (même écriture que le sélecteur « Type » de l'inspecteur) ──
  const AUTO = "auto";
  const hasKindOverride = (f: AppFile) => !!f.content_kind_override || typeof f.animation_override === "boolean";
  const kindEditable = $derived(files.filter((f) => encoder.canSetContentKind(f)));
  const kindValue = $derived.by(() => {
    const values = new Set(files.map((f) => (hasKindOverride(f) ? detectProfileKey(f) : AUTO)));
    return values.size === 1 ? [...values][0] : null;
  });
  const kindReason = $derived(busyReason ?? (kindEditable.length === 0 ? "Aucun fichier modifiable" : undefined));
  const kindOptions = profileSelectOptions();
  function setKind(v: string) {
    onclose();
    if (encoder.encoding || kindEditable.length === 0) return;
    const paths = kindEditable.map((f) => f.path);
    if (v === AUTO) {
      encoder.setContentKind(paths, null);
      encoder.setAnimation(paths, null);
      encoder.log("Détection automatique du type rétablie", "success");
    } else if (isProfileKey(v)) {
      const o = overridesFromProfileKey(v);
      encoder.setContentKind(paths, o.content_kind_override);
      encoder.setAnimation(paths, o.animation_override);
      encoder.log(`Type de média « ${PROFILE_LABELS[v]} » appliqué à ${paths.length} fichier${paths.length > 1 ? "s" : ""}`, "success");
    } else return;
    rowFlash.mark(paths);
  }

  const deleteReason = $derived(busyReason ?? (encoder.extractingSubs ? "Indisponible pendant une extraction" : undefined));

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

{#if menu && files.length > 0}
  {@const w = menu.work}
  <Menu x={menu.x} y={menu.y} {onclose} bind:sub flyLabel={sub === "kind" ? "Type de l'œuvre" : "Préréglage de l'œuvre"} label="Œuvre {w.title}" class="ctx-menu work-ctx">
    <div class="ctx-filename"><span class="truncate" title={w.title}>{w.title}</span></div>
    <div class="ctx-detect-info">
      {[`${files.length} fichier${files.length > 1 ? "s" : ""}`, sizeMb > 0 ? formatSize(sizeMb) : ""].filter(Boolean).join(" · ")}
    </div>
    <MenuSeparator />

    <MenuItem onclick={() => act(() => onreveal(w))}>
      <Eye class="ico-sm shrink-0" /> Afficher dans la file
    </MenuItem>
    <MenuItem disabled={ready.length === 0} note={ready.length === 0 ? "Aucun fichier prêt" : undefined} title="Sélectionne les fichiers prêts de l'œuvre (remplace la sélection)"
      onclick={() => act(() => onselect(ready.map((f) => f.path)))}>
      <ListChecks class="ico-sm shrink-0" /> Sélectionner les fichiers prêts{ready.length > 0 ? ` (${ready.length})` : ""}
    </MenuItem>

    <MenuSeparator />

    <MenuItem sub="kind" expanded={sub === "kind"} disabled={!!kindReason} note={kindReason}
      value={kindValue === null ? "Mixte" : kindValue === AUTO ? "Auto" : isProfileKey(kindValue) ? PROFILE_LABELS[kindValue] : undefined}
      onclick={() => (sub = "kind")}>
      <Clapperboard class="ico-sm shrink-0" /> Type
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
      <Trash2 class="ico-sm shrink-0" /> Retirer l'œuvre ({files.length})
    </MenuItem>

    {#snippet fly()}
      {#if sub === "kind"}
        <MenuItem checked={kindValue === AUTO} onclick={() => setKind(AUTO)}>Automatique (détecté)</MenuItem>
        <MenuSeparator />
        {#each kindOptions as o (o.value)}
          <MenuItem checked={kindValue === o.value} onclick={() => setKind(o.value)}>{o.label}</MenuItem>
        {/each}
        {#if kindEditable.length < files.length}
          <MenuSeparator />
          <p class="work-ctx-note">{files.length - kindEditable.length} fichier{files.length - kindEditable.length > 1 ? "s" : ""} non modifiable{files.length - kindEditable.length > 1 ? "s" : ""} : laissé{files.length - kindEditable.length > 1 ? "s" : ""} tel{files.length - kindEditable.length > 1 ? "s" : ""} quel{files.length - kindEditable.length > 1 ? "s" : ""}.</p>
        {/if}
      {:else}
        <MenuItem checked={current === ""} onclick={() => act(() => onpreset(files, null))}>Par défaut ({globalLabel})</MenuItem>
        <MenuSeparator />
        {#each presets as p (p.id)}
          <MenuItem checked={current === p.id} onclick={() => act(() => onpreset(files, p.id))}>{p.label}</MenuItem>
        {/each}
        {#if editable < files.length}
          <MenuSeparator />
          <p class="work-ctx-note">{files.length - editable} fichier{files.length - editable > 1 ? "s" : ""} non modifiable{files.length - editable > 1 ? "s" : ""} (en file, en cours ou terminé{files.length - editable > 1 ? "s" : ""}) : laissé{files.length - editable > 1 ? "s" : ""} tel{files.length - editable > 1 ? "s" : ""} quel{files.length - editable > 1 ? "s" : ""}.</p>
        {/if}
      {/if}
    {/snippet}
  </Menu>
{/if}

<style>
  .work-ctx-note { margin: 0; padding: var(--sp-2) var(--sp-4); max-width: 240px; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
