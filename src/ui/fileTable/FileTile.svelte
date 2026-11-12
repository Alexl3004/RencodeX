<!--
  FileTile — tuile de la vue GRILLE de la file (direction Studio). Un <Button> (pas de div cliquable) :
    vignette 16:9 (vraie image, via le store `thumbnails` → commande `generate_thumbnail`, demandée à l'apparition de la
    tuile), nom de sortie sur une ligne, méta « S02E04 · 1080p · 47m » ;
    état : liseré d'accent si sélectionnée / sous le curseur, pastille sombre en haut à droite : le MÊME signal que la
    ligne de liste (pickStatusSignal : erreur, vérification, préréglage manquant, copie conseillée…), sinon gain, ignoré…,
    barre de progression fine en bas de l'image pendant l'encodage.
  Clic, Ctrl/Maj+clic, double-clic, menu contextuel : gestionnaires de FileTable, les MÊMES que pour les lignes.
-->
<script lang="ts">
  import { CircleCheck, CircleX, ImageOff, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { thumbnails } from "#lib/stores/app/thumbnails.svelte";
  import { thumbAt, tileMeta } from "#lib/fileTable/gridModel";
  import { getStatusLabel } from "#lib/fileTable/statusView";
  import { sizeDeltaText } from "#lib/stores/encoding/sizeGuard";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { pickStatusSignal, signalReplacesStatusText } from "#lib/fileTable/rowSignals";
  import { getCodecBadge, getCopyWarning } from "#lib/fileTable/statusView";
  import { summarizeFailure } from "#lib/stores/encoding/errorExplain";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";

  type Props = {
    file: AppFile;
    isCurrentEncoding: boolean;
    isPending: boolean;
    isFocused: boolean;
    onclick: (e: MouseEvent, file: AppFile) => void;
    ondblclick: (e: MouseEvent, file: AppFile) => void;
    oncontextmenu: (e: MouseEvent, file: AppFile) => void;
  };
  let { file, isCurrentEncoding, isPending, isFocused, onclick, ondblclick, oncontextmenu }: Props = $props();

  const selected = $derived(
    encoder.selectedForEncoding.has(file.path) || encoder.selectedForState.has(file.path) || encoder.selectedForExtraction.has(file.path),
  );
  const thumb = $derived(thumbnails.get(file.path));
  const analysed = $derived(file.status !== "pending" && file.status !== "analysing");
  const meta = $derived(tileMeta(file));
  const name = $derived(file.output_name + file.output_ext);

  // Signal d'alerte : même calcul et même priorité que la ligne de liste (FileListRow).
  const settings = $derived(encoder.settingsFor(file.preset_id));
  const copyWarn = $derived(getCopyWarning(file, settings.videoMode, appearance.codecAlert, settings.videoCodec));
  const presetCell = $derived(filePresetCell(encoder.filePresetState(file), "", null));
  const signal = $derived(
    pickStatusSignal({
      status: file.status,
      failure: file.status === "error" && file.error_msg !== undefined ? summarizeFailure(file.error_msg) : null,
      verify: file.result?.verify,
      presetMissing: presetCell.missing,
      presetMissingMessage: presetCell.title,
      copyWarn,
      codecBadge: getCodecBadge(file, settings),
      trackWarning: null,
    }),
  );
  const shownSignal = $derived(signal && signalReplacesStatusText(file, isCurrentEncoding) ? signal : null);

  /** Pastille d'état : seulement quand il y a quelque chose à dire (un fichier prêt n'en a pas). */
  const badge = $derived.by((): { tone: "danger" | "warn" | "success" | "muted"; text: string; title?: string } | null => {
    if (shownSignal) return { tone: shownSignal.tone === "danger" ? "danger" : "warn", text: shownSignal.label, title: shownSignal.message };
    if (file.status === "error") return { tone: "danger", text: "Erreur" };
    if (file.status === "done" && file.result) {
      const g = sizeDeltaText(file.result.original_mb, file.result.encoded_mb);
      return { tone: "success", text: g === "—" ? "Terminé" : g };
    }
    if (file.status === "skipped" || file.status === "cancelled") return { tone: "warn", text: getStatusLabel(file.status, false, false) };
    if (file.status === "analysing") return { tone: "muted", text: "Analyse…" };
    if (isPending || file.status === "queued") return { tone: "muted", text: "En file" };
    return null;
  });
  const percent = $derived(isCurrentEncoding && encoder.progress ? Math.max(0, Math.min(100, encoder.progress.percent)) : null);

  /** Demande la vignette quand la tuile entre à l'écran (fichier analysé) ; annule si elle en sort avant son tour. */
  function visible(node: HTMLElement) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) {
          if (analysed) thumbnails.request(file.path, thumbAt(file.duration_secs));
        } else if (thumbnails.get(file.path)?.status === "loading") {
          thumbnails.cancel(file.path);
        }
      }
    }, { rootMargin: "200px" });
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
</script>

