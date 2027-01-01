<!--
  InspectorHeader — tête de l'inspecteur, façon fiche média (maquette 5).
    Image (Résumé, aperçu affiché) : le lecteur bord à bord, le titre de l'œuvre posé dessus ; au survol, au focus ou une
    fois la vidéo ouverte, les commandes du lecteur prennent sa place. Plusieurs fichiers : trois images de la sélection.
    Analyse en cours ou fichier illisible : même cadre, neutre, avec l'état au centre.
    Bandeau de 56 px (autres onglets, aperçu masqué, aucun fichier) : vignette, titre, sous-ligne.
  Actions, au même endroit dans les deux formes : ouvrir le dossier, fiche détaillée, menu « … » (Studio, réglages
  d'affichage, essai d'encodage, copier le chemin), replier l'inspecteur.
  Encodage en cours : une barre de 4 px dessous, visible sur tous les onglets ; les chiffres sont dans le Résumé.
  Titre et sous-ligne : #lib/inspector/mediaHead. Le nom exact du fichier source est en infobulle du bandeau et du
  bouton « Ouvrir le dossier » (jamais sur l'image : elle gênerait le lecteur), et dans Sortie.
-->
<script lang="ts">
  import { mediaTypeLabel } from "#lib/stores/files/personalVideo";
  import { shortcutLabel, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { CircleX, Clapperboard, Copy, Ellipsis, EyeOff, FlaskConical, Folder, Image, Maximize2, PanelRightClose } from "@lucide/svelte";
  import Loader from "#components/Loader.svelte";
  import { copyOnDblClick } from "#lib/actions/copyOnDblClick";
  import { canPlay } from "#lib/inspector/playerTracks";
  import { liveProgress } from "#lib/inspector/liveModel";
  import { mediaHead } from "#lib/inspector/mediaHead";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import type { AppFile } from "#lib/stores/types";
  import InspectorPlayer, { playsElsewhere } from "#components/player/InspectorPlayer.svelte";
  import MediaThumb from "./MediaThumb.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { revealPath } from "#lib/revealPath";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { appLog } from "#lib/stores/app/appLog";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { openStudio, studioUnavailableReason } from "#lib/sync/openStudio";
  import { inspectorPreview } from "#lib/stores/app/inspectorPreview.svelte";
  import { sampleEncode } from "#lib/stores/encoding/sampleEncode.svelte";

  type Props = {
    /** Fichiers ciblés (aucun = invite). */
    files: readonly AppFile[];
    /** État du fichier unique qui n'a encore rien à montrer. */
    blank?: "loading" | "error" | null;
    /** Forme réduite (bandeau). */
    band?: boolean;
    /** « Fiche » : ouvre la fiche détaillée du fichier (en place de la file), sur la section affichée. */
    onfiche?: () => void;
  };
  let { files, blank = null, band = false, onfiche }: Props = $props();

  const file = $derived(files.length === 1 ? files[0] : null);
  const path = $derived(file?.path ?? null);
  const head = $derived(mediaHead(files, file ? mediaTypeLabel(file) : ""));
  const tip = $derived(file ? `Fichier source : ${file.path}` : undefined);
  const away = $derived(!!file && playsElsewhere(file.path));
  /** Grande image : un fichier lisible, une sélection, ou un état à montrer au centre du cadre. */
  const hero = $derived(!band && files.length > 0 && (files.length > 1 || !!blank || (canPlay(file) && !away)));

  // Encodage en cours : même source que la ligne de la file (`encoder.progress`).
  const live = $derived(file?.status === "encoding" ? liveProgress(file, encoder.progress) : null);
  const sub = $derived.by(() => {
    if (blank === "error") return "Fichier illisible";
    if (blank === "loading") return "Analyse en cours…";
    if (!hero && file?.status === "encoding") return [`${encoder.paused ? "En pause" : "Encodage"}${live ? ` à ${Math.floor(live.percent)} %` : ""}`, head.sub].filter(Boolean).join(" · ");
    return head.sub;
  });

  // « Ouvrir le Studio » : caler l'audio et les sous-titres, ajouter un sous-titre (même chemin que le menu du fichier).
  const studioReason = $derived(file ? studioUnavailableReason(file, encoder.encoding) : "Fichier introuvable");

  // Menu « … » : ouvert sous le bouton, aligné sur son bord droit (bord de la fenêtre).
  let more = $state<{ x: number; y: number } | null>(null);
  function openMore(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    more = { x: r.right, y: r.bottom + 2 };
  }
  function act(fn: () => void) {
    more = null;
    fn();
  }

  async function copyPath() {
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      appLog(`Chemin copié : ${path}`, "info");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
    }
  }

  function openFolder() {
    if (!path) return;
    void revealPath(path);
  }
</script>

{#snippet actions()}
  <div class="ih-act" class:ih-act--over={hero}>
    {#if file}
      <Button variant="ghost" size="sm" class="ih-btn" title={`Ouvrir le dossier de « ${file.filename} »`} aria-label="Ouvrir le dossier du fichier" onclick={openFolder}>
        <Folder class="ico" aria-hidden="true" />
      </Button>
      {#if onfiche}
        <Button variant="ghost" size="sm" class="ih-btn" title="Ouvrir la fiche détaillée (double-clic sur le fichier)" aria-label="Ouvrir la fiche détaillée" onclick={onfiche}>
          <Maximize2 class="ico" aria-hidden="true" />
        </Button>
      {/if}
    {/if}
    {#if files.length > 0}
      <Button variant="ghost" size="sm" class="ih-btn" title="Plus d'actions" aria-label="Plus d'actions" aria-haspopup="menu"
        aria-expanded={!!more} onclick={openMore}>
        <Ellipsis class="ico" aria-hidden="true" />
      </Button>
    {/if}
    <!-- Replier l'inspecteur (comme la colonne de vues) : la file prend toute la largeur ; rouvert depuis la barre de la file. -->
    <Button variant="ghost" size="sm" class="ih-btn ih-collapse" title={withShortcut("Replier l'inspecteur", "toggle-inspector")}
      aria-label="Replier l'inspecteur" onclick={() => inspectorPanel.set(true)}>
      <PanelRightClose class="ico" aria-hidden="true" />
    </Button>
  </div>
{/snippet}

{#snippet text()}
  <h2 class="ih-title"><span class="ih-work">{head.title}</span>{#if head.episode}<span class="ih-ep">&nbsp;· {head.episode}</span>{/if}</h2>
  {#if sub}<p class="ih-sub">{sub}</p>{/if}
{/snippet}

<header class="ih">
  {#if hero}
    <div class="ih-hero">
      {#if blank}
        <div class="ih-still ih-still--blank">
          {#if blank === "error"}<CircleX class="ih-state" aria-hidden="true" />{:else}<Loader size={24} />{/if}
          <div class="ih-cap">{@render text()}</div>
        </div>
      {:else if file}
        <InspectorPlayer {file} caption={text} />
      {:else}
        <div class="ih-still ih-still--multi">
          {#each files.slice(0, 3) as f (f.path)}<MediaThumb file={f} />{/each}
          <div class="ih-cap ih-cap--over">{@render text()}</div>
        </div>
      {/if}
      {@render actions()}
    </div>
  {:else}
    <div class="ih-band" title={tip}>
      {#if files.length > 0}<span class="ih-thumb"><MediaThumb file={files[0]} /></span>{/if}
      <div class="ih-text" role="presentation" use:copyOnDblClick={{ text: () => (file ? [head.title, head.episode].filter(Boolean).join(" ") : ""), done: "Titre copié" }}>{@render text()}</div>
      {@render actions()}
    </div>
    {#if away && file && !band}<InspectorPlayer {file} />{/if}
  {/if}
  {#if file?.status === "encoding"}
    <span class="ih-bar" class:ih-bar--paused={encoder.paused} role="progressbar" aria-label="Avancement du fichier"
      aria-valuemin="0" aria-valuemax="100" aria-valuenow={live ? Math.round(live.percent) : undefined}>
      <span class="ih-fill progress-fill" style:transform="scaleX({(live?.percent ?? 0) / 100})"></span>
    </span>
  {/if}
</header>

{#if more}
  <Menu x={more.x} y={more.y} alignEnd label="Plus d'actions" onclose={() => (more = null)}>
    {#if file}
    <!-- Le Studio reste accessible ici (et par son raccourci). -->
    <MenuItem reserve="check" disabled={!!studioReason} note={studioReason ?? undefined}
      hint={shortcutLabel("open-studio") ?? undefined} onclick={() => act(() => { if (file) openStudio(file); })}>
      <Clapperboard class="ico-sm" aria-hidden="true" />Ouvrir le Studio
    </MenuItem>
    <MenuSeparator />
    {/if}
    <MenuItem checked={inspectorPreview.shown} checkbox onclick={() => act(() => inspectorPreview.toggle())}>
      <Image class="ico-sm" aria-hidden="true" />Afficher l'aperçu
    </MenuItem>
    <!-- Vaut aussi pour les vignettes de la file : reste actif quand l'aperçu de l'inspecteur est masqué.
         « Lot en cours » a son propre réglage (spoilerGuard.renderBlur). -->
    <MenuItem checked={spoilerGuard.blur} checkbox
      note="File et inspecteur · levé pendant la lecture" onclick={() => act(() => spoilerGuard.toggleBlur())}>
      <EyeOff class="ico-sm" aria-hidden="true" />Flouter les aperçus (anti-spoil)
    </MenuItem>
    {#if file}
    <MenuSeparator />
    <MenuItem reserve="check" disabled={file?.status !== "ready" || encoder.encoding || sampleEncode.running}
      note={file?.status !== "ready" ? "Fichier pas prêt" : encoder.encoding ? "Encodage en cours" : sampleEncode.running ? "Essai en cours" : undefined}
      onclick={() => act(() => { if (file) void sampleEncode.start(file.path); })}>
      <FlaskConical class="ico-sm" aria-hidden="true" />Lancer un essai d'encodage (30 s)
    </MenuItem>
    <MenuItem reserve="check" onclick={() => act(() => void copyPath())}>
      <Copy class="ico-sm" aria-hidden="true" />Copier le chemin
    </MenuItem>
    {/if}
  </Menu>
{/if}

<style>
  .ih { flex: none; min-width: 0; }
  /* Le titre cède la place en premier : l'épisode reste toujours lisible. */
  .ih-title { display: flex; margin: 0; min-width: 0; white-space: nowrap; font-weight: 600; }
  .ih-work { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .ih-ep { flex: none; }
  .ih-sub { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }

  /* ── Grande image ── */
  .ih-hero { position: relative; }
  .ih-hero .ih-title { font-family: var(--font-display); font-size: var(--fs-display); line-height: 1.3; }
  .ih-still { position: relative; overflow: hidden; width: 100%; aspect-ratio: 16 / 9; max-height: 36vh; }
  .ih-still--blank { display: flex; align-items: center; justify-content: center; background: var(--color-track); color: var(--color-text); }
  .ih-still--blank .ih-sub { color: var(--color-subtext); }
  .ih-still :global(.ih-state) { width: 28px; height: 28px; color: var(--color-danger); }
  .ih-still--multi { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; background: var(--color-border); }
  .ih-cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 0 var(--sp-6) var(--sp-5); }
  .ih-cap--over { padding-top: calc(var(--sp-7) * 2); background: var(--player-caption); color: var(--player-fg); }

  /* ── Bandeau : 56 px, vignette 16:9 bord à bord ── */
  .ih-band {
    box-sizing: border-box; display: flex; align-items: stretch; height: calc(var(--ctl-h-lg) + var(--sp-6));
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .ih-thumb { flex: none; height: 100%; aspect-ratio: 16 / 9; }
  .ih-text { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 var(--sp-5) 0 var(--sp-6); }
  .ih-band .ih-title { font-size: var(--fs-body-lg); line-height: 1.35; color: var(--color-text); user-select: text; }
  .ih-band .ih-sub { line-height: 1.35; color: var(--color-subtext); }

  /* ── Actions : icônes de 28 px ; sur l'image, posées sur un voile sombre fixe (lisible dans les deux modes) ── */
  .ih-act { flex: none; align-self: center; display: flex; gap: var(--sp-1); padding: var(--sp-1); margin-right: var(--sp-2); }
  .ih-act :global(.btn.ih-btn) { width: 28px; height: 28px; min-height: 0; min-width: 0; padding: 0; color: var(--color-subtext); }
  .ih-act :global(.btn.ih-btn:hover) { color: var(--color-text); }
  .ih-act--over {
    --color-text: var(--player-fg); --color-subtext: var(--player-fg); --hover-veil: var(--player-hover); --pressed-veil: var(--player-press);
    position: absolute; z-index: 4; top: var(--sp-4); right: var(--sp-4); margin: 0;
    border-radius: var(--r-ctl); background: var(--player-chip);
  }
  /* L'accent peut être presque noir en mode clair : l'anneau de focus prend la couleur du texte sur l'image. */
  .ih-act--over :global(.btn.ih-btn:focus-visible) { outline: 2px solid var(--player-fg); outline-offset: -2px; box-shadow: none; }

  /* ── Avancement du fichier ── */
  .ih-bar { display: block; height: var(--sp-2); overflow: hidden; background: var(--color-track); }
  .ih-fill { background: var(--color-accent-fill); }  /* remplissage : .progress-fill (app.css) */
  .ih-bar--paused .ih-fill { background: var(--color-warning); }
</style>
