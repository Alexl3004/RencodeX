<!--
  CommandeTab — rubrique « Commande FFmpeg » d'Avancé : copier la commande ou l'enregistrer en script .bat (pas d'édition).
  Un fichier : la commande entière. Plusieurs : une ligne repliée par fichier ; « Tout copier » et le script réunissent les commandes,
  un fichier en erreur y est remplacé par « … — erreur ». Fichier en cours d'encodage : la commande réellement lancée.
  Source : encoder.previewFfmpegCommand (asynchrone) via #lib/inspector/commandModel.
-->
<script lang="ts">
  import { Check, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { liveCommand } from "#lib/inspector/liveModel";
  import { saveBatFile } from "#lib/inspector/batExport";
  import {
    batFilename, commandsToBatch, commandsToPlainText, exportAsBat, usableCommands, type CommandEntry,
  } from "#lib/inspector/commandModel";
  import DetailsFold from "./DetailsFold.svelte";

  let entries = $state<CommandEntry[]>([]);
  let loading = $state(false);
  let liveRunning = $state(false);
  let seq = 0;

  // Régénère quand les cibles changent OU quand les réglages effectifs d'une cible changent
  // (lecture de settingsFor dans l'effet = abonnement). L'onglet est aussi remonté à chaque retour
  // dessus, donc toujours frais à l'ouverture. `seq` écarte les réponses périmées.
  $effect(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    const files = inspector.targets.map((p) => byPath.get(p)).filter((f) => !!f);

    // Mono + en cours d'encodage : on montre la commande RÉELLEMENT lancée (événement « encode-command »),
    // pas un aperçu régénéré depuis des réglages qui ont pu changer depuis.
    const running = files.length === 1 ? liveCommand(files[0], encoder.currentCommand) : null;
    if (running) {
      seq++;
      entries = [{ path: files[0].path, file: files[0].filename, command: running, multiline: "", warning: null, error: null }];
      liveRunning = true;
      loading = false;
      return;
    }
    liveRunning = false;
    for (const f of files) void JSON.stringify(encoder.fileSettings(f));

    const mine = ++seq;
    loading = true;
    commandsToBatch(files, encoder.previewFfmpegCommand).then((res) => {
      if (mine !== seq) return;
      entries = res;
      loading = false;
    });
  });

  const multi = $derived(entries.length > 1);
  let usable = $derived(usableCommands(entries));

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  async function copyAll() {
    try {
      await navigator.clipboard.writeText(commandsToPlainText(entries));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement
    }
  }

  let exporting = $state(false);
  async function exportBat() {
    exporting = true;
    try {
      await saveBatFile(exportAsBat(entries), batFilename(entries));
    } finally {
      exporting = false;
    }
  }
</script>

{#snippet body(e: CommandEntry)}
  {#if e.error}
    <p class="cn cn--danger"><TriangleAlert class="ico-sm" aria-hidden="true" /> {e.error}</p>
  {:else}
    {#if e.warning}<p class="cn cn--warn"><TriangleAlert class="ico-sm" aria-hidden="true" /> {e.warning}</p>{/if}
    <pre class="code">{liveRunning ? e.command : (e.multiline || e.command)}</pre>
  {/if}
{/snippet}

{#if entries.length > 0}
  <div class="cbar">
    <Button size="md" variant="secondary" onclick={copyAll} disabled={loading || usable.length === 0}
      title={multi ? "Copier toutes les commandes" : "Copier la commande sur une seule ligne"}>
      {#if copied}<span class="swap-in"><Check class="ico" aria-hidden="true" /> Copié</span>{:else}{multi ? "Tout copier" : "Copier"}{/if}
    </Button>
    <Button size="md" variant="ghost" onclick={exportBat} disabled={loading || exporting || usable.length === 0}>Enregistrer un script .bat</Button>
  </div>
  {#if multi}
    {#each entries as e (e.path)}<DetailsFold title={e.file} aside={e.error ? "erreur" : undefined}>{@render body(e)}</DetailsFold>{/each}
  {:else}
    {#if liveRunning}<p class="cn">Encodage en cours : voici la commande lancée.</p>{/if}
    {@render body(entries[0])}
  {/if}
{/if}

<style>
  .cbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); padding: var(--sp-2) var(--sp-6) var(--sp-5); }
  .cbar :global(.btn) { font-weight: 400; }
  .cn { display: flex; align-items: flex-start; gap: var(--sp-3); margin: 0; padding: 0 var(--sp-6) var(--sp-4); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .cn--warn { color: var(--color-warning); }
  .cn--danger { color: var(--color-danger); }
  .code {
    margin: 0 var(--sp-6) var(--sp-5); padding: var(--sp-5); max-height: 24rem; overflow: auto; user-select: text;
    background: var(--color-field); border-radius: var(--r-ctl);
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-text);
    white-space: pre-wrap; word-break: break-word;
  }
</style>
