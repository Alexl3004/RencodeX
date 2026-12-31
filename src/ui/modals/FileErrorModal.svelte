<!--
  FileErrorModal — détail d'un échec d'encodage (maquette L1-08), ouvert depuis l'état « Erreur » de la ligne ou le menu
  du fichier. Titre « Échec de l'encodage », la dernière erreur FFmpeg (bloc mono), l'explication et le conseil quand la
  cause est reconnue, puis Réessayer · Copier l'erreur (stderr complet) · Journal (le stderr complet y est replié).
  Le pourcentage et le temps atteints au moment de l'échec (« Échec à 41 % · 9 min 42 s ») ne sont pas transmis par
  l'encodeur : le titre reste générique.
-->
<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { explainAnalysisError, isUnreadable } from "#lib/stores/encoding/analysisError";
  import { explainError, summarizeFfmpegError } from "#lib/stores/encoding/errorExplain";
  import { Button, Modal } from "#components/base";
  import DetailsFold from "#components/inspector/DetailsFold.svelte";
  import { CircleX, Copy, Check, RotateCcw, SquareTerminal } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  // Les retours chariot de la progression FFmpeg deviennent de vrais sauts de ligne.
  let unreadable = $derived(isUnreadable(file));
  let raw = $derived((file.error_msg ?? file.analysis_error ?? "").replace(/\r\n?/g, "\n").trim());
  let summary = $derived(summarizeFfmpegError(raw));
  let explained = $derived(unreadable ? explainAnalysisError(raw, file.path) : summary ? explainError(summary) : null);
  let canRetry = $derived(unreadable || (file.status === "error" && !encoder.encoding));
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
    if (unreadable) void encoder.retryAnalysis([file.path]);
    else encoder.retryFailed([file.path]);
  }

  function openLog() {
    onclose();
    void windows.open({ id: "logs" });
  }
</script>

<Modal
  title={unreadable ? "Fichier illisible" : "Échec de l'encodage"}
  subtitle={file.filename}
  icon={CircleX}
  tone="danger"
  {position}
  size="md"
  {onclose}
>
  {#if explained && unreadable}
    <p class="lead">{explained.message}</p>
    <p class="cause">{explained.hint}</p>
    {#if summary}
      <DetailsFold title="Détail" aside="Message technique"><pre class="mono-block err">{summary}</pre></DetailsFold>
    {/if}
  {:else if summary}
    <pre class="mono-block err">{summary}</pre>
  {:else}
    <p class="state-msg">Aucun message FFmpeg n'a été capturé pour ce fichier.</p>
  {/if}
  {#if !unreadable && explained?.hint}
    <p class="cause">{explained.message} {explained.hint}</p>
  {/if}

  {#snippet footer()}
    <div class="actions">
      <Button size="sm" variant="primary" onclick={retry} disabled={!canRetry}
        title={unreadable ? "Relire ce fichier" : encoder.encoding ? "Indisponible pendant un encodage" : "Relancer l'encodage de ce fichier"}>
        <RotateCcw class="ico" /> {unreadable ? "Réessayer l'analyse" : "Réessayer"}
      </Button>
      <Button size="sm" variant="ghost" onclick={copyError} disabled={!raw && !summary} title="Copier la sortie FFmpeg complète">
        {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> Copier l'erreur{/if}
      </Button>
      <Button size="sm" variant="ghost" onclick={openLog} title="Ouvrir le journal (sortie FFmpeg complète)">
        <SquareTerminal class="ico" /> Journal
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .state-msg { font-size: var(--fs-xs); color: var(--color-subtext); text-align: center; padding: var(--sp-5) 0; }
  /* Recette commune `.mono-block` (app.css) ; ici seulement le retour à la ligne. */
  .err { white-space: pre-wrap; word-break: break-word; margin: 0; }
  .lead { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .cause { margin: var(--sp-4) 0 0; font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }
  .actions { display: flex; align-items: center; gap: var(--sp-3); }
</style>
