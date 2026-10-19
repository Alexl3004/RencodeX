<script lang="ts">
  import type { AppFile } from "$lib/stores/types";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { Button, Modal } from "$components/base";
  import { onMount } from "svelte";
  import {
    Terminal,
    Copy,
    Check,
    RefreshCw,
    WrapText,
    AlertTriangle,
  } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  // ── Chargement de la commande ────────────────────────────────────────────
  let loading = $state(true);
  let error = $state<string | null>(null);
  let command = $state("");
  let multiline = $state("");
  let warning = $state<string | null>(null);
  let showMultiline = $state(true);
  let copied = $state(false);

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

  async function copyCommand() {
    try {
      // On copie toujours la version sur une seule ligne (collable telle quelle).
      await navigator.clipboard.writeText(command);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement
    }
  }

</script>

<Modal
  title="Commande FFmpeg"
  subtitle={file.filename}
  icon={Terminal}
  {position}
  width={480}
  height={300}
  resizable={{ minWidth: 340, minHeight: 160 }}
  {onclose}
>
  {#if loading}
    <p class="state-msg">Génération de la commande…</p>
  {:else if error}
    <div class="notice notice--error">
      <AlertTriangle class="w-3.5 h-3.5 shrink-0" />
      <span>{error}</span>
    </div>
  {:else}
    {#if warning}
      <div class="notice notice--warn">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" />
        <span>{warning}</span>
      </div>
    {/if}
    <pre class="cmd" class:cmd--wrap={!showMultiline}>{displayed}</pre>
  {/if}

  {#snippet footer()}
    <span class="hint">D'après les réglages actuels</span>
    <div class="actions-right">
      <Button
        size="sm"
        variant={showMultiline ? "secondary" : "default"}
        onclick={() => (showMultiline = !showMultiline)}
        title="Une option par ligne / ligne unique"
        aria-pressed={showMultiline}
      >
        <WrapText class="w-3 h-3" /> Multi-ligne
      </Button>
      <Button size="sm" onclick={load} title="Régénérer avec les réglages actuels">
        <RefreshCw class="w-3 h-3" /> Actualiser
      </Button>
      <Button
        size="sm"
        variant="primary"
        onclick={copyCommand}
        disabled={loading || !!error}
        title="Copier la commande sur une seule ligne"
      >
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .state-msg {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    opacity: 0.7;
    text-align: center;
    padding: 12px 0;
  }

  .cmd {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-text);
    white-space: pre;
    user-select: text;
    cursor: text;
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .cmd--wrap {
    white-space: pre-wrap;
    word-break: break-all;
  }

  .notice {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.4;
  }

  .notice--warn {
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 30%, transparent);
    color: var(--color-warning);
  }

  .notice--error {
    background: color-mix(in srgb, var(--color-danger) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-danger) 30%, transparent);
    color: var(--color-danger);
  }

  .hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    opacity: 0.7;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .actions-right { display: flex; align-items: center; gap: 6px; }
</style>