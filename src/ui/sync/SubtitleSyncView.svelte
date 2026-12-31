<!--
  SubtitleSyncView — sous-titre téléchargé (OpenSubtitles) ou choisi sur le disque, calé dans le Studio avant d'être ajouté
  au fichier. Affichage et réglages : SubtitleStage. Ici, l'ajout et l'enregistrement :
  - « Appliquer » demande la langue, le titre et la destination, puis ajoute le sous-titre (`attachSubtitle`) avec son
    décalage en `offset_ms`. Échelle ou répliques modifiées : le fichier en cache ne les contient pas, le sous-titre
    corrigé est d'abord enregistré à cette destination.
  - « Enregistrer seulement » (Ctrl+S) écrit le sous-titre calé sans l'ajouter.
  - Quitter le Studio garde le calage (`syncSessions`) ; « Annuler » l'abandonne.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Note } from "#components/base";
  import { attachSubtitle } from "#lib/subtitles/subtitleActions";
  import { invoke } from "@tauri-apps/api/core";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { revealPath } from "#lib/revealPath";
  import { appLangFromOpenSubtitles, buildSaveOptions } from "#lib/subtitles/syncModel";
  import { fileNameOf } from "#lib/subtitles/saveModel";
  import { defaultSubTitle, guessSubFile } from "#lib/stores/files/externalSub";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { dropSession, getSession, sessionKey } from "#lib/subtitles/syncSessions.svelte";
  import SubtitleFileForm from "./SubtitleFileForm.svelte";
  import SubtitleStage from "./SubtitleStage.svelte";

  interface Props {
    file: AppFile;
    /** Résultat OpenSubtitles ; `null` = sous-titre local choisi sur le disque (« Ajouter un sous-titre »). */
    result: SubtitleSearchResult | null;
    /** Chemin du SRT déjà téléchargé (cache disque), ou du fichier local choisi. */
    srtPath: string | null;
  }
  let { file, result, srtPath }: Props = $props();

  // Session conservée entre deux ouvertures (clé : vidéo + résultat). Le store vidéo, lui, est propre à l'ouverture.
  const key = untrack(() => sessionKey(file.path, result ? result.file_id : `local:${srtPath ?? ""}`));
  const session = untrack(() =>
    getSession(key, () => {
      const guess = !result && srtPath ? guessSubFile(srtPath) : null;
      const lang = (result ? appLangFromOpenSubtitles(result.language) : guess?.lang) ?? "fre";
      const forced = result ? result.foreign_parts_only : (guess?.forced ?? false);
      const sdh = result ? result.hearing_impaired : (guess?.sdh ?? false);
      return { lang, forced, sdh, title: defaultSubTitle(lang, { forced, sdh }), outputPath: "next-to-video", customDir: "" };
    }),
  );
  const sync = session.sync;
  const form = session.form;

  const alreadyAdded = $derived(!!sync.srtPath && file.external_subs?.some((s) => s.path === sync.srtPath));
  /** Échelle ou répliques modifiées : l'ajout passe par un SRT corrigé enregistré sur le disque. */
  const needsFile = $derived(sync.status === "ready" && (sync.scale !== 1 || sync.edited));
  const canAddNow = $derived(!alreadyAdded && (needsFile || sync.canAdd));
  const addBlockedReason = $derived.by(() => {
    if (alreadyAdded) return "Ce sous-titre est déjà ajouté à cette vidéo.";
    if (sync.status === "ready" && !needsFile && !sync.canAdd) return "Décalage hors plage : ±10 minutes au maximum.";
    return null;
  });
  let adding = $state(false);

  onMount(() => {
    // Session rouverte : le sous-titre est déjà chargé et calé, on ne le relit pas (un chargement interrompu reprend).
    if (sync.status !== "ready") void sync.open({ videoPath: file.path, fileId: result?.file_id ?? 0, knownPath: srtPath });
  });
  onDestroy(() => {
    session.resumeMs = sync.currentTimeMs > 0 ? sync.currentTimeMs : null;
    sync.close(); // débranche la lecture ; l'état (calage, position…) est conservé
  });

  const setOffset = (ms: number) => { const e = sync.setOffset(ms); if (e) notice.show(e); };

  async function add(): Promise<boolean> {
    if (!canAddNow || adding) return false;
    let entry: { path: string; codec: "ass" | "subrip"; offset_ms: number };
    if (needsFile) {
      adding = true;
      try {
        const options = buildSaveOptions({ lang: form.lang, title: form.title, forced: form.forced, sdh: form.sdh, outputPath: form.outputPath, customDir: form.customDir });
        const r = await sync.saveToDisk(options, { outputDir, outputName: file.output_name, confirmReplace });
        if (!r.ok) { notice.show(`Ajout impossible : ${r.error}`, { ms: 8000 }); return false; }
        entry = { path: r.path, codec: /\.ass$/i.test(r.path) ? "ass" : "subrip", offset_ms: 0 };
      } finally {
        adding = false;
      }
    } else {
      if (!sync.srtPath) return false;
      entry = { path: sync.srtPath, codec: /\.(ass|ssa)$/i.test(sync.srtPath) ? "ass" : "subrip", offset_ms: sync.offsetMs };
    }
    attachSubtitle(file.path, { ...entry, language: form.lang, title: form.title.trim(), ...(form.forced ? { forced: true } : {}) });
    dropSession(key); // consommé : le sous-titre est désormais une piste externe du fichier
    return true;
  }

  // ── Enregistrement disque ──────────────────────────────────────────────────────────────────────────
  const outputDir = $derived((settingsConfig.form.default_output_dir ?? "").trim());
  async function pickDir(): Promise<boolean> {
    try {
      const dir = await invoke<string | null>("choose_subtitle_dir");
      if (!dir) return false;
      form.customDir = dir;
      return true;
    } catch (e) {
      notice.show(`Dossier inaccessible : ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  async function confirmReplace(name: string): Promise<boolean> {
    const text = `Le fichier ${name} existe déjà. Remplacer ?`;
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Enregistrer le sous-titre", kind: "warning", okLabel: "Remplacer", cancelLabel: "Garder les deux" });
    } catch {
      return window.confirm(text);
    }
  }
  async function save() {
    if (sync.status !== "ready" || sync.saveState.state === "saving") return;
    const options = buildSaveOptions({ lang: form.lang, title: form.title, forced: form.forced, sdh: form.sdh, outputPath: form.outputPath, customDir: form.customDir });
    const r = await sync.saveToDisk(options, { outputDir, outputName: file.output_name, confirmReplace });
    if (r.ok) {
      notice.show(`Sous-titre enregistré : ${fileNameOf(r.path)}`, { action: { label: "Afficher dans l'Explorateur", run: () => void revealPath(r.path) } });
    } else {
      notice.show(`Enregistrement impossible : ${r.error}`, { ms: 8000 });
    }
  }

  const ready = $derived(sync.status === "ready");
  const note = $derived(sync.status === "error" ? sync.error
    : ready && !sync.utf8 ? "Ce fichier n'est pas en UTF-8 : vérifiez les accents dans la liste." : null);
</script>

<SubtitleStage {file} {sync} token={key} {ready} delayMs={sync.offsetMs} savedMs={0} onset={setOffset} resumeMs={session.resumeMs}
  decl={{
    label: "Sous-titre à ajouter", loading: sync.status === "loading" || sync.status === "idle", note,
    dirty: ready && !alreadyAdded, apply: add, discard: () => dropSession(key), save: () => void save(),
    form: { title: "Ajouter ce sous-titre au fichier", action: "Ajouter et appliquer", blocked: addBlockedReason, body: form_ },
  }} />

{#snippet form_()}
  {#if needsFile}<Note tone="info">Le sous-titre a été modifié : il est d'abord enregistré ({sync.styled ? ".ass" : ".srt"}) à cette destination, puis ajouté.</Note>{/if}
  <SubtitleFileForm bind:lang={form.lang} bind:title={form.title} bind:forced={form.forced} bind:sdh={form.sdh} bind:outputPath={form.outputPath} customDir={form.customDir} {outputDir} onpickdir={pickDir} />
{/snippet}
