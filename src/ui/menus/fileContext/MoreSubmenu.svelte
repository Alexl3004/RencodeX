<script lang="ts">
  import ShortcutKbd from "$components/ShortcutKbd.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import type { AppFile } from "$lib/stores/types";
  import {
    Terminal, ListOrdered, FilePlus2, FileDown, RefreshCw, ArrowUpToLine, ArrowDownToLine,
  } from "@lucide/svelte";
  import { ring2 } from "ldrs";
  ring2.register();

  type Props = {
    menu: { x: number; y: number; file: AppFile };
    isBatchMode: boolean;
    onclose: () => void;
    onffmpeg: (file: AppFile, x: number, y: number) => void;
    ontracks: (file: AppFile) => void;
    onaddsub: (file: AppFile, subPath: string) => void;
    onmovefirst: (file: AppFile) => void;
    onmovelast: (file: AppFile) => void;
    canMoveFirst: (file: AppFile) => boolean;
    canMoveLast: (file: AppFile) => boolean;
  };

  let {
    menu, isBatchMode, onclose, onffmpeg, ontracks, onaddsub,
    onmovefirst, onmovelast, canMoveFirst, canMoveLast,
  }: Props = $props();

  async function addSub(file: AppFile) {
    onclose();
    const dialog = await import("@tauri-apps/plugin-dialog");
    const selected = await dialog.open({
      filters: [{ name: "Sous-titres", extensions: ["srt", "ass"] }],
      multiple: false,
    });
    // L'ajout lui-même se fait dans la fenêtre de vérification (langue, titre, décalage).
    if (selected && typeof selected === "string") onaddsub(file, selected);
  }

  /**
   * Fichiers visés par l'extraction : la sélection multiple (mode extraction, sinon
   * sélection d'encodage) si le fichier cliqué en fait partie, sinon lui seul.
   * Seuls les fichiers avec des sous-titres intégrés sont retenus.
   */
  let extractTargets = $derived.by<AppFile[]>(() => {
    const path = menu.file.path;
    const ext = encoder.selectedForExtraction;
    const enc = encoder.selectedForEncoding;
    let paths: Set<string> | null = null;
    if (ext.size > 1 && ext.has(path)) paths = ext;
    else if (enc.size > 1 && enc.has(path)) paths = enc;
    const list = paths ? encoder.files.filter((f) => paths!.has(f.path)) : [menu.file];
    return list.filter((f) => f.sub_langs.length > 0);
  });

  function extractSubs() {
    const paths = extractTargets.map((f) => f.path);
    if (paths.length === 0) return;
    onclose();
    // Ouvre le drawer d'extraction pour ces fichiers (plan + options) ;
    // si une extraction tourne déjà, le drawer s'ouvre simplement sur sa progression.
    void extraction.openFor(paths);
  }

  async function recomputeNames() {
    // Multi-sélection : même logique que « Changer les pistes »
    const targets = isBatchMode ? [...encoder.selectedForEncoding] : [menu.file.path];
    onclose();
    const { total, changed } = await encoder.recomputeNames(targets);
    if (total === 0) {
      encoder.log("Recalcul des noms : aucun fichier éligible", "warn");
    } else {
      encoder.log(
        `Noms recalculés : ${changed} modifié${changed > 1 ? "s" : ""} sur ${total} fichier${total > 1 ? "s" : ""}`,
        changed > 0 ? "success" : "info",
      );
    }
  }
</script>

<!-- Commande FFmpeg -->
<button
  type="button"
  class="ctx-item"
  role="menuitem"
  tabindex="-1"
  disabled={["pending", "analysing", "error"].includes(menu.file.status)}
  title="Affiche la commande FFmpeg correspondant aux réglages actuels"
  onclick={() => { onffmpeg(menu.file, menu.x, menu.y + 8); onclose(); }}
>
  <Terminal class="w-3.5 h-3.5 shrink-0" />
  Commande FFmpeg
  <ShortcutKbd id="file-ffmpeg" />
</button>

