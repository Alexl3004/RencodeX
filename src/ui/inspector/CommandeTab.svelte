<!--
  CommandeTab — onglet « Commande » de l'inspecteur.
  v1 : COPIER + EXPORTER .bat uniquement (pas d'édition). Mono : une commande ; multi : à plat, nom du
  fichier source au-dessus de chaque commande, « Tout copier » / « Tout exporter .bat ».
  Source : encoder.previewFfmpegCommand (asynchrone, commande Tauri existante) via commandModel.
  Multi (C2) : « Tout copier » = blocs « # nom » + commande ; « Tout exporter .bat » = REM + commande ;
  un fichier en erreur y est remplacé par « … — erreur » (voir commandModel).
  Affichage multi-ligne (une option par ligne) ; la copie et le .bat utilisent la version une ligne.
-->
<script lang="ts">
  import { Check, Copy, Download, TriangleAlert } from "@lucide/svelte";
  import { Button } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import { saveBatFile } from "$lib/inspector/batExport";
  import {
    batFilename, commandsToBatch, commandsToPlainText, exportAsBat, usableCommands, type CommandEntry,
  } from "$lib/inspector/commandModel";

  let entries = $state<CommandEntry[]>([]);
  let loading = $state(false);
  let seq = 0;

  // Régénère quand les cibles changent OU quand les réglages effectifs d'une cible changent
  // (lecture de settingsFor dans l'effet = abonnement). L'onglet est aussi remonté à chaque retour
  // dessus, donc toujours frais à l'ouverture. `seq` écarte les réponses périmées.
  $effect(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    const files = inspector.targets.map((p) => byPath.get(p)).filter((f) => !!f);
    for (const f of files) void JSON.stringify(encoder.settingsFor(f.preset_id));

    const mine = ++seq;
    loading = true;
    commandsToBatch(files, encoder.previewFfmpegCommand).then((res) => {
      if (mine !== seq) return;
      entries = res;
      loading = false;
    });
  });

  let multi = $derived(entries.length > 1);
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

{#snippet block(e: CommandEntry)}
  {#if e.error && multi}
    <!-- Multi : nom (au-dessus) + message court discret, pas de bloc commande. -->
    <p class="m-0 text-subtext text-meta italic">{e.error.split("\n")[0]}</p>
  {:else if e.error}
    <p class="flex items-start gap-1 text-meta text-danger"><TriangleAlert class="w-3 h-3 shrink-0" /> {e.error}</p>
  {:else}
    {#if e.warning}
      <p class="flex items-start gap-1 text-meta text-warning"><TriangleAlert class="w-3 h-3 shrink-0" /> {e.warning}</p>
    {/if}
    <pre class="m-0 overflow-x-auto whitespace-pre rounded-ctl border border-border bg-field p-2 font-mono text-meta text-text select-text">{e.multiline || e.command}</pre>
  {/if}
{/snippet}

{#if entries.length > 0}
  <div class="flex flex-col gap-2 p-3">
    <div class="flex items-center justify-end gap-2">
      <Button size="sm" variant="secondary" onclick={copyAll} disabled={loading || usable.length === 0}
        title={multi ? "Copier toutes les commandes (une par ligne)" : "Copier la commande sur une seule ligne"}>
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> {multi ? "Tout copier" : "Copier"}{/if}
      </Button>
      <Button size="sm" variant="secondary" onclick={exportBat} disabled={loading || exporting || usable.length === 0}
        title="Enregistrer un script .bat Windows">
        <Download class="w-3 h-3" /> {multi ? "Tout exporter .bat" : "Exporter .bat"}
      </Button>
    </div>

    {#each entries as e (e.path)}
      <div class="flex flex-col gap-1">
        {#if multi}
          <span class="truncate text-subtext text-meta" title={e.path}>{e.file}</span>
        {/if}
        {@render block(e)}
      </div>
    {/each}
  </div>
{/if}
