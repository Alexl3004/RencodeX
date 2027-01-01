<!--
  ApercuTab — onglet « Sortie » de l'inspecteur (id historique « apercu ») : ce qui va ressortir de l'encodage.
  Un fichier : le nom final, modifiable sur place, et la taille prévue ; le conflit de nom et quoi faire, seulement s'il y en a un ;
  de quoi le nom est fait ; le titre utilisé ; la destination. Plusieurs : combien de noms changent, un nom par ligne où seul
  l'épisode ressort (les noms d'origine sur demande), puis les mêmes réglages. Un clic sur un nom ouvre le fichier seul.
  Le reste (copier les noms, fenêtre de renommage, paramètres) est dans « ••• ».
  Estimations et contrôles : mêmes commandes que la barre du bas (estimate_batch, check_disk_space, check_output_collisions),
  anti-rebond, jamais bloquant. Logique : #lib/inspector/apercuModel, textes : #lib/inspector/outputView.
-->
<script lang="ts">
  import { CircleAlert, Info, TriangleAlert } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import { nameTokens } from "#lib/inspector/nameTokens";
  import { conflictView, nameParts, renameTitle, sizeLine } from "#lib/inspector/outputView";
  import type { OutputExistsPolicy } from "#lib/stores/types";
  import { inFiche } from "#components/fiche/ficheContext";
  import Sides from "#components/fiche/Sides.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import MoreMenu from "./MoreMenu.svelte";
  import OutputDestination from "./OutputDestination.svelte";
  import OutputNameField from "./OutputNameField.svelte";
  import TitleSourceChoice from "./TitleSourceChoice.svelte";
  import TracksHead from "./TracksHead.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { namingSourceView } from "#lib/inspector/namingTmdbView";
  import {
    estimateBatch, fetchDiskReport,
    type BatchEstimate, type DiskCheckReport, type EstimateJobInput,
  } from "#lib/stores/encoding/diskSpace";
  import { fetchCollisions } from "#lib/stores/encoding/preflightCheck";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { buildPreflight, type OutputCollisionReport } from "#lib/stores/encoding/preflight";
  import { fileAlerts } from "#lib/inspector/fileAlerts";
  import { isCompactSource } from "#lib/stores/files/copyHint";
  import type { AppFile, EncodeJob } from "#lib/stores/types";
  import {
    describeActualSize, describeSize, localDuplicates, nameIssues,
    renameRows, renameRowsToText, sortAlerts, summarizeBatch,
    type ApercuAlert,
  } from "#lib/inspector/apercuModel";

  // ── Cibles ──────────────────────────────────────────────────────────────
  const files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  const readyFiles = $derived(files.filter((f) => f.status === "ready"));
  const single = $derived(files.length === 1 ? files[0] : null);

  // ── Estimation + contrôles (anti-rebond, ignorés si erreur ou si un encodage tourne) ──
  let estimate = $state<BatchEstimate | null>(null);
  let disk = $state<DiskCheckReport | null>(null);
  let collisions = $state<OutputCollisionReport[] | null>(null);
  let jobs = $state.raw<EncodeJob[]>([]);
  let seq = 0;

  $effect(() => {
    const busy = encoder.encoding && !startRecapUi.current; // pendant la revue, rien n'est encore lancé
    const paths = readyFiles.map((f) => f.path);
    const mine = ++seq;
    let built: EncodeJob[] = [];
    let inputs: EstimateJobInput[] = [];
    if (!busy && paths.length > 0) {
      try { built = encoder.previewJobs(paths); } catch { built = []; } // un aperçu ne doit jamais casser l'écran
      // Réglages effectifs de chaque fichier (préréglage propre ou global) : lus ici = abonnement.
      inputs = readyFiles.map((f) => {
        const s = encoder.fileSettings(f);
        return {
          size_mb: f.size_mb, video_mode: s.videoMode, crf: s.crf, preset: s.preset ?? "p5",
          video_codec: s.videoCodec, duration_secs: f.duration_secs, source_compact: isCompactSource(f),
        };
      });
    }
    jobs = built;
    if (built.length === 0) {
      estimate = null; disk = null; collisions = null;
      return;
    }
    const timer = setTimeout(async () => {
      const [e, d, c] = await Promise.all([estimateBatch(inputs), fetchDiskReport(built), fetchCollisions(built)]);
      if (mine !== seq) return;
      estimate = e; disk = d; collisions = c;
    }, 300);
    return () => clearTimeout(timer);
  });

  // ── Noms de sortie / collisions ─────────────────────────────────────────
  const duplicates = $derived(localDuplicates(encoder.files));
  const outputPaths = $derived(new Map(jobs.map((j) => [j.input_path, j.output_path] as const)));
  const issues = $derived(
    nameIssues(files.map((f) => f.path), { duplicates, collisions, outputPaths, policy: encoder.onOutputExists, queuePaths: encoder.files.map((f) => f.path) }),
  );
  const rows = $derived(renameRows(files, issues));
  const conflict = $derived(conflictView([...issues.values()], files.length));

  const EXISTS_OPTIONS: { value: OutputExistsPolicy; label: string }[] = [
    { value: "number", label: "Ajouter un numéro (1)" },
    { value: "skip", label: "Ignorer le fichier" },
    { value: "overwrite", label: "Remplacer l'ancien" },
  ];

  // De quoi le nom est fait : découpage indicatif du nom de sortie.
  const tokens = $derived(
    single?.output_name
      ? nameTokens(single.output_name, {
          seasonEpisode: single.cleaned?.season_episode, separator: encoder.tagSeparator,
          titleFromTmdb: namingSourceView(single, encoder.titleSource, detectionSettings.active).state === "used",
        })
      : [],
  );

  // ── Taille ──────────────────────────────────────────────────────────────
  const INDICATIVE_HINT = "Ordre de grandeur d'après le codec et le CQ : aucun fichier encodé avec ces réglages. Il sera remplacé par une estimation mesurée dès qu'il y aura assez d'historique.";
  const batch = $derived(summarizeBatch(files));
  const size = $derived.by(() => {
    if (single?.status === "done" && single.result?.status === "ok") return describeActualSize(single.result.original_mb, single.result.encoded_mb);
    return batch.readyCount > 0 ? describeSize(batch.readyMb, estimate) : null;
  });
  const sizeHint = $derived(size ? [size.worstLabel ? `Pire cas : ${size.worstLabel}` : "", size.indicative ? INDICATIVE_HINT : ""].filter(Boolean).join("\n") || undefined : undefined);
  const batchNote = $derived([
    size ? sizeLine(size) : "",
    batch.readyCount > 0 && batch.otherCount > 0 ? `${batch.otherCount} déjà traité${batch.otherCount > 1 ? "s" : ""} ou en cours` : "",
  ].filter(Boolean).join(", "));

  // ── Alertes (par fichier : #lib/inspector/fileAlerts) ─────────────────────
  /** Sans rapport avec un fichier précis : disque, sources illisibles, HDR → H.264. */
  const batchAlerts = $derived.by<ApercuAlert[]>(() => {
    if (jobs.length === 0) return [];
    const report = buildPreflight({ disk, collisions: null, jobs, policy: encoder.onOutputExists });
    return report.items.map((i) => ({
      id: i.id, tone: i.severity, text: i.lines.length > 0 && jobs.length === 1 ? `${i.title} : ${i.lines[0]}` : i.title,
    }));
  });
  const alerts = $derived.by<ApercuAlert[]>(() => {
    if (single) return sortAlerts([...batchAlerts, ...fileAlerts(single)]);
    const out: ApercuAlert[] = [...batchAlerts];
    const warned = files.filter((f) => fileAlerts(f).some((a) => a.tone === "warn")).length;
    if (warned > 0) out.push({ id: "n-warn", tone: "warn", text: `${warned} fichier${warned > 1 ? "s" : ""} avec des pistes à vérifier`, trackIndex: null });
    const errs = files.filter((f) => f.status === "error").length;
    if (errs > 0) out.push({ id: "n-err", tone: "error", text: `${errs} fichier${errs > 1 ? "s" : ""} en erreur` });
    return sortAlerts(out);
  });

  // ── « ••• » ─────────────────────────────────────────────────────────────
  async function copyRows() {
    try {
      await navigator.clipboard.writeText(renameRowsToText(rows));
      encoder.log(rows.length > 1 ? "Noms copiés" : "Nom copié", "success");
    } catch {
      // presse-papiers indisponible : ignoré, comme ailleurs dans l'app
    }
  }
  const more = $derived([
    { label: "Copier les noms, avant et après", onclick: () => void copyRows() },
    ...(single ? [{ label: "Renommer dans une fenêtre…", onclick: () => window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "file-rename" })) }] : []),
    null,
    { label: "Paramètres de nommage…", onclick: () => void windows.open({ id: "renaming-template" }) },
  ]);

  let showSource = $state(false);
  const fiche = inFiche();
