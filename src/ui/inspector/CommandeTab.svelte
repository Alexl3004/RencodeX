<!--
  CommandeTab — onglet « Commande » de l'inspecteur.
  v1 : COPIER + EXPORTER .bat uniquement (pas d'édition). Mono : une commande ; multi : à plat, nom du
  fichier source au-dessus de chaque commande, « Tout copier » / « Tout exporter .bat ».
  Source : encoder.previewFfmpegCommand (asynchrone, commande Tauri existante) via commandModel.
  Multi (C2) : « Tout copier » = blocs « # nom » + commande ; « Tout exporter .bat » = REM + commande ;
  un fichier en erreur y est remplacé par « … — erreur » (voir commandModel).
  Affichage : par fichier, une section repliable « Commande » découpée en familles (Entrée, Mappage, Vidéo,
  Audio, Sous-titres, Métadonnées, Sortie), chacune repliable. La copie et le .bat utilisent la version une ligne.
-->
<script lang="ts">
  import { Check, Copy, Download, TriangleAlert } from "@lucide/svelte";
  import { Button, Note } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { liveCommand } from "#lib/inspector/liveModel";
  import { saveBatFile } from "#lib/inspector/batExport";
  import {
    COMMAND_SECTION_TITLES, batFilename, commandSections, commandsToBatch, commandsToPlainText, exportAsBat, usableCommands, type CommandEntry,
  } from "#lib/inspector/commandModel";
  import CommandeSection from "./CommandeSection.svelte";
  import VerdictStrip, { type VerdictItem } from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";

  // `ghost` : aucune cible → même structure que le mono (verdict, commande, actions, détail replié), valeurs « — », sans génération de commande.
  let { ghost = false }: { ghost?: boolean } = $props();

  let entries = $state<CommandEntry[]>([]);
  let loading = $state(false);
  let liveRunning = $state(false);
  let seq = 0;

  // Régénère quand les cibles changent OU quand les réglages effectifs d'une cible changent
  // (lecture de settingsFor dans l'effet = abonnement). L'onglet est aussi remonté à chaque retour
  // dessus, donc toujours frais à l'ouverture. `seq` écarte les réponses périmées.
  $effect(() => {
    if (ghost) return;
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

  // Sections repliées : mémorisées par clé (« chemin » pour un fichier, « chemin|famille » pour une famille).
  // Défaut : fichiers dépliés si ≤ 3, familles dépliées.
  let toggled = $state<Set<string>>(new Set());
  let lastKey = "";
  $effect(() => {
    const k = inspector.targets.join("\u0000");
    if (k === lastKey) return;
    lastKey = k;
    toggled = new Set();
  });
  const fileOpenByDefault = $derived(entries.length <= 3);
  const fileOpen = (path: string) => fileOpenByDefault !== toggled.has(path);
  const famOpen = (key: string) => !toggled.has(key);
  function flip(key: string) {
    const next = new Set(toggled);
    if (!next.delete(key)) next.add(key);
    toggled = next;
  }
  let usable = $derived(usableCommands(entries));

  // Mono (un seul fichier) : commande complète en carte, familles repliées. Multi / fantôme : vue d'origine.
  const monoEntry = $derived(entries.length === 1 ? entries[0] : null);
  const monoSecs = $derived(monoEntry && !monoEntry.error && !liveRunning ? commandSections(monoEntry.multiline || monoEntry.command) : []);
  const monoVerdict = $derived.by<VerdictItem[]>(() => {
    const items: VerdictItem[] = [{
      label: "Origine",
      value: liveRunning ? "Lancée" : "Aperçu",
      title: liveRunning ? "Copie fidèle de la commande réellement lancée" : "Générée à partir des réglages actuels",
    }];
    if (!liveRunning) {
      items.push({ label: "Familles", value: String(monoSecs.length) });
      items.push({ label: "Lignes", value: String(monoSecs.reduce((n, sec) => n + sec.lines.length, 0)) });
    }
    return items;
  });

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
  {#if e.error}
    <p class="flex items-start gap-1 text-meta text-danger"><TriangleAlert class="w-3 h-3 shrink-0" /> {e.error}</p>
  {:else}
    {#if e.warning}
      <p class="mb-2 flex items-start gap-1 text-meta text-warning"><TriangleAlert class="w-3 h-3 shrink-0" /> {e.warning}</p>
    {/if}
    {#if liveRunning}
      <div class="live-note"><Note>Commande en cours d'exécution (copie fidèle de ce qui a été lancé).</Note></div>
      <pre class="code live-code">{e.command}</pre>
    {/if}
    {#each liveRunning ? [] : commandSections(e.multiline || e.command) as sec (sec.id)}
      {@const key = `${e.path}|${sec.id}`}
      <div class="fam">
        <CommandeSection title={sec.label} count={sec.lines.length} open={famOpen(key)} onToggle={() => flip(key)}>
          <pre class="code">{sec.lines.join("\n")}</pre>
        </CommandeSection>
      </div>
    {/each}
  {/if}
{/snippet}

{#if monoEntry}
  {@const e = monoEntry}
  <!-- 1. Verdict -->
  <VerdictStrip items={monoVerdict} />
  <!-- 2. Contenu : la commande complète -->
  {#if e.error}
    <div class="cnote cnote--danger"><TriangleAlert class="w-3 h-3 shrink-0" /> {e.error}</div>
  {:else}
    <pre class="code ccard select-text">{liveRunning ? e.command : (e.multiline || e.command)}</pre>
    <!-- 3. États -->
    {#if e.warning}<div class="cnote cnote--warn"><TriangleAlert class="w-3 h-3 shrink-0" /> {e.warning}</div>{/if}
    {#if liveRunning}<div class="cnote">Commande en cours d'exécution (copie fidèle de ce qui a été lancé).</div>{/if}
  {/if}
  <!-- 4. Actions -->
  <div class="cact">
    <Button size="sm" variant="secondary" onclick={copyAll} disabled={loading || usable.length === 0}
      title="Copier la commande sur une seule ligne">
      {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
    </Button>
    <Button size="sm" variant="secondary" onclick={exportBat} disabled={loading || exporting || usable.length === 0}
      title="Enregistrer un script .bat Windows">
      <Download class="w-3 h-3" /> Exporter .bat
    </Button>
  </div>
  <!-- 5. Détail par famille, replié -->
  {#if monoSecs.length > 0}
    <DetailsFold title={`Détail par famille (${monoSecs.length})`}>
      {#each monoSecs as sec (sec.id)}
        {@const key = `${e.path}|${sec.id}`}
        <div class="fam">
          <CommandeSection title={sec.label} count={sec.lines.length} open={famOpen(key)} onToggle={() => flip(key)}>
            <pre class="code">{sec.lines.join("\n")}</pre>
          </CommandeSection>
        </div>
      {/each}
    </DetailsFold>
  {/if}
{:else if entries.length > 0}
  <div class="bar">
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
    {#if multi}
      <CommandeSection title={e.file} hint={e.path} open={fileOpen(e.path)} onToggle={() => flip(e.path)}>
        {@render block(e)}
      </CommandeSection>
    {:else}
      {@render block(e)}
    {/if}
  {/each}
{:else if ghost}
  <!-- Même structure que le mono : verdict · commande · actions · détail par famille replié. Rien d'actif. -->
  <VerdictStrip items={[
    { label: "Origine", value: "—", tone: "muted" },
    { label: "Familles", value: "—", tone: "muted" },
    { label: "Lignes", value: "—", tone: "muted" },
  ]} />
  <pre class="code ccard text-subtext2">—</pre>
  <div class="cact">
    <Button size="sm" variant="secondary" disabled><Copy class="w-3 h-3" /> Copier</Button>
    <Button size="sm" variant="secondary" disabled><Download class="w-3 h-3" /> Exporter .bat</Button>
  </div>
  <DetailsFold title={`Détail par famille (${COMMAND_SECTION_TITLES.length})`} />
{/if}

<style>
  /* Barre d'actions : même gabarit que l'en-tête des autres onglets. */
  .bar {
    display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-4);
    padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .code {
    margin: 0; overflow-x: auto; white-space: pre; user-select: text;
    padding: var(--sp-4); background: var(--color-field);
    border: 1px solid var(--color-border); border-radius: var(--r-ctl);
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text);
  }
  .ccard { margin: var(--sp-4) var(--sp-5); white-space: pre-wrap; word-break: break-all; max-height: 16rem; overflow: auto; }
  .cnote { display: flex; align-items: flex-start; gap: 6px; margin: 0 var(--sp-5) var(--sp-3); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--color-border); border-radius: var(--radius-sm); font-size: var(--fs-xs); color: var(--color-subtext); }
  .cnote--warn { color: var(--color-warning); border-color: color-mix(in srgb, var(--color-warning) 35%, var(--color-border)); background: color-mix(in srgb, var(--color-warning) 8%, transparent); }
  .cnote--danger { margin-top: var(--sp-4); color: var(--color-danger); border-color: color-mix(in srgb, var(--color-danger) 35%, var(--color-border)); }
  .cact { display: flex; flex-wrap: wrap; gap: var(--sp-3); padding: var(--sp-3) var(--sp-5) var(--sp-4); }
  /* Dans un fichier (multi) : les familles sont imbriquées, sans filet doublé. */
  .live-note { padding: var(--sp-4) var(--sp-5) 0; }
  .live-code { margin: var(--sp-4) var(--sp-5); white-space: pre-wrap; word-break: break-all; }
  .fam :global(.sec-head) { background: transparent; }
</style>
