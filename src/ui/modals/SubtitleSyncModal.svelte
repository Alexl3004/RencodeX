<!--
  SubtitleSyncModal — caler un sous-titre téléchargé (Phases 4-6 : aperçu image ou lecture vidéo).
  Sections : aperçu · liste des répliques · panneau de calage · affichage de l'aperçu · pied (langue, titre, drapeaux).
  - « Ajouter au fichier » réutilise le flux existant (`filesStore.addExternalSub`) avec le SRT en cache et le
    décalage en `offset_ms` ; une échelle (calage à deux points, cadence) n'y est pas exprimable → bouton désactivé.
  - « Enregistrer » : stub (Phase 7).
  - Aperçu : lecteur vidéo (direct, sinon proxy ffmpeg) ou image statique (Phases 5-6).
  Les réglages d'affichage et la position ne sont pas persistés.
-->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { Modal, Note, Segmented } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { Captions } from "@lucide/svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { defaultSubTitle } from "#lib/stores/files/externalSub";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { createSyncStore } from "#lib/subtitles/syncStore.svelte";
  import { createVideoStore } from "#lib/subtitles/videoStore.svelte";
  import { appLangFromOpenSubtitles } from "#lib/subtitles/syncModel";
  import CuePreview from "./subtitleSync/CuePreview.svelte";
  import VideoPlayer from "./subtitleSync/VideoPlayer.svelte";
  import CueList from "./subtitleSync/CueList.svelte";
  import SyncPanel from "./subtitleSync/SyncPanel.svelte";
  import DisplaySettings from "./subtitleSync/DisplaySettings.svelte";
  import SyncFooter from "./subtitleSync/SyncFooter.svelte";

  interface Props {
    file: AppFile;
    result: SubtitleSearchResult;
    /** Chemin du SRT déjà téléchargé (cache disque), s'il est connu. */
    srtPath: string | null;
    onclose: () => void;
  }
  let { file, result, srtPath, onclose }: Props = $props();

  const sync = createSyncStore();
  const video = createVideoStore();
  /** « Vidéo » : lecture directe ou proxy. « Image » : aperçu statique (repli, ou si l'on préfère). */
  let view = $state<"video" | "image">("video");

  const initialLang = appLangFromOpenSubtitles(result.language) ?? "fre";
  let lang = $state(initialLang);
  let forced = $state(result.foreign_parts_only);
  let sdh = $state(result.hearing_impaired);
  let title = $state(defaultSubTitle(initialLang, { forced: result.foreign_parts_only, sdh: result.hearing_impaired }));

  const alreadyAdded = $derived(!!sync.srtPath && file.external_subs?.some((s) => s.path === sync.srtPath));
  const addBlockedReason = $derived.by(() => {
    if (alreadyAdded) return "Ce sous-titre est déjà ajouté à cette vidéo.";
    if (sync.status === "ready" && sync.scale !== 1) {
      return "Une échelle (calage à deux points ou cadence) ne peut pas être ajoutée telle quelle : « Enregistrer » la prendra en charge à l'étape suivante.";
    }
    if (sync.status === "ready" && !sync.canAdd) return "Décalage hors plage : ±10 minutes au maximum.";
    return null;
  });

  onMount(() => void sync.open({ videoPath: file.path, fileId: result.file_id, knownPath: srtPath }));
  onDestroy(() => sync.close());

  /** Confirmation native avant d'abandonner un calage non enregistré. */
  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ?";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Caler le sous-titre", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }

  async function requestClose() {
    if (!sync.dirty || (await confirmDiscard())) onclose();
  }

  /** Coche la langue dans les sous-titres retenus de CE fichier (comme `ExternalSubModal`). */
  function activateLang(code: string) {
    const current = filesStore.fileSelSubs.get(file.path) ?? filesStore.selSubs;
    if (current.has(code)) return;
    filesStore.setFileLangSel(file.path, null, new Set([...current, code]));
  }

  function add() {
    if (!sync.canAdd || alreadyAdded || !sync.srtPath) return;
    filesStore.addExternalSub(file.path, {
      path: sync.srtPath,
      language: lang,
      title: title.trim(),
      codec: "subrip",
      offset_ms: sync.offsetMs,
    });
    activateLang(lang);
    onclose();
  }

  // Stub documenté : l'écriture disque est branchée en Phase 7.
  const save = () => notice.show("L'enregistrement disque arrive à l'étape suivante. Utilisez « Ajouter au fichier » en attendant.");
</script>

<Modal title="Caler le sous-titre" subtitle={file.filename} icon={Captions} width={760} onclose={() => void requestClose()}>
  {#if sync.status === "loading" || sync.status === "idle"}
    <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Chargement du sous-titre…</p>
  {:else if sync.status === "error"}
    <Note tone="warn">{sync.error}</Note>
  {:else}
    <div class="body">
      {#if !sync.utf8}
        <Note tone="warn">Le fichier n'est pas en UTF-8 : FFmpeg lit les sous-titres en UTF-8, les accents risquent d'être abîmés dans la sortie.</Note>
      {/if}
      <Segmented
        compact
        label="Type d'aperçu"
        value={view}
        onchange={(v) => (view = v)}
        options={[{ id: "video", label: "Vidéo" }, { id: "image", label: "Image" }]}
      />
      {#if view === "video"}
        <VideoPlayer {sync} {video} path={file.path} />
      {:else}
        <CuePreview {sync} />
      {/if}
      <CueList {sync} />
      <SyncPanel {sync} />
      <DisplaySettings {sync} />
    </div>
  {/if}

  {#snippet footer()}
    <SyncFooter
      bind:lang
      bind:title
      bind:forced
      bind:sdh
      canAdd={sync.canAdd && !alreadyAdded}
      {addBlockedReason}
      oncancel={() => void requestClose()}
      onadd={add}
      onsave={save}
    />
  {/snippet}
</Modal>

<style>
  .body { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }
  .state { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-subtext); }
</style>
