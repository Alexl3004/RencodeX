<!--
  ExtractionModal — fenêtre « Extraire les sous-titres », même gabarit que « Paramètres d'encodage » : la liste à gauche, les
  réglages de sortie à droite. Pendant et après l'extraction, la colonne de droite montre l'avancement puis le bilan.
  Fermer n'arrête rien : la barre du bas suit l'extraction et rouvre la fenêtre.
-->
<script lang="ts">
  import { Button, Modal, Segmented } from "#components/base";
  import { plural } from "#lib/utils";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { fileName } from "#lib/stores/extraction/extractionModel";
  import { trackId } from "#lib/stores/extraction/extraction.types";
  import { buildList } from "#lib/stores/extraction/extractionView";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import ExtractionFoot from "./ExtractionFoot.svelte";
  import ExtractionList from "./ExtractionList.svelte";
  import ExtractionOptions from "./ExtractionOptions.svelte";
  import ExtractionRun from "./ExtractionRun.svelte";

  const phase = $derived(extraction.phase);
  /** En cours, en pause ou terminé : choix et réglages verrouillés. */
  const locked = $derived(extraction.running || phase === "done");
  const c = $derived(extraction.counts);
  const prog = $derived(extraction.progress);
  const scope = $derived(extraction.scope);

  const list = $derived.by(() => {
    const files = new Map(filesStore.files.map((f) => [f.path, f]));
    return buildList(extraction.plan, (p) => files.get(p));
  });
  const chosen = $derived(extraction.plan.flatMap((f) => f.tracks.map((track) => ({ path: f.path, track }))).filter((r) => extraction.isSelected(r.path, r.track)));
  const picked = $derived(new Set(chosen.map((r) => trackId(r.path, r.track.key))));
  const example = $derived(chosen[0] ? fileName(chosen[0].track.out_path) : "");
  const probing = $derived(phase === "probing" && extraction.plan.length === 0);
  const subtitle = $derived(probing ? "Analyse des fichiers…" : extraction.plan.length === 0 ? "Aucun fichier" : plural(extraction.plan.length, "fichier"));

  function onKeydown(e: KeyboardEvent) {
    if (!extraction.open || e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || phase !== "ready" || c.selected === 0) return;
    e.preventDefault();
    void extraction.start();
  }

  const live = $derived(
    extraction.running && prog
      ? `${extraction.paused ? "Extraction en pause" : "Extraction"} : fichier ${prog.fileIndex + 1} sur ${prog.fileTotal}`
      : phase === "done" && extraction.summary
        ? `Extraction terminée : ${plural(extraction.summary.ok, "extrait")}, ${plural(extraction.summary.errors, "échec")}`
        : "",
  );
</script>

<svelte:window onkeydown={onKeydown} />

{#if extraction.open}
  <Modal title="Extraire les sous-titres" {subtitle} width={1000} height={620} lead dim flush closeOnBackdrop={false} onclose={() => extraction.close()}>
    <div class="sr-only" role="status" aria-live="polite">{live}</div>
    <div class="cols">
      <div class="main">
        {#if !locked && scope.all > scope.asked}
          <div class="scope">
            <Segmented label="Fichiers concernés" value={scope.value} onchange={(v) => void extraction.setScope(v)}
              options={[{ id: "asked", label: `Sélection · ${scope.asked}` }, { id: "all", label: `Toute la file · ${scope.all}` }]} />
          </div>
        {/if}
        {#if probing}
          <div class="skeletons" aria-busy="true" aria-label="Analyse des fichiers…"><div class="skeleton sk"></div><div class="skeleton sk"></div></div>
        {:else if extraction.probeError}
          <div class="empty empty--err">{extraction.probeError}</div>
        {:else if extraction.plan.length === 0}
          <div class="empty">
            <b>Aucun fichier sélectionné</b>
            <span>Fermez cette fenêtre et sélectionnez des fichiers qui ont des sous-titres.</span>
            {#if scope.all > 0}<Button onclick={() => void extraction.setScope("all")}>Prendre toute la file</Button>{/if}
          </div>
        {:else}
          <ExtractionList {list} {picked} {locked} />
        {/if}
      </div>
      <aside class="side" aria-label={locked ? "Avancement de l'extraction" : "Réglages de sortie"}>
        {#if locked}<ExtractionRun {list} />{:else}<ExtractionOptions {example} />{/if}
      </aside>
    </div>
    {#snippet footer()}<ExtractionFoot />{/snippet}
  </Modal>
{/if}

<style>
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 22.5rem; }
  .main { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-6) var(--sp-7); overflow-y: auto; }
  .main > :global(*) { flex: none; }
  .side { min-width: 0; display: flex; flex-direction: column; padding: var(--sp-6); overflow-y: auto; background: var(--color-layer-2); border-left: 1px solid var(--color-border); }
  .scope { display: flex; }
  .empty { display: grid; justify-items: center; gap: var(--sp-4); max-width: 22rem; margin: auto; text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }
  .empty b { font-weight: 600; color: var(--color-text); }
  .empty--err { color: var(--color-danger); }
  .skeletons { display: flex; flex-direction: column; gap: var(--sp-5); }
  .sk { height: 120px; border-radius: var(--r-card); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
