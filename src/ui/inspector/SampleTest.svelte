<!--
  SampleTest — section « Essai d'encodage » de l'onglet Sortie de l'inspecteur (fichier unique, prêt), sous la taille estimée.
  Encode les passages choisis (30 s au milieu par défaut ; ▾ : 3 répartis ou positions choisies, SamplePassPicker)
  avec les vrais réglages (sampleEncode : Rust `sample_encode`), puis montre la taille
  finale estimée, le gain et la vitesse. L'extrait vit dans un dossier temporaire : ▶ le lit dans le lecteur de
  l'inspecteur (choix « Source | Extrait », même scène), le menu « … » dans le lecteur Windows ou l'Explorateur. Un seul essai à la fois ; indisponible pendant un lot.
  Hauteur constante (l'inspecteur ne défile pas) : titre + 2 lignes dans tous les états.
  · Ligne 1 : ce que fait l'essai (repos, en cours, erreur) ou l'extrait mesuré (résultat).
  · Ligne 2 : les valeurs mesurées — tirets avant l'essai (on voit ce qu'il va donner), barre pendant, message d'erreur.
  Le détail (position, tailles avant / après, durée, conseil) est en infobulle de la ligne 2.
-->
<script lang="ts">
  import { Ellipsis, ExternalLink, FlaskConical, FolderOpen, Play, X } from "@lucide/svelte";
  import { Button, Menu, MenuItem } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { sampleEncode } from "#lib/stores/encoding/sampleEncode.svelte";
  import { modeLabel, sampleSummary } from "#lib/stores/encoding/sampleEncode";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import type { AppFile } from "#lib/stores/types";
  import ConfigSection from "./ConfigSection.svelte";
  import SamplePassPicker from "./SamplePassPicker.svelte";

  let { file }: { file: AppFile } = $props();

  const st = $derived(sampleEncode.forPath(file.path));
  const summary = $derived(st?.status === "done" ? sampleSummary(st.result) : null);
  const ready = $derived(file.status === "ready");
  /** Préréglage utilisé par l'essai : le même libellé que la ligne « Préréglage » du résumé. */
  const preset = $derived(filePresetCell(
    encoder.filePresetState(file),
    presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé",
    null,
  ).text);
  /** Raison d'indisponibilité du bouton, sinon null. */
  const blocked = $derived(
    encoder.encoding ? "Indisponible pendant un encodage"
    : !ready ? "Le fichier doit être prêt (analysé, pas encore encodé)"
    : sampleEncode.running && st?.status !== "running" ? "Un autre essai est en cours"
    : null,
  );
  // Menu « … » de l'extrait : lecteur Windows, Explorateur. Ouvert sous le bouton, aligné sur son bord droit.
  let more = $state<{ x: number; y: number } | null>(null);
  function openMore(e: MouseEvent) {
    if (more) { more = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    more = { x: r.right, y: r.bottom + 2 };
  }
  function act(fn: () => void) {
    more = null;
    fn();
  }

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

<ConfigSection title="Essai d'encodage" aside="{modeLabel(sampleEncode.mode)} · {preset}">
  {#snippet actions()}
    {#if st?.status === "running"}
      <Button variant="ghost" size="sm" onclick={() => sampleEncode.cancel()}><X class="ico-sm" aria-hidden="true" />Annuler</Button>
    {:else}
      {#if summary}
        <Button variant="ghost" size="sm" class="st-ico" title="Lire l'extrait dans le lecteur de l'app (comparer avec la source)" aria-label="Lire l'extrait dans l'app"
          onclick={() => sampleEncode.playInApp()}><Play class="ico-sm" aria-hidden="true" /></Button>
        <Button variant="ghost" size="sm" class="st-ico" title="Autres façons d'ouvrir l'extrait" aria-label="Autres façons d'ouvrir l'extrait"
          aria-haspopup="menu" aria-expanded={!!more} onclick={openMore}><Ellipsis class="ico-sm" aria-hidden="true" /></Button>
      {/if}
      <span class="st-split">
        <Button size="sm" class="st-run-btn" disabled={!!blocked} title={blocked ?? undefined} onclick={() => void sampleEncode.start(file.path)}>
          <FlaskConical class="ico-sm" aria-hidden="true" />{st ? "Relancer" : "Lancer l'essai"}
        </Button>
        <SamplePassPicker path={file.path} durationSecs={file.duration_secs} disabled={!!blocked} />
      </span>
    {/if}
  {/snippet}

  {#if summary}
    <p class="st-desc" title={summary.window}>{summary.where} · {summary.clip}</p>
  {:else}
    <p class="st-desc" title="Encode un extrait au milieu du fichier pour connaître la taille finale et la vitesse avant le lot.">
      Encode un extrait pour estimer la taille finale et la vitesse.
    </p>
  {/if}

  {#if st?.status === "running"}
    <div class="st-run">
      <span class="st-bar" role="progressbar" aria-label="Encodage de l'extrait" aria-valuemin="0" aria-valuemax="100" aria-valuenow={st.pct}>
        <span class="st-fill" style:width="{st.pct}%"></span>
      </span>
      <span class="st-pct">{st.pct} %</span>
    </div>
  {:else if st?.status === "error"}
    <p class="st-err" title={st.message}>{st.message}</p>
  {:else}
    <p class="st-stats" title={resultTip}>
      <span class="st-k">Taille finale</span><span class={["st-v", !summary && "st-v--empty"]}>{summary?.full ?? "—"}</span>
      <span class="st-sep">·</span>
      <span class="st-k">Gain</span><span class={["st-v", !summary && "st-v--empty", summary?.bigger ? "st-v--bad" : summary && "st-v--good"]}>{summary?.gain || "—"}</span>
      <span class="st-sep">·</span>
      <span class="st-k">Vitesse</span><span class={["st-v", !summary && "st-v--empty"]}>{summary?.speedShort ?? "—"}</span>
    </p>
  {/if}
</ConfigSection>

{#if more}
  <Menu x={more.x} y={more.y} alignEnd label="Ouvrir l'extrait" onclose={() => (more = null)}>
    <MenuItem onclick={() => act(() => void sampleEncode.open())}>
      <ExternalLink class="ico-sm" aria-hidden="true" />Ouvrir dans le lecteur Windows
    </MenuItem>
    <MenuItem onclick={() => act(() => sampleEncode.reveal())}>
      <FolderOpen class="ico-sm" aria-hidden="true" />Afficher dans l'Explorateur
    </MenuItem>
  </Menu>
{/if}

<style>
  /* Ligne 1 : une ligne, abrégée si l'inspecteur est étroit. */
  .st-desc {
    margin: 0; min-width: 0; font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums;
  }

  /* Ligne 2 : même hauteur dans tous les états (valeurs, barre, erreur). */
  .st-stats, .st-err, .st-run { min-height: var(--ctl-h-sm); min-width: 0; margin: 0; }
  .st-stats {
    display: flex; align-items: baseline; gap: var(--sp-2); line-height: var(--ctl-h-sm);
    white-space: nowrap; overflow: hidden; font-variant-numeric: tabular-nums;
  }
  .st-k { font-size: var(--fs-xs); color: var(--color-subtext); }
  .st-v { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .st-v--empty { font-weight: 400; color: var(--color-subtext2); }
  .st-v--good { color: var(--color-success); }
  .st-v--bad { color: var(--color-warning); }
  .st-sep { margin: 0 var(--sp-1); color: var(--color-subtext2); }

  .st-err {
    line-height: var(--ctl-h-sm); font-size: var(--fs-xs); color: var(--color-danger);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  .st-run { display: flex; align-items: center; gap: var(--sp-4); }
  .st-bar { flex: 1 1 auto; display: block; height: var(--sp-3); border-radius: var(--sp-2); background: var(--color-track); overflow: hidden; }
  .st-fill { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); transition: width calc(0.3s * var(--motion-scale, 1)) ease-out; }
  .st-pct { flex: none; min-width: 3rem; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }

  /* Bouton scindé : « Lancer l'essai » + ▾ (passages), collés. */
  .st-split { display: inline-flex; align-items: center; gap: 1px; }
  .st-split :global(.btn.st-run-btn) { border-top-right-radius: 0; border-bottom-right-radius: 0; }
  .st-split :global(.btn.spp-trigger) { border-top-left-radius: 0; border-bottom-left-radius: 0; }

  /* Boutons-icônes carrés, à la hauteur des petits contrôles. */
  :global(.btn.st-ico) { width: var(--ctl-h-sm); padding: 0; }
</style>
