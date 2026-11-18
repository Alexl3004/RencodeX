<!--
  ExternalAudioPanel — Studio › Ajouter : pistes audio externes (doublage d'une autre version, commentaire…) écrites
  dans la sortie APRÈS les pistes audio de la source (`AppFile.external_audios`, appliquées par le Rust à l'encodage).
  « Ajouter une piste audio… » : fichier local analysé (`analyze_file`) pour lire son codec, sa langue et son titre.
  Par piste : langue, décalage (ms, positif = plus tard) et retrait. Copiée telle quelle si le conteneur l'accepte,
  sinon ré-encodée (AAC) ; toujours ré-encodée quand le fichier est coupé.
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { FileAudio, X } from "@lucide/svelte";
  import { Badge, Button, Field, Select } from "#components/base";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { LANG_ORDER, langName } from "#lib/stores/naming";
  import { langOptions } from "#lib/inspector/pisteCardModel";
  import type { AppFile, FileAnalysis } from "#lib/stores/types";

  let { file, editable = true }: { file: AppFile; editable?: boolean } = $props();

  const tracks = $derived(file.external_audios ?? []);
  const AUDIO_EXT = ["mka", "m4a", "aac", "ac3", "eac3", "dts", "thd", "flac", "mp3", "opus", "ogg", "wav", "mkv", "mp4"];
  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
  let busy = $state(false);

  async function add() {
    const dialog = await import("@tauri-apps/plugin-dialog");
    const picked = await dialog.open({ filters: [{ name: "Audio", extensions: AUDIO_EXT }], multiple: false });
    if (typeof picked !== "string") return;
    if (tracks.some((t) => t.path === picked)) { notice.show("Cette piste audio est déjà ajoutée."); return; }
    busy = true;
    try {
      const a = await invoke<FileAnalysis>("analyze_file", { path: picked });
      const s = a.streams.find((x) => x.codec_type === "audio");
      if (!s) { notice.show(`Aucune piste audio dans « ${baseName(picked)} ».`); return; }
      filesStore.addExternalAudio(file.path, {
        path: picked,
        language: s.language && s.language !== "und" ? s.language : "und",
        title: s.title?.trim() ?? "",
        codec: s.codec_name ?? "",
        offset_ms: 0,
      });
      notice.show(`Piste audio ajoutée : ${baseName(picked)}`);
    } catch (e) {
      notice.show(`Analyse impossible : ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busy = false;
    }
  }

  function setOffset(path: string, raw: string) {
    const ms = Math.round(Number(raw.replace(",", ".")));
    filesStore.updateExternalAudio(file.path, path, { offset_ms: Number.isFinite(ms) ? ms : 0 });
  }
</script>

<section class="ea" aria-label="Pistes audio externes">
  <div class="ea-head">
    <h3 class="ea-title">Pistes audio</h3>
    <span class="ea-count">{tracks.length === 0 ? "aucune ajoutée" : `${tracks.length} ajoutée${tracks.length > 1 ? "s" : ""}`}</span>
  </div>
  <Button size="sm" variant="secondary" disabled={!editable || busy} busy={busy}
    title={editable ? "Ajouter une piste audio externe (.mka, .m4a, .ac3, .flac…), écrite après celles du fichier" : "Fichier déjà traité ou en cours : ajout impossible"}
    onclick={() => void add()}>
    <FileAudio class="ico" aria-hidden="true" /> Ajouter une piste audio…
  </Button>
  {#if tracks.length > 0}
    <ul class="ea-list">
      {#each tracks as t (t.path)}
        <li class="ea-row">
          <div class="ea-line">
            <Badge tone="muted">{(t.codec || "?").toUpperCase()}</Badge>
            <span class="ea-name" title={t.path}>{t.title || baseName(t.path)}</span>
            <Button size="sm" variant="ghost" class="ea-x" disabled={!editable} aria-label="Retirer {baseName(t.path)}" title="Retirer cette piste audio"
              onclick={() => filesStore.removeExternalAudio(file.path, t.path)}>
              <X class="ico-sm" aria-hidden="true" />
            </Button>
          </div>
          <div class="ea-line">
            <Select size="sm" class="ea-lang" aria-label="Langue de {baseName(t.path)}" disabled={!editable}
              value={t.language || "und"}
              options={langOptions(LANG_ORDER, t.language || "und").map((c) => ({ value: c, label: langName(c) || c }))}
              onchange={(v) => filesStore.updateExternalAudio(file.path, t.path, { language: v })} />
            <Field size="sm" mono class="ea-off" aria-label="Décalage de {baseName(t.path)} en millisecondes" disabled={!editable}
              value={String(t.offset_ms ?? 0)} title="Décalage en ms (positif = plus tard)"
              onchange={(e) => setOffset(t.path, (e.currentTarget as HTMLInputElement).value)} />
            <span class="ea-unit">ms</span>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .ea { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .ea-head { display: flex; align-items: baseline; gap: var(--sp-3); }
  .ea-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .ea-count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ea-list { list-style: none; margin: 0; padding: 0; align-self: stretch; display: flex; flex-direction: column; gap: var(--sp-3); }
  .ea-row { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-1); }
  .ea-line { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .ea-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-text); }
  .ea-line :global(.ea-x) { padding: var(--sp-2); min-width: 0; }
  .ea-line :global(.ea-lang) { flex: 1 1 auto; min-width: 0; }
  .ea-line :global(.ea-off) { flex: 0 0 auto; width: 7ch; }
  .ea-unit { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