<!-- Pistes : ordre, titres, drapeaux défaut / forcé (correction manuelle, par fichier).
     Masqué dès que le fichier n'est plus prêt : il n'y a plus rien à y régler. -->
{#if menu.file.status === "ready" && menu.file.streams?.length}
  <button
    type="button"
    class="ctx-item"
    role="menuitem"
    tabindex="-1"
    title="Réordonner les pistes, corriger les titres, basculer « défaut » et « forcé » pour ce fichier"
    onclick={() => { ontracks(menu.file); onclose(); }}
  >
    <ListOrdered class="w-3.5 h-3.5 shrink-0" />
    Organiser les pistes…
  </button>
{/if}


  <div class="ctx-sep"></div>

<!-- ── Ajouter un sous-titre externe (.srt / .ass) ── -->
<button
  type="button"
  class="ctx-item"
  role="menuitem"
  tabindex="-1"
  disabled={encoder.encoding || isBatchMode}
  title={encoder.encoding
    ? "Indisponible pendant un encodage"
    : isBatchMode
      ? "Disponible pour un seul fichier à la fois (désélectionnez les autres)"
      : "Ajouter un fichier .srt / .ass à ce fichier"}
  onclick={() => addSub(menu.file)}
>
  <FilePlus2 class="w-3.5 h-3.5 shrink-0" />
  Ajouter un sous-titre…
  {#if menu.file.external_subs?.length > 0}
    <span class="ctx-ext-sub-count" title="Sous-titres externes ajoutés">{menu.file.external_subs.length}</span>
  {/if}
</button>

<!-- ── Extraire les sous-titres ── -->
{#if menu.file.sub_langs.length > 0 && !encoder.encoding}
  <button
    type="button"
    class="ctx-item"
    role="menuitem"
    tabindex="-1"
    onclick={extractSubs}
  >
    {#if encoder.extractingSubs}
      <l-ring-2 size="14" stroke="2" color="var(--color-accent)" speed="0.8"></l-ring-2>
    {:else}
      <FileDown class="w-3.5 h-3.5 shrink-0" />
    {/if}
    {encoder.extractingSubs
      ? "Extraction en cours…"
      : extractTargets.length > 1
        ? `Extraire les sous-titres (${extractTargets.length} fichiers)…`
        : "Extraire les sous-titres…"}
    <ShortcutKbd id="extract-subs" />
    <span class="ctx-extract-fmt">{encoder.subExtractFormat.toUpperCase()}</span>
  </button>
{/if}


  <div class="ctx-sep"></div>

<!-- Recalculer le nom (re-nettoyage avec les groupes actuels) -->
<button
  type="button"
  class="ctx-item"
  role="menuitem"
  tabindex="-1"
  disabled={!isBatchMode && !menu.file.cleaned}
  title="Relance le nettoyage du nom d'origine avec les groupes de release actuels"
  onclick={recomputeNames}
>
  <RefreshCw class="w-3.5 h-3.5 shrink-0" />
  Recalculer {isBatchMode ? `les noms (${encoder.selectedForEncoding.size})` : "le nom"}
</button>

<!-- Ordre de la file : les deux actions côte à côte pour gagner une ligne -->
<div class="ctx-row">
  <button
    type="button"
    class="ctx-item"
    role="menuitem"
    tabindex="-1"
    disabled={!canMoveFirst(menu.file)}
    title="Mettre ce fichier en premier dans la file"
    onclick={() => { onmovefirst(menu.file); onclose(); }}
  >
    <ArrowUpToLine class="w-3.5 h-3.5 shrink-0" />
    En premier
  </button>
  <button
    type="button"
    class="ctx-item"
    role="menuitem"
    tabindex="-1"
    disabled={!canMoveLast(menu.file)}
    title="Mettre ce fichier en dernier dans la file"
    onclick={() => { onmovelast(menu.file); onclose(); }}
  >
    <ArrowDownToLine class="w-3.5 h-3.5 shrink-0" />
    En dernier
  </button>
</div>

