<!--
  SampleTest — rubrique « Essai d'encodage » d'Avancé (fichier seul et prêt). Encode un extrait (30 s au milieu par défaut ; la durée
  et les passages se choisissent dans SamplePassPicker) avec les vrais réglages (sampleEncode : Rust `sample_encode`), puis donne la
  taille finale estimée, le gain et la vitesse. L'extrait vit dans un dossier temporaire : il se lit dans l'app, dans le lecteur
  Windows ou se retrouve dans l'Explorateur. Un seul essai à la fois ; indisponible pendant un lot.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { sampleEncode } from "#lib/stores/encoding/sampleEncode.svelte";
  import { modeStarts, sampleSummary } from "#lib/stores/encoding/sampleEncode";
  import { presetName } from "#lib/inspector/advancedView.svelte";
  import type { AppFile } from "#lib/stores/types";
  import MoreMenu from "./MoreMenu.svelte";
  import SamplePassPicker from "./SamplePassPicker.svelte";

  let { file }: { file: AppFile } = $props();

  const st = $derived(sampleEncode.forPath(file.path));
  const summary = $derived(st?.status === "done" ? sampleSummary(st.result) : null);
  const ready = $derived(file.status === "ready");
  const what = $derived(sampleEncode.mode.kind === "spread" ? "trois passages de 10 secondes répartis dans le fichier"
    : sampleEncode.mode.kind === "custom" && (modeStarts(sampleEncode.mode, file.duration_secs)?.length ?? 0) > 0 ? "les passages choisis"
    : "30 secondes prises au milieu du fichier");
  /** Raison d'indisponibilité du bouton, sinon null. */
  const blocked = $derived(
    encoder.encoding ? "Indisponible pendant un encodage"
    : !ready ? "Le fichier doit être prêt (analysé, pas encore encodé)"
    : sampleEncode.running && st?.status !== "running" ? "Un autre essai est en cours"
    : null,
  );
  const resultTip = $derived(summary
    ? [
        summary.window,
        `Extrait : ${summary.clip} (les mêmes secondes dans la source, puis encodées)`,
        `Taille finale estimée : ${summary.full}${summary.gain ? ` (${summary.gain})` : ""}`,
        `Vitesse : ${summary.speed}`,
        st?.status === "done" && st.result.passes.length > 1
          ? "Estimation d'après plusieurs scènes : plus représentative, mais une scène chargée reste possible ailleurs."
          : "Estimation d'après une seule scène : un passage plus chargé que la moyenne compresse moins bien. ▾ : 3 passages répartis.",
        ...(summary.bigger ? ["Le fichier encodé serait plus gros que la source : la copie ou un CQ plus haut conviendrait mieux."] : []),
      ].join("\n")
    : undefined);
</script>

<div class="st">
  {#if st?.status === "running"}
    <div class="st-run">
      <span class="st-bar" role="progressbar" aria-label="Encodage de l'extrait" aria-valuemin="0" aria-valuemax="100" aria-valuenow={st.pct}>
        <span class="st-fill progress-fill" style:transform="scaleX({st.pct / 100})"></span>
      </span>
      <span class="st-pct">{st.pct} %</span>
    </div>
    <div class="st-acts"><Button variant="secondary" size="md" onclick={() => sampleEncode.cancel()}>Annuler</Button></div>
  {:else}
    {#if summary}
      <dl class="st-res" title={resultTip}>
        <div><dt>Taille finale</dt><dd>{summary.full}</dd></div>
        <div><dt>Gain</dt><dd class={summary.bigger ? "st-bad" : ""}>{summary.gain || "—"}</dd></div>
        <div><dt>Vitesse</dt><dd>{summary.speedShort}</dd></div>
      </dl>
      {#if summary.bigger}<p class="st-desc st-bad">Le fichier serait plus gros que l'original : copiez la vidéo ou choisissez un CQ plus haut.</p>{/if}
    {:else}
      {#if st?.status === "error"}<p class="st-desc st-err">{st.message}</p>{/if}
      <p class="st-desc">Encode {what}, avec le préréglage {presetName(file)}.</p>
    {/if}
    <div class="st-acts">
      {#if summary}
        <Button variant="secondary" size="md" title="Lire l'extrait dans l'app et le comparer à la source" onclick={() => sampleEncode.playInApp()}>Lire l'extrait</Button>
      {/if}
      <Button size="md" variant={summary ? "ghost" : "secondary"} disabled={!!blocked} title={blocked ?? undefined} onclick={() => void sampleEncode.start(file.path)}>{st ? "Relancer" : "Lancer l'essai"}</Button>
      <SamplePassPicker path={file.path} durationSecs={file.duration_secs} disabled={!!blocked} />
      {#if summary}
        <MoreMenu label="Autres façons d'ouvrir l'extrait" items={[
          { label: "Ouvrir dans le lecteur Windows", onclick: () => void sampleEncode.open() },
          { label: "Afficher dans l'Explorateur", onclick: () => sampleEncode.reveal() },
        ]} />
      {/if}
    </div>
  {/if}
</div>

<style>
  .st { display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-2) var(--sp-6) var(--sp-6); min-width: 0; }
  .st-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); overflow-wrap: anywhere; }
  .st-res { display: flex; flex-wrap: wrap; gap: var(--sp-4) var(--sp-7); margin: 0; font-variant-numeric: tabular-nums; }
  .st-res dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .st-res dd { margin: 0; font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .st .st-bad { color: var(--color-warning); }
  .st .st-err { color: var(--color-danger); }
  .st-run { display: flex; align-items: center; gap: var(--sp-4); }
  .st-bar { flex: 1 1 auto; display: block; height: var(--sp-3); border-radius: var(--sp-2); background: var(--color-track); overflow: hidden; }
  .st-fill { background: var(--color-accent-fill); }  /* remplissage : .progress-fill (app.css) */
  .st-pct { flex: none; min-width: 3rem; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .st-acts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); }
  .st-acts :global(.btn) { font-weight: 400; }
</style>
