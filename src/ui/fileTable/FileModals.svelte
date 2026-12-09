<!--
  FileModals.svelte — fenêtres ouvertes sur un fichier de la file (FileTable) : Renommer, Commande FFmpeg, Erreur et
  « Appliquer aux fichiers de même structure ». Chacune a son propre état (fichier + position) ; le fichier est relu
  dans encoder.files pour rester à jour. La file les ouvre avec `show(kind, path, position)`.
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import FileRenameModal from "#components/modals/FileRenameModal.svelte";
  import FileFfmpegModal from "#components/modals/FileFfmpegModal.svelte";
  import FileErrorModal from "#components/modals/FileErrorModal.svelte";
  import SimilarApplyModal from "#components/modals/SimilarApplyModal.svelte";

  type Pos = { x: number; y: number };
  type FileModalKind = "rename" | "ffmpeg" | "error" | "similar";

  const byPath = (p: string | null) => (p ? (encoder.files.find((f) => f.path === p) ?? null) : null);

  let renamePath = $state<string | null>(null);
  let renamePosition = $state<Pos | null>(null);
  let renameFile = $derived(byPath(renamePath));
  function handleRename(n: string) {
    if (renamePath) encoder.renameFile(renamePath, n);
    renamePath = null;
  }

  let ffmpegPath = $state<string | null>(null);
  let ffmpegPosition = $state<Pos | null>(null);
  let ffmpegFile = $derived(byPath(ffmpegPath));

  let errorPath = $state<string | null>(null);
  let errorPosition = $state<Pos | null>(null);
  let errorFile = $derived(byPath(errorPath));

  // Aperçu « appliquer aux fichiers de même structure » (ouvert depuis le menu clic droit)
  let similarPath = $state<string | null>(null);
  let similarPosition = $state<Pos | null>(null);
  let similarFile = $derived(byPath(similarPath));

  /** Ouvre la fenêtre `kind` sur le fichier `path`, à la position donnée. */
  export function show(kind: FileModalKind, path: string, position: Pos) {
    if (kind === "rename") { renamePath = path; renamePosition = position; }
    else if (kind === "ffmpeg") { ffmpegPath = path; ffmpegPosition = position; }
    else if (kind === "error") { errorPath = path; errorPosition = position; }
    else { similarPath = path; similarPosition = position; }
  }
</script>

{#if ffmpegFile && ffmpegPosition}
  <FileFfmpegModal
    file={ffmpegFile}
    position={ffmpegPosition}
    onclose={() => { ffmpegPath = null; ffmpegPosition = null; }}
  />
{/if}

{#if errorFile && errorPosition}
  <FileErrorModal
    file={errorFile}
    position={errorPosition}
    onclose={() => { errorPath = null; errorPosition = null; }}
  />
{/if}

{#if similarFile && similarPosition}
  <SimilarApplyModal
    file={similarFile}
    position={similarPosition}
    onclose={() => { similarPath = null; similarPosition = null; }}
  />
{/if}

{#if renameFile && renamePosition}
  <FileRenameModal
    file={renameFile}
    position={renamePosition}
    onclose={() => { renamePath = null; renamePosition = null; }}
    onrename={handleRename}
  />
{/if}
