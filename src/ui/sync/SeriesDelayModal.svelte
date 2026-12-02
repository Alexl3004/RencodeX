<script lang="ts">
  // Studio › « À la série… » : le décalage global de la piste calée recopié sur la piste équivalente (même type,
  // même langue, même rang) des autres fichiers de la file. Même grammaire que « Appliquer à la même structure »
  // (SimilarApplyModal) : fichiers concernés décochables, fichiers ignorés avec leur raison, une seule entrée
  // d'historique (Ctrl+Z défait tout le lot, fichier calé compris).
  // Cochés d'office : les fichiers aux pistes identiques ; les autres (piste équivalente trouvée, disposition
  // différente) sont proposés décochés.
  import type { AppFile } from "#lib/stores/types";
  import type { SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { DELAY_BLOCK_LABELS, seriesDelayPlan } from "#lib/sync/seriesNav";
  import { describeDelay } from "#lib/subtitles/trackDelayModel";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay } from "#lib/stores/encoding/trackEdits";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import { Button, Modal } from "#components/base";
  import { Layers } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    request: SyncRequest;
    /** Décalage à recopier (brouillon de la piste calée). */
    delayMs: number;
    /** « la piste audio », « le sous-titre ». */
    what: string;
    onclose: () => void;
    /** Cibles écrites ; la vue écrit ensuite le fichier calé (même entrée d'historique) et se ferme. */
    onapplied: (count: number) => void;
  };
  let { file, request, delayMs, what, onclose, onapplied }: Props = $props();

  /** Même écriture que « Appliquer » des vues de calage (décalage interne : corrections de pistes ; externe : offset). */
  function write(r: SyncRequest, ms: number) {
    if (r.kind === "external") { filesStore.updateExternalSubOffset(r.path, r.externalPath, ms); return; }
    if (r.kind !== "audio" && r.kind !== "subtitle") return;
    const f = encoder.files.find((x) => x.path === r.path);
    if (!f) return;
    const base = encoder.trackEdits[r.path] ?? EMPTY_TRACK_EDITS;
    encoder.setFileTrackEdits(r.path, normalizeTrackEdits(setTrackDelay(base, r.streamIndex, r.kind, ms), f.streams));
  }

  const plan = $derived(seriesDelayPlan(encoder.files, displayOrder.paths, file, request));
  // On retient les choix qui s'écartent du défaut (coché = même disposition).
  let flipped = $state<Set<string>>(new Set());
  const isOn = (t: { file: { path: string }; sameLayout: boolean }) => t.sameLayout !== flipped.has(t.file.path);
  const selected = $derived(plan.targets.filter(isOn));

  function toggle(path: string) {
    const next = new Set(flipped);
    if (next.has(path)) next.delete(path); else next.add(path);
    flipped = next;
  }
  const setAll = (on: boolean) => { flipped = new Set(plan.targets.filter((t) => t.sameLayout !== on).map((t) => t.file.path)); };

  const canConfirm = $derived(!encoder.encoding && selected.length > 0);
  const disabledReason = $derived(encoder.encoding ? "Indisponible pendant un encodage" : "Aucun fichier sélectionné");

  function confirm() {
    if (!canConfirm) return;
    encoder.recordHistory(`Décalage recopié sur ${filesLabel(selected.length + 1)}`);
    for (const t of selected) write(t.request, delayMs);
    encoder.log(`Décalage ${describeDelay(delayMs)} de « ${file.filename} » recopié sur ${filesLabel(selected.length)}`, "success");
    onapplied(selected.length);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); confirm(); }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<Modal title="Appliquer le décalage à la série" icon={Layers} size="md" width={560} height={520} resizable={{ minWidth: 400, minHeight: 300 }} dim {onclose}>
  <div class="ss">
    <p class="intro">
      {#if delayMs === 0}
        Le décalage de {what} est <strong>retiré</strong> de ce fichier et de la piste équivalente
      {:else}
        Décalage <strong>{describeDelay(delayMs)}</strong> de {what} appliqué à ce fichier et à la piste équivalente
      {/if}
      (même type, même langue) des fichiers cochés. Les répliques retouchées une à une ne sont pas recopiées.
    </p>

    <section class="sec">
      <div class="sec-h">
        <h3>Fichiers concernés</h3>
        {#if plan.targets.length > 0}
          <span class="tools">
            <Button variant="ghost" size="sm" onclick={() => setAll(true)} disabled={selected.length === plan.targets.length}>Tous</Button>
            <span aria-hidden="true">·</span>
            <Button variant="ghost" size="sm" onclick={() => setAll(false)} disabled={selected.length === 0}>Aucun</Button>
          </span>
        {/if}
      </div>
      {#if plan.targets.length > 0}
        <ul class="files" aria-label="Fichiers concernés">
          {#each plan.targets as t (t.file.path)}
            {@const on = isOn(t)}
            <li>
              <label class="row" class:row--off={!on} title={t.file.filename}>
                <input type="checkbox" checked={on} onchange={() => toggle(t.file.path)} />
                <span class="name">{t.file.filename}</span>
                {#if !t.sameLayout}
                  <span class="tag" title="Pistes disposées autrement : vérifiez que la même version est utilisée">pistes différentes</span>
                {/if}
              </label>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="state-msg">Aucun autre fichier prêt n'a de piste équivalente.</p>
      {/if}
    </section>

    {#if plan.blocked.length > 0 || plan.noTrack.length > 0}
      <section class="sec">
        <div class="sec-h"><h3>Fichiers ignorés</h3><span class="sec-n">{plan.blocked.length + plan.noTrack.length}</span></div>
        <ul class="files" aria-label="Fichiers ignorés">
          {#each plan.blocked as b (b.file.path)}
            <li class="row row--static" title={b.file.filename}>
              <span class="name">{b.file.filename}</span>
              <span class="reason">{DELAY_BLOCK_LABELS[b.reason]}</span>
            </li>
          {/each}
          {#each plan.noTrack as f (f.path)}
            <li class="row row--static" title={f.filename}>
              <span class="name">{f.filename}</span>
              <span class="reason">aucune piste équivalente</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if encoder.historyActive}
      <p class="hint">Annulable en une fois (Ctrl+Z).</p>
    {:else}
      <p class="hint hint--warn" title="L'historique est suspendu tant que des fichiers sont en file, en cours d'analyse ou en cours d'encodage.">
        Non annulable : fichiers en file ou en analyse.
      </p>
    {/if}
  </div>

  {#snippet footer()}
    <div class="ml-auto flex items-center gap-2">
      <Button size="md" variant="ghost" onclick={onclose}>Annuler</Button>
      <Button size="md" variant="primary" onclick={confirm} disabled={!canConfirm} title={canConfirm ? "Appliquer (Ctrl+Entrée)" : disabledReason}>
        Appliquer à {filesLabel(selected.length + 1)}
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .ss { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: var(--sp-6); }
  .intro { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-text); }
  .intro strong { font-weight: 600; font-variant-numeric: tabular-nums; }
  .sec { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-6); border-top: 1px solid var(--color-border); }
  .sec:first-of-type { padding-top: 0; border-top: 0; }
  .sec-h { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .sec-h h3 { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .sec-n { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .tools { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
  .tools :global(.btn) { min-height: 0; padding: 0 var(--sp-2); font-weight: 400; font-size: var(--fs-xs); color: var(--color-text); }
  .files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); font-size: var(--fs-xs); }
  .row input { flex-shrink: 0; }
  .name { flex: 1; min-width: 0; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row--off .name { color: var(--color-subtext); }
  .row--static { min-height: var(--ctl-h-sm); }
  .tag { flex: none; color: var(--color-warning); }
  .reason { flex: none; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }
  .state-msg { margin: 0; padding: var(--sp-4) 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint--warn { color: var(--color-warning); }
</style>
