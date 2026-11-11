<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { explainError, summarizeFfmpegError } from "#lib/stores/encoding/errorExplain";
  import { Button, Modal } from "#components/base";
  import { CircleX, Copy, Check, RotateCcw } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  // ── Contenu ──────────────────────────────────────────────────────────────
  // Les retours chariot de la progression FFmpeg deviennent de vrais sauts de ligne.
  let raw = $derived((file.error_msg ?? "").replace(/\r\n?/g, "\n").trim());
  let summary = $derived(summarizeFfmpegError(raw));
  let explained = $derived(summary ? explainError(summary) : null);
  let canRetry = $derived(
    file.status === "error" && file.error_msg !== undefined && !encoder.encoding,
  );
  let copied = $state(false);

  async function copyError() {
    try {
      await navigator.clipboard.writeText(raw || summary);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement
    }
  }

  function retry() {
    onclose();
    encoder.retryFailed([file.path]);
  }

</script>

<Modal
  title="Erreur FFmpeg"
  subtitle={file.filename}
  icon={CircleX}
  tone="danger"
  {position}
  size="md"
  height={300}
  resizable={{ minWidth: 340, minHeight: 160 }}
  {onclose}
>
  {#if explained?.hint}
    <div class="cause">
      <strong>{explained.message}</strong>
      <span>→ {explained.hint}</span>
    </div>
  {/if}
  {#if raw}
    <pre class="err">{raw}</pre>
  {:else}
    <p class="state-msg">Aucun message FFmpeg n'a été capturé pour ce fichier.</p>
  {/if}

  {#snippet footer()}
    <span class="hint">Sortie stderr de FFmpeg</span>
    <div class="actions-right">
      <Button size="sm" onclick={copyError} disabled={!raw && !summary}>
        {#if copied}<Check class="ico" /> Copié{:else}<Copy class="ico" /> Copier{/if}
      </Button>
      <Button
        size="sm"
        variant="primary"
        onclick={retry}
        disabled={!canRetry}
        title={encoder.encoding ? "Indisponible pendant un encodage" : "Relancer l'encodage de ce fichier"}
      >
        <RotateCcw class="ico" /> Réessayer
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .state-msg { font-size: var(--fs-xs); color: var(--color-subtext); text-align: center; padding: var(--sp-5) 0; }

  .cause {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--color-danger);
    font-size: var(--fs-sm);
    line-height: 1.4;
  }

  .err {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--r-ctl);
    background: var(--color-layer-2);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-text);
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
    cursor: text;
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .hint {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .actions-right { display: flex; align-items: center; gap: 6px; }
</style>
