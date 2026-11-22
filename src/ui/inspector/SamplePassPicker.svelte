<!--
  SamplePassPicker — flèche ▾ à côté de « Lancer l'essai » : volet « Passages testés » de l'essai d'encodage.
  · Milieu (défaut) : 30 s au milieu du fichier ;
  · 3 répartis : 3 × 10 s à 25 %, 50 % et 75 % du fichier, estimation plus représentative ;
  · Choisis : 1 à 3 positions saisies (« 5:00 », « 1:02:03 ») ou prises à la position de l'aperçu de l'inspecteur.
    Une seule = 30 s à partir d'elle ; plusieurs = 10 s chacune.
  Le choix est retenu pour la session (`sampleEncode.mode`) et pris en compte au prochain lancement.
-->
<script lang="ts">
  import { ChevronDown, Crosshair, Plus, X } from "@lucide/svelte";
  import { Button, Field, Flyout, Segmented } from "#components/base";
  import { sampleEncode } from "#lib/stores/encoding/sampleEncode.svelte";
  import { clock, MAX_SAMPLE_PASSES, parseClock, type SampleMode } from "#lib/stores/encoding/sampleEncode";
  import { mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";

  let { path, durationSecs, disabled = false }: {
    /** Fichier ciblé (position de son aperçu). */
    path: string;
    durationSecs: number;
    disabled?: boolean;
  } = $props();

  let open = $state(false);
  type Kind = SampleMode["kind"];
  const kind = $derived<Kind>(sampleEncode.mode.kind);
  /** Saisies des positions (texte libre) ; seules les positions lisibles et dans le fichier comptent. */
  let texts = $state<string[]>(
    sampleEncode.mode.kind === "custom" && sampleEncode.mode.starts.length ? sampleEncode.mode.starts.map(clock) : [""],
  );

  const valid = (t: string) => {
    const s = parseClock(t);
    return s !== null && (!(durationSecs > 0) || s < durationSecs);
  };
  function commit() {
    const starts = texts.filter(valid).map((t) => parseClock(t) as number);
    sampleEncode.setMode({ kind: "custom", starts });
  }
  function pickKind(k: Kind) {
    if (k === "custom") commit();
    else sampleEncode.setMode({ kind: k });
  }
  function setText(i: number, v: string) {
    texts[i] = v;
    commit();
  }
  function remove(i: number) {
    texts = texts.length > 1 ? texts.filter((_, j) => j !== i) : [""];
    commit();
  }
  function add(value = "") {
    if (texts.length >= MAX_SAMPLE_PASSES) return;
    texts = [...texts.filter((t) => t.trim() !== ""), value].slice(0, MAX_SAMPLE_PASSES);
    if (texts.length === 0) texts = [""];
    commit();
  }
  /** Position actuelle de l'aperçu (ou du lecteur agrandi) de ce fichier. */
  const previewSecs = $derived.by(() => {
    void open; // relue à chaque ouverture du volet
    const ms = mediaPlayer.positions.get(path);
    return ms === undefined ? null : Math.floor(ms / 1000);
  });
  function addPreview() {
    if (previewSecs === null) return;
    const empty = texts.findIndex((t) => t.trim() === "");
    if (empty >= 0) setText(empty, clock(previewSecs));
    else add(clock(previewSecs));
  }

  const hint = $derived(
    kind === "middle" ? "30 s au milieu du fichier : rapide, une seule scène."
    : kind === "spread" ? "3 passages de 10 s à 25 %, 50 % et 75 % du fichier : estimation plus représentative."
    : texts.filter(valid).length > 1 ? "Un passage de 10 s à chaque position."
    : "Une position : 30 s à partir d'elle. Plusieurs : 10 s chacune (3 au plus).",
  );
</script>

<Flyout label="Passages testés" variant="default" triggerClass="spp-trigger" placement="bottom-end" width={300} {disabled} bind:open>
  {#snippet trigger()}<ChevronDown class="ico-sm" aria-hidden="true" />{/snippet}
  <div class="spp">
    <p class="spp-title">Passages testés</p>
    <Segmented compact label="Passages testés" value={kind} onchange={pickKind}
      options={[{ id: "middle", label: "Milieu" }, { id: "spread", label: "3 répartis" }, { id: "custom", label: "Choisis" }]} />
    <p class="spp-hint">{hint}</p>

    {#if kind === "custom"}
      <div class="spp-list">
        {#each texts as t, i (i)}
          <div class="spp-row">
            <span class="spp-n">{i + 1}</span>
            <Field size="sm" mono class="spp-field" value={t} placeholder="mm:ss" aria-label="Position du passage {i + 1}"
              aria-invalid={t.trim() !== "" && !valid(t)} oninput={(e) => setText(i, (e.currentTarget as HTMLInputElement).value)} />
            <Button variant="ghost" size="sm" class="spp-ico" title="Retirer" aria-label="Retirer le passage {i + 1}" onclick={() => remove(i)}>
              <X class="ico-sm" aria-hidden="true" />
            </Button>
          </div>
        {/each}
      </div>
      <div class="spp-acts">
        <Button variant="ghost" size="sm" disabled={texts.length >= MAX_SAMPLE_PASSES} onclick={() => add()}>
          <Plus class="ico-sm" aria-hidden="true" />Ajouter
        </Button>
        <Button variant="ghost" size="sm" disabled={previewSecs === null || (texts.length >= MAX_SAMPLE_PASSES && texts.every((x) => x.trim() !== ""))}
          title={previewSecs === null ? "Lancez ou déplacez l'aperçu de l'inspecteur" : `Ajouter ${clock(previewSecs)}`} onclick={addPreview}>
          <Crosshair class="ico-sm" aria-hidden="true" />Position de l'aperçu{previewSecs !== null ? ` (${clock(previewSecs)})` : ""}
        </Button>
      </div>
    {/if}
  </div>
</Flyout>

<style>
  :global(.btn.spp-trigger) { width: var(--ctl-h-sm); padding: 0; }
  .spp { display: flex; flex-direction: column; gap: var(--sp-4); }
  .spp-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .spp-hint { margin: 0; font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }
  .spp-list { display: flex; flex-direction: column; gap: var(--sp-2); }
  .spp-row { display: flex; align-items: center; gap: var(--sp-3); }
  .spp-n { flex: none; width: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; text-align: right; }
  .spp-row :global(.spp-field) { flex: 1 1 auto; min-width: 0; }
  .spp-row :global(.spp-field[aria-invalid="true"]) { border-color: var(--color-danger); }
  :global(.btn.spp-ico) { width: var(--ctl-h-sm); padding: 0; }
  .spp-acts { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
</style>
