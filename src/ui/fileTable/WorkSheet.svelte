<!--
  WorkSheet — fiche de l'œuvre affichée seule (`tableView.work`), au-dessus de ses fichiers (FileTable) : affiche, titre,
  poids aujourd'hui et prévu, gain, durée, avancement, et les actions qui portent sur toute l'œuvre. Présentation seulement :
  préréglage, réglages, choix de l'œuvre et sélection sont les fonctions existantes.
-->
<script lang="ts">
  import { Check, ChevronDown, Search, SlidersHorizontal } from "@lucide/svelte";
  import { Button } from "#components/base";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { workChooser } from "#lib/inspector/workChooser.svelte";
  import { refreshableFiles } from "#lib/inspector/detectionView";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { compactSize } from "#lib/fileTable/gridModel";
  import { longDuration, queueSummary } from "#lib/fileTable/queueSummary";
  import { workSizes } from "#lib/fileTable/queueHead";
  import { workProgress, workSummary, type WorkView } from "#lib/fileTable/queueViewsModel";
  import type { AppFile } from "#lib/stores/types";

  let { work, files, pending, preset, editable, onpreset, onselect, oncontext }: {
    work: WorkView;
    /** Tous les fichiers de l'œuvre, filtres d'état compris ou non. */
    files: AppFile[];
    pending: ReadonlySet<string>;
    /** Libellé du préréglage commun (« Mixte » s'il varie). */
    preset: string;
    /** Fichiers dont le préréglage peut encore changer. */
    editable: number;
    onpreset: (e: MouseEvent, files: AppFile[]) => void;
    onselect: (paths: string[]) => void;
    oncontext: (e: MouseEvent, work: WorkView) => void;
  } = $props();

  const sum = $derived(workSummary(work, files, pending));
  const progress = $derived(workProgress(files, pending));
  const sizes = $derived(workSizes(files, (i) => fileEstimates.forFile(files[i])));
  const tech = $derived(queueSummary(files));
  /** « H.264 ×4 » → « H.264 » quand il n'y en a qu'un. */
  const only = (t: string) => (t.includes(" · ") ? t : t.replace(/ ×\d+$/, ""));
  const meta = $derived([sum.meta.split(" · ")[0], sum.season, sum.year, only(tech.codecs), only(tech.resolutions)].filter(Boolean).join(" · "));
  const ready = $derived(files.filter((f) => f.status === "ready").map((f) => f.path));
  // ── Choix de l'œuvre : mêmes fichiers et mêmes garde-fous que le menu du clic droit ──
  const choosable = $derived(refreshableFiles(files, encoder.canSetContentKind).filter((f) => !encoder.isKindRefreshing(f.path)));
  const chooseBlocked = $derived(
    encoder.encoding ? "Indisponible pendant un encodage"
      : choosable.length === 0 ? "Aucun fichier modifiable (en file, terminé, ou recherche en cours)"
      : !detectionSettings.hasKey ? "Il faut une clé API TMDB (Paramètres › Détection)"
      : null,
  );
  const settingsBlocked = $derived(fileSettingsUi.blockedReason(files));
  const facts = $derived([
    { label: "Aujourd'hui", value: compactSize(sizes.before) || "—" },
    { label: "Prévu", value: sizes.after === null ? "—" : `${sizes.approx ? "≈\u00a0" : ""}${compactSize(sizes.after)}` },
    { label: "Gain", value: sizes.gain || "—" },
    { label: "Durée", value: longDuration(sizes.secs) || "—" },
    { label: "Avancement", value: `${progress.done} / ${progress.total}` },
  ]);
</script>

<section class="sheet-wrap" aria-label={sum.title} oncontextmenu={(e) => oncontext(e, work)}>
  <div class="sheet">
    <span class="sheet-po"><WorkPoster title={work.title} {files} size="sheet" /></span>
    <div class="sheet-body">
      <h2 title={sum.title}>{work.title}</h2>
      <p class="sheet-meta">{meta}</p>
      <dl class="facts">
        {#each facts as f (f.label)}<div><dt>{f.label}</dt><dd>{f.value}</dd></div>{/each}
      </dl>
      <div class="acts">
        <Button variant="secondary" class="sheet-preset" disabled={editable === 0 || encoder.encoding} aria-haspopup="menu" aria-label="Préréglage de l'œuvre : {preset}. Changer"
          title={encoder.encoding ? "Indisponible pendant un encodage" : editable === 0 ? "Aucun fichier modifiable : en file, en cours ou terminé" : "Préréglage de toute l'œuvre"}
          onclick={(e) => onpreset(e, files)}>
          <span class="sheet-preset-label">{preset}</span><ChevronDown class="ico-sm" aria-hidden="true" />
        </Button>
        <Button variant="secondary" disabled={!!settingsBlocked} title={settingsBlocked ?? "Réglages d'encodage de toute l'œuvre"} onclick={() => fileSettingsUi.open(files)}>
          <SlidersHorizontal class="ico" aria-hidden="true" />Réglages…
        </Button>
        <Button variant="secondary" disabled={!!chooseBlocked} title={chooseBlocked ?? "Chercher une autre œuvre sur TMDB pour ces fichiers"} onclick={() => workChooser.open(choosable)}>
          <Search class="ico" aria-hidden="true" />Changer l'œuvre…
        </Button>
        <Button variant="ghost" disabled={ready.length === 0} title="Sélectionner les fichiers prêts de l'œuvre" onclick={() => onselect(ready)}>
          <Check class="ico" aria-hidden="true" />Tout sélectionner
        </Button>
      </div>
    </div>
  </div>
</section>

<style>
  .sheet-wrap { container: sheet / inline-size; flex: none; }
  .sheet {
    display: flex; align-items: center; gap: var(--sp-6); margin-top: var(--sp-5); padding: var(--sp-5) var(--sp-6) var(--sp-5) var(--sp-5);
    border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2);
  }
  .sheet-po { flex: none; display: flex; }
  .sheet-body { flex: 1 1 0; min-width: 0; }
  h2 { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.25; color: var(--color-text); }
  .sheet-meta { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .facts { display: flex; flex-wrap: wrap; gap: var(--sp-4) calc(var(--sp-7) + var(--sp-5)); margin: var(--sp-4) 0 var(--sp-5); }
  .facts dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .facts dd { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; white-space: nowrap; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .acts :global(.btn.sheet-preset) { justify-content: space-between; width: 180px; font-weight: 400; }
  .sheet-preset-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @container sheet (width < 640px) {
    .sheet { align-items: flex-start; }
    .facts { gap: var(--sp-3) var(--sp-6); }
  }
</style>
