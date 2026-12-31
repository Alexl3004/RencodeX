<!--
  ExtractionDrawer — panneau latéral d'extraction de sous-titres.
  Non modal : la table reste utilisable. D2 : le panneau est une colonne du layout (à droite de l'inspecteur,
  voir +page.svelte) : il POUSSE le contenu au lieu de le recouvrir ; la largeur est prise sur la table.
  Ouvert depuis la barre d'outils, le menu contextuel ou le raccourci clavier.
  Deux cases en haut (sous-titres, réglages), leur contenu dessous, et un pied fixe : choix → progression → bilan.
-->
<script lang="ts">
  import { Button, StatStrip, type StatCell } from "#components/base";
  import { plural } from "#lib/utils";
  import { tick } from "svelte";
  import { X } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { fileName } from "#lib/stores/extraction/extractionModel";
  import { trackId } from "#lib/stores/extraction/extraction.types";
  import { buildList, isPickable, settingsCell } from "#lib/stores/extraction/extractionView";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import ExtractionFoot from "./ExtractionFoot.svelte";
  import ExtractionList from "./ExtractionList.svelte";
  import ExtractionOptions from "./ExtractionOptions.svelte";

  let panel = $state<HTMLElement | null>(null);
  let titleEl = $state<HTMLElement | null>(null);
  let opener: HTMLElement | null = null;

  const phase = $derived(extraction.phase);
  const paused = $derived(phase === "paused");
  /** En cours OU en pause : le lot n'est pas terminé, les réglages restent verrouillés. */
  const running = $derived(phase === "running" || paused);
  const c = $derived(extraction.counts);
  const prog = $derived(extraction.progress);

  const list = $derived.by(() => {
    const files = new Map(filesStore.files.map((f) => [f.path, f]));
    return buildList(extraction.plan, (p) => files.get(p));
  });
  const tracks = $derived(extraction.plan.flatMap((f) => f.tracks.map((track) => ({ path: f.path, track }))));
  const chosen = $derived(tracks.filter((r) => extraction.isSelected(r.path, r.track)));
  const picked = $derived(new Set(chosen.map((r) => trackId(r.path, r.track.key))));
  const example = $derived(chosen[0] ? fileName(chosen[0].track.out_path) : "");

  let cell = $state<"subs" | "settings">("subs");
  const cells = $derived.by((): StatCell<"subs" | "settings">[] => {
    const total = extraction.plan.length;
    const [value, detail] = running
      ? [prog ? `${prog.fileIndex} sur ${plural(prog.fileTotal, "fichier")}` : "Démarrage…", paused ? "en pause" : "extraction en cours"]
      : phase === "done" ? ["Terminé", extraction.summary?.cancelled ? "arrêté avant la fin" : plural(new Set(Object.keys(extraction.statuses).map((id) => id.split("::")[0])).size, "fichier traité", "fichiers traités")]
      : total === 0 ? [phase === "probing" ? "Analyse…" : "Aucun", ""]
      : [c.selected > 0 ? `${c.selected} à extraire` : "Rien de coché", `sur ${plural(tracks.filter((r) => isPickable(r.track)).length, "disponible")}`];
    return [
      { id: "subs", label: "Sous-titres", value, detail },
      { id: "settings", label: "Réglages", ...settingsCell({ ...extraction.options, zip: extraction.local.zip && c.selected > 1 }) },
    ];
  });
  // La liste montre l'avancement : y revenir au lancement.
  $effect(() => { if (running) cell = "subs"; });

  // Focus : sur le titre à l'ouverture, rendu au déclencheur à la fermeture.
  $effect(() => {
    if (extraction.open) {
      opener = (document.activeElement as HTMLElement) ?? null;
      void tick().then(() => titleEl?.focus());
    } else if (opener) {
      opener.isConnected && opener.focus?.();
      opener = null;
    }
  });

  function onKeydown(e: KeyboardEvent) {
    if (!extraction.open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      extraction.close(); // ferme le panneau ; l'extraction continue (Annuler dans la barre)
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && phase === "ready" && c.selected > 0) {
      e.preventDefault();
      void extraction.start();
    }
  }

  const live = $derived(
    running && prog
      ? `${paused ? "Extraction en pause" : "Extraction"} : fichier ${prog.fileIndex + 1} sur ${prog.fileTotal}`
      : phase === "done" && extraction.summary
        ? `Extraction terminée : ${plural(extraction.summary.ok, "extrait")}, ${plural(extraction.summary.errors, "échec")}`
        : "",
  );
</script>

<svelte:window onkeydown={onKeydown} />

{#if extraction.open}
  <div
    bind:this={panel}
    class="drawer"
    role="dialog"
    aria-modal="false"
    aria-labelledby="extraction-title"
  >
   <div class="drawer-inner">
    <header class="head">
      <h2 id="extraction-title" tabindex="-1" bind:this={titleEl}>Extraire les sous-titres</h2>
      <Button variant="ghost" size="sm" class="icon-btn" aria-label="Fermer le panneau (Échap)" onclick={() => extraction.close()}>
        <X class="ico" aria-hidden="true" />
      </Button>
    </header>

    <div class="sr-only" role="status" aria-live="polite">{live}</div>

    <StatStrip fill items={cells} label="Extraction de sous-titres" value={cell} onpick={(id) => (cell = id)}>
      {#if cell === "settings"}
        <ExtractionOptions disabled={running || phase === "done"} {example} />
      {:else if phase === "probing" && extraction.plan.length === 0}
        <div class="skeletons" aria-busy="true" aria-label="Analyse des fichiers…">
          <div class="skeleton sk"></div><div class="skeleton sk"></div><div class="skeleton sk sk--short"></div>
        </div>
      {:else if extraction.probeError}
        <div class="empty empty--err">{extraction.probeError}</div>
      {:else if extraction.plan.length === 0}
        <div class="empty">Sélectionnez des fichiers dans la liste pour voir leurs sous-titres.</div>
      {:else}
        <ExtractionList {list} {picked} locked={running || phase === "done"} />
      {/if}
    </StatStrip>

    <ExtractionFoot />
   </div>
  </div>
{/if}

<style>
  /* Colonne du layout (plus d'ancrage absolu) : prend sa largeur d'un coup (un seul recalcul de la file et de
     l'inspecteur, au lieu d'un par image) ; seul le contenu arrive en fondu (opacity, composité). Fermeture instantanée. */
  .drawer { flex: 0 0 auto; min-height: 0; overflow: hidden; background: var(--color-layer-1); border-left: 1px solid var(--color-border); }
  .drawer-inner {
    width: clamp(360px, 34vw, 460px); height: 100%; display: flex; flex-direction: column;
    animation: motion-fade calc(0.12s * var(--motion-scale, 1)) ease-out backwards;
  }
  .head { flex: none; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-4) var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .head h2 { flex: 1; margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); outline: none; }
  .head :global(.btn.icon-btn) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .head :global(.btn.icon-btn:hover) { color: var(--color-text); }
  .empty { padding: var(--sp-7) var(--sp-5); text-align: center; font-size: var(--fs-sm); color: var(--color-subtext); }
  .empty--err { color: var(--color-danger); }
  .skeletons { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-5); }
  .sk { height: 44px; }
  .sk--short { width: 70%; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
