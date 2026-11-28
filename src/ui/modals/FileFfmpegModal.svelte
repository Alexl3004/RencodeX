<!--
  FileFfmpegModal — fenêtre « Commande FFmpeg » d'un fichier (maquette L2-22) : fenêtre centrée, état « d'après les réglages
  actuels · préréglage X », bascule « Une option par ligne | Ligne unique », la commande, puis Régénérer · Enregistrer .bat ·
  Copier. La copie et le .bat prennent toujours la version sur une ligne (collable telle quelle).
-->
<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { Button, Modal, Segmented } from "#components/base";
  import { onMount } from "svelte";
  import { Terminal, Copy, Check, RefreshCw, Save, AlertTriangle } from "@lucide/svelte";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { saveBatFile } from "#lib/inspector/batExport";
  import { batFilename, exportAsBat, type CommandEntry } from "#lib/inspector/commandModel";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  // La position du clic n'est plus utilisée : la fenêtre est centrée (maquette).
  let { file, onclose }: Props = $props();

  // ── Chargement de la commande ────────────────────────────────────────────
  let loading = $state(true);
  let error = $state<string | null>(null);
  let command = $state("");
  let multiline = $state("");
  let warning = $state<string | null>(null);
  let showMultiline = $state(true);
  let copied = $state(false);
  let exporting = $state(false);

  async function load() {
    loading = true;
    error = null;
    try {
      const res = await encoder.previewFfmpegCommand(file);
      command = res.command;
      multiline = res.multiline;
      warning = res.warning;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  onMount(load);

  let displayed = $derived(showMultiline ? multiline : command);
  let heading = $derived(file.cleaned?.season_episode ? `Commande FFmpeg — ${file.cleaned.season_episode}` : "Commande FFmpeg");
  /** Préréglage effectif du fichier, même libellé que le Résumé. */
  let preset = $derived(filePresetCell(
    encoder.filePresetState(file),
    presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé",
    null,
  ).text);
  const VIEW_OPTIONS = [
    { id: "multi", label: "Une option par ligne" },
    { id: "single", label: "Ligne unique" },
  ] as const;

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement
    }
  }

  async function exportBat() {
    const entries: CommandEntry[] = [{ path: file.path, file: file.filename, command, multiline, warning, error: null }];
    exporting = true;
    try { await saveBatFile(exportAsBat(entries), batFilename(entries)); }
    finally { exporting = false; }
  }
</script>

<Modal title={heading} icon={Terminal} size="lg" width={680} height={480} dim resizable={{ minWidth: 420, minHeight: 240 }} {onclose}>
  <div class="cm">
    <div class="cm-top">
      <span class="cm-hint">D'après les réglages actuels · préréglage {preset}</span>
      <Segmented label="Présentation de la commande" options={VIEW_OPTIONS} value={showMultiline ? "multi" : "single"}
        onchange={(id) => (showMultiline = id === "multi")} />
    </div>
    {#if loading}
      <p class="state-msg">Génération de la commande…</p>
    {:else if error}
      <div class="notice notice--error"><AlertTriangle class="ico-sm shrink-0" /><span>{error}</span></div>
    {:else}
      {#if warning}
        <div class="notice notice--warn"><AlertTriangle class="ico-sm shrink-0" /><span>{warning}</span></div>
      {/if}
      <pre class="mono-block cmd" class:cmd--wrap={!showMultiline}>{displayed}</pre>
    {/if}
  </div>

  {#snippet footer()}
    <span class="flex-1"></span>
    <Button size="md" variant="ghost" onclick={load} title="Régénérer avec les réglages actuels">
      <RefreshCw class="ico" /> Régénérer
    </Button>
    <Button size="md" variant="ghost" onclick={exportBat} disabled={loading || !!error || exporting} title="Enregistrer un script .bat Windows">
      <Save class="ico" /> Enregistrer .bat
    </Button>
    <Button size="md" variant="secondary" onclick={copyCommand} disabled={loading || !!error} title="Copier la commande sur une seule ligne">
      {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Copier{/if}
    </Button>
  {/snippet}
</Modal>

<style>
  .cm { display: flex; flex-direction: column; gap: var(--sp-5); flex: 1; min-height: 0; }
  .cm-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .cm-hint { min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .state-msg { font-size: var(--fs-xs); color: var(--color-subtext); text-align: center; padding: var(--sp-5) 0; }
  /* Recette commune `.mono-block` (app.css) ; ici la hauteur, l'interligne et le retour à la ligne. */
  .cmd { white-space: pre-wrap; word-break: break-all; flex: 1; min-height: 0; overflow: auto; padding: var(--sp-5); border-radius: var(--r-card); line-height: 1.5; }
  .cmd--wrap { white-space: pre-wrap; word-break: break-all; }
  .notice { display: flex; align-items: flex-start; gap: var(--sp-3); font-size: var(--fs-xs); line-height: 1.4; }
  .notice--warn { color: var(--color-warning); }
  .notice--error { color: var(--color-danger); }
</style>