</script>

{#snippet alertLine(a: ApercuAlert)}
  {#if a.trackIndex !== undefined}
    <Button variant="ghost" size="sm" class="oalert oalert--{a.tone}" title="Afficher dans l'onglet Pistes" onclick={() => inspector.showTracks(a.trackIndex ?? null)}>
      <TriangleAlert class="ico-sm" aria-hidden="true" /><span>{a.text}</span>
    </Button>
  {:else}
    <div class="oalert oalert--{a.tone}">
      {#if a.tone === "info"}<Info class="ico-sm" aria-hidden="true" />{:else}<CircleAlert class="ico-sm" aria-hidden="true" />{/if}<span>{a.text}</span>
    </div>
  {/if}
{/snippet}

{#snippet notices()}
  {#if conflict}
    <div class="oconf" role="status">
      <ConfigRow label={conflict.title} control>
        <Select class="w-full" aria-label="Si le nom existe déjà" title="Vaut pour tous les fichiers de la file" value={encoder.onOutputExists} options={EXISTS_OPTIONS} onchange={(v) => encoder.setOnOutputExists(v)} />
      </ConfigRow>
      {#if conflict.effect}<p class="onote">{conflict.effect}</p>{/if}
    </div>
  {/if}
  {#if alerts.length > 0}
    <div class="oalerts">{#each alerts as a (a.id)}{@render alertLine(a)}{/each}</div>
  {/if}
{/snippet}

{#if single}
  <Sides>
    {#snippet top()}
  <header class="ohead">
    <div class="ohead-main">
      <p class={["olabel", fiche && "olabel--line"]} title={fiche ? single.filename : undefined}>Nom du fichier final{#if fiche}<span>d'origine : {single.filename}</span>{/if}</p>
      {#if single.output_name}<OutputNameField file={single} large />{:else}<p class="onote onote--flat">Calcul en cours…</p>{/if}
      {#if size && !fiche}<p class="osize" title={sizeHint}>{sizeLine(size)}</p>{/if}
    </div>
    <MoreMenu label="Autres actions sur le nom" items={more} />
  </header>
  {@render notices()}
  <ConfigSection flush>
    {#if tokens.length > 1}
      <ul class="otokens" aria-label="De quoi le nom est fait">
        {#each tokens as t, i (i)}<li><span>{t.text}</span><small>{t.role}</small></li>{/each}
      </ul>
    {/if}
    {#if !fiche}<p class="onote">Nom d'origine : {single.filename}</p>{/if}
  </ConfigSection>
    {/snippet}
    {#snippet left()}<TitleSourceChoice {files} />{/snippet}
    {#snippet right()}<OutputDestination {files} />{/snippet}
  </Sides>
{:else if files.length > 1}
  <TracksHead title={renameTitle(batch)} note={batchNote}>
    <MoreMenu label="Autres actions sur les noms" items={more} />
  </TracksHead>
  {@render notices()}
  {#snippet namesActions()}
    <Button size="sm" variant="ghost" onclick={() => (showSource = !showSource)}>{showSource ? "Masquer les noms d'origine" : "Voir les noms d'origine"}</Button>
  {/snippet}
  <ConfigSection title="Noms" actions={namesActions} flush>
    {#each rows as r, i (r.path)}
      {@const n = nameParts(r.output, files[i]?.cleaned?.season_episode)}
      <Button variant="bare" class="oname" title="Ouvrir ce fichier seul" onclick={() => inspector.focusSingle(r.path)}>
        {#if r.pending}<span>Calcul en cours…</span>
        {:else}<span class={["oname-n", !n.key && "oname-n--plain"]}>{n.head}{#if n.key}<b>{n.key}</b>{/if}{n.tail}</span>{/if}
        {#if r.issue}<span class="oname-w">{r.issue.label}</span>{/if}
        {#if showSource || r.pending}<span class="oname-s">{r.source}</span>
        {:else if !r.renamed}<span class="oname-s">Nom inchangé</span>{/if}
      </Button>
    {/each}
  </ConfigSection>
  <TitleSourceChoice {files} />
  <OutputDestination {files} />
{/if}

<style>
  .ohead { display: flex; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-5) var(--sp-4) var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .ohead-main { flex: 1; min-width: 0; }
  .olabel, .osize { margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .olabel { margin-bottom: var(--sp-2); }
  .osize { margin-top: var(--sp-3); }
  /* Fiche détaillée : le nom d'origine tient sur la ligne du titre (la taille prévue est déjà à gauche). */
  .olabel--line { display: flex; gap: var(--sp-5); font-weight: 600; color: var(--color-text); }
  .olabel--line span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; color: var(--color-subtext); }
  .onote { margin: 0; padding: var(--sp-2) var(--sp-6); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
  .onote--flat { padding-inline: 0; }

  .oconf { padding-block: var(--sp-4); border-bottom: 1px solid var(--color-border); --irow-label: 8.5rem; }
  .oconf :global(.ilabel) { color: var(--color-warning); }
  .oalerts { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .oalerts :global(.oalert) { display: flex; align-items: flex-start; justify-content: flex-start; gap: var(--sp-3); height: auto; padding: 0; font-size: var(--fs-xs); font-weight: 400; line-height: 1.5; text-align: left; white-space: normal; color: var(--color-subtext); }
  .oalerts :global(.btn.oalert:hover) { background: transparent; text-decoration: underline; }
  .oalerts :global(.oalert svg) { flex: none; margin-top: 3px; }
  .oalerts :global(.oalert--warn) { color: var(--color-warning); }
  .oalerts :global(.oalert--error) { color: var(--color-danger); }

  .otokens { display: flex; flex-wrap: wrap; gap: var(--sp-4) var(--sp-6); margin: 0; padding: var(--sp-3) var(--sp-6) var(--sp-4); list-style: none; }
  .otokens li { min-width: 0; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text); overflow-wrap: anywhere; }
  .otokens small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Un nom par ligne : l'épisode ressort, le reste, identique d'un fichier à l'autre, s'efface. */
  :global(.btn-bare.oname) { display: block; width: 100%; padding: var(--sp-3) var(--sp-6); text-align: left; white-space: normal; }
  :global(.btn-bare.oname:hover) { background: var(--hover-veil); }
  :global(.btn-bare.oname:active) { background: var(--press-veil); }
  :global(.btn-bare.oname:focus-visible) { box-shadow: var(--sh-focus-ring); }
  :global(.btn-bare.oname) > span { display: block; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
  :global(.btn-bare.oname) > .oname-n { font-size: var(--fs-sm); }
  :global(.btn-bare.oname) > .oname-n--plain, .oname-n b { color: var(--color-text); }
  .oname-n b { font-weight: 600; }
  :global(.btn-bare.oname) > .oname-w { color: var(--color-warning); }
</style>