<Button
  variant="ghost"
  class="tile {selected ? 'tile--sel' : ''} {isFocused ? 'tile--focus' : ''} {isCurrentEncoding ? 'tile--run' : ''} {copyWarn?.tint ? 'tile--warn' : ''}"
  data-file-path={file.path}
  aria-pressed={selected}
  title={name}
  onclick={(e) => onclick(e, file)}
  ondblclick={(e) => ondblclick(e, file)}
  oncontextmenu={(e) => oncontextmenu(e, file)}
>
  <span class="tile-img" use:visible>
    {#if thumb?.status === "ok"}
      <img src={thumb.src} alt="" draggable="false" />
    {:else if thumb?.status === "error"}
      <ImageOff class="tile-ph" aria-hidden="true" />
    {:else if thumb?.status === "loading"}
      <Loader size={16} stroke={2} color="var(--color-subtext)" />
    {/if}
    {#if badge}
      <span class="tile-badge tile-badge--{badge.tone}" title={badge.title}>
        {#if badge.tone === "danger"}<CircleX class="ico-sm" aria-hidden="true" />{:else if badge.tone === "warn"}<TriangleAlert class="ico-sm" aria-hidden="true" />{:else if badge.tone === "success"}<CircleCheck class="ico-sm" aria-hidden="true" />{/if}
        {badge.text}
      </span>
    {/if}
    {#if percent !== null}
      <span class="tile-prog" role="progressbar" aria-label="Encodage" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(percent)}>
        <span class="tile-prog-fill" style:width="{percent}%"></span>
      </span>
    {/if}
  </span>
  <span class="tile-name">{name}</span>
  {#if meta.info || meta.size}
    <span class="tile-meta">
      <span class="tile-info">{meta.info}</span>
      {#if meta.size}<span class="tile-size">{meta.size}</span>{/if}
    </span>
  {/if}
</Button>

<style>
  :global(.btn.tile) {
    display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; gap: var(--sp-2);
    width: 100%; height: auto; min-height: 0; padding: var(--sp-2); border: 0; border-radius: var(--r-card);
    text-align: left; font-weight: 400;
  }
  .tile-img {
    position: relative; display: flex; align-items: center; justify-content: center;
    aspect-ratio: 16 / 9; width: 100%; overflow: hidden;
    border-radius: var(--r-ctl); background: var(--color-layer-2);
    color: var(--color-subtext);
  }
  .tile-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile-img :global(.tile-ph) { width: 20px; height: 20px; }
  /* Sélection / curseur clavier : liseré d'accent autour de l'image (pas de fond teinté). */
  :global(.btn.tile--sel) .tile-img,
  :global(.btn.tile--focus) .tile-img { outline: 2px solid var(--color-accent); outline-offset: 0; }
  :global(.btn.tile--run) .tile-img { outline: 1px solid var(--color-accent); }
  /* Copie conseillée (source déjà HEVC / AV1) : liseré d'alerte, comme la teinte de la ligne en liste ; la sélection l'emporte. */
  :global(.btn.tile--warn:not(.tile--sel, .tile--focus)) .tile-img { outline: 1px solid var(--color-warning); }

  .tile-badge {
    position: absolute; top: var(--sp-2); right: var(--sp-2);
    display: inline-flex; align-items: center; gap: var(--sp-1);
    padding: 0 var(--sp-3); height: 18px; border-radius: var(--r-ctl);
    background: var(--scrim); font-size: var(--fs-2xs); line-height: 18px; color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
  .tile-badge--danger { color: var(--color-danger); }
  .tile-badge--warn { color: var(--color-warning); }
  .tile-badge--success { color: var(--color-success); }
  .tile-prog { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--scrim); }
  .tile-prog-fill { display: block; height: 100%; background: var(--color-accent); transition: width calc(0.3s * var(--motion-scale, 1)) ease-out; }

  .tile-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 var(--sp-1); }
  /* Méta : infos à gauche (tronquées si besoin), taille épinglée à droite, toujours visible. */
  .tile-meta { display: flex; align-items: baseline; gap: var(--sp-3); min-width: 0; padding: 0 var(--sp-1); }
  .tile-info { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tile-size { flex: none; white-space: nowrap; }
  .tile-name { font-size: var(--fs-sm); color: var(--color-text); }
  .tile-meta { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
</style>
