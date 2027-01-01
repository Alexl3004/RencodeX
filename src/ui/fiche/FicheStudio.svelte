<!-- FicheStudio — onglet Studio de la fiche détaillée : décalages et coupes (un clic ouvre l'outil), et les chapitres, modifiables ici. -->
<script lang="ts">
  import { Button } from "#components/base";
  import ChapitreTab from "#components/inspector/ChapitreTab.svelte";
  import ConfigRow from "#components/inspector/ConfigRow.svelte";
  import { shortDelay, type syncEntries } from "#lib/inspector/syncEntries";
  import { syncView, type SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { effectiveChapters } from "#lib/stores/encoding/chapterEdits";
  import type { AppFile } from "#lib/stores/types";
  import { describeLength, removedMs, type normalizeCuts } from "#lib/sync/cutModel";
  import Sides from "./Sides.svelte";

  let { file, audio, subs, cuts, enabled }: {
    file: AppFile;
    audio: ReturnType<typeof syncEntries>;
    subs: ReturnType<typeof syncEntries>;
    cuts: ReturnType<typeof normalizeCuts>;
    enabled: boolean;
  } = $props();

  const delays = (list: ReturnType<typeof syncEntries>) =>
    list.filter((e) => e.delayMs !== 0).map((e) => `${e.label.split(" · ")[0]} ${shortDelay(e.delayMs)}`).join(" · ");
  const shifts = $derived([
    { label: "Audio", value: audio.length === 0 ? "Aucune piste audio" : delays(audio) || "Aucun décalage", req: audio[0]?.request ?? null },
    { label: "Sous-titres", value: subs.length === 0 ? "Aucun sous-titre" : delays(subs) || "Aucun décalage", req: subs[0]?.request ?? null },
  ]);
  const open = (req: SyncRequest | null) => { if (req) syncView.open(req); };

  const chapters = $derived(effectiveChapters(file));
  const totalMs = $derived(Math.max(1, file.duration_secs * 1000));
  const pct = (ms: number) => `${Math.min(100, (ms / totalMs) * 100)}%`;
</script>

<Sides>
  {#snippet left()}
    <section class="csec">
      <header class="chead"><h3>Calage</h3><span class="caside">décalage des pistes</span></header>
      {#each shifts as s (s.label)}
        <ConfigRow label={s.label} control>
          <span class="fs-v"><span>{s.value}</span><Button size="sm" variant="secondary" disabled={!enabled || !s.req} title="Caler sur la vidéo, dans le Studio" onclick={() => open(s.req)}>Caler…</Button></span>
        </ConfigRow>
      {/each}
    </section>
    <section class="csec">
      <header class="chead"><h3>Coupes</h3><span class="caside">{cuts.length === 0 ? "aucun passage retiré" : `${cuts.length} retiré${cuts.length > 1 ? "s" : ""} · −${describeLength(removedMs(cuts))}`}</span>
        <Button size="sm" variant="secondary" disabled={!enabled} title="Retirer des passages, dans le Studio" onclick={() => open({ kind: "cut", path: file.path })}>Modifier…</Button></header>
      <div class="fs-line" role="img" aria-label="{cuts.length} passage{cuts.length > 1 ? 's' : ''} retiré{cuts.length > 1 ? 's' : ''}, {chapters.length} chapitre{chapters.length > 1 ? 's' : ''}">
        {#each cuts as c, i (i)}<u style:left={pct(c.start_ms)} style:width={pct(c.end_ms - c.start_ms)}></u>{/each}
        {#each chapters as c, i (i)}{#if c.start_secs > 0}<i style:left={pct(c.start_secs * 1000)}></i>{/if}{/each}
      </div>
    </section>
  {/snippet}
  {#snippet right()}
    <header class="chead"><h3>Chapitres</h3><span class="caside">{chapters.length || ""}</span></header>
    <ChapitreTab />
  {/snippet}
</Sides>

<style>
  .csec { border-bottom: 1px solid var(--color-border); }
  .chead { display: flex; align-items: center; gap: var(--sp-4); }
  .chead h3 { margin: 0; font: inherit; }
  .caside { margin-right: auto; font-size: var(--fs-xs); font-weight: 400; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .fs-v { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .fs-v > span { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Durée du fichier : passages retirés hachurés, débuts de chapitre en traits. */
  .fs-line { position: relative; height: var(--ctl-h-md); margin: var(--sp-2) var(--sp-6) var(--sp-5); border-radius: var(--r-ctl); background: var(--color-track); overflow: hidden; }
  .fs-line i { position: absolute; inset-block: 0; width: 2px; background: var(--color-subtext); }
  .fs-line u { position: absolute; inset-block: 0; min-width: 2px; background: repeating-linear-gradient(45deg, var(--color-danger) 0 3px, transparent 3px 8px); opacity: 0.7; }
</style>
