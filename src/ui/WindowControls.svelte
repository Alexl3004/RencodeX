<!--
  WindowControls — boutons Réduire / Agrandir / Fermer façon Windows 11.
  La fenêtre n'a plus de cadre natif (decorations: false) : ce composant les remplace.
  Glyphes : Segoe Fluent Icons (Windows 11). Fermer passe par CloseRequested côté Rust
  (confirmation si un encodage est en cours).
  Snap Layouts : WebView2 empêche Windows de reconnaître notre bouton Agrandir. Après SNAP_HOVER_MS de survol, on
  demande donc au backend d'ouvrir le panneau des dispositions (Win+Z simulé, commande `show_snap_layouts`). Une fois
  par survol, seulement si la fenêtre a le focus ; le panneau se ferme par un clic ailleurs ou Échap.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { invoke } from "@tauri-apps/api/core";

  let maximized = $state(false);

  async function refresh() {
    try { maximized = await getCurrentWindow().isMaximized(); } catch { /* hors Tauri */ }
  }

  onMount(() => {
    void refresh();
    let un: (() => void) | undefined;
    getCurrentWindow().onResized(() => { void refresh(); }).then((f) => (un = f)).catch(() => {});
    return () => un?.();
  });

  // Délai de survol avant d'ouvrir les dispositions (proche du délai natif de Windows 11).
  const SNAP_HOVER_MS = 400;
  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  function snapArm() {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => {
      if (document.hasFocus()) invoke("show_snap_layouts").catch(() => {});
    }, SNAP_HOVER_MS);
  }
  function snapCancel() { clearTimeout(snapTimer); }
  onMount(() => snapCancel);

  const minimize = () => void getCurrentWindow().minimize().catch(() => {});
  const toggleMax = () => void getCurrentWindow().toggleMaximize().catch(() => {});
  const close = () => void getCurrentWindow().close().catch(() => {});
</script>

<div class="wc" role="group" aria-label="Fenêtre">
  <!-- style-allow : bouton de légende natif Windows (glyphe Segoe Fluent, Snap) --><button type="button" class="wc-btn" onclick={minimize} aria-label="Réduire" tabindex="-1">&#xE921;</button>
  <!-- style-allow : bouton de légende natif Windows (Agrandir, menu Snap au survol) --><button
    type="button"
    class="wc-btn"
    onclick={toggleMax}
    onpointerenter={snapArm}
    onpointerleave={snapCancel}
    onpointerdown={snapCancel}
    aria-label={maximized ? "Restaurer" : "Agrandir"}
    tabindex="-1"
  >
    {maximized ? "\uE923" : "\uE922"}
  </button>
  <!-- style-allow : bouton de légende natif Windows (glyphe Segoe Fluent) --><button type="button" class="wc-btn wc-close" onclick={close} aria-label="Fermer" tabindex="-1">&#xE8BB;</button>
</div>

<style>
  .wc { display: flex; align-self: stretch; flex-shrink: 0; }
  .wc-btn {
    width: 46px;
    border: none;
    border-radius: 0;
    background: transparent;
    color: var(--color-text);
    font-family: "Segoe Fluent Icons", "Segoe MDL2 Assets", sans-serif;
    font-size: 10px;
    line-height: 1;
    cursor: default;
    transition: background calc(0.08s * var(--motion-scale, 1));
  }
  .wc-btn:hover { background: color-mix(in srgb, var(--color-text) 10%, transparent); }
  .wc-btn:active { background: color-mix(in srgb, var(--color-text) 6%, transparent); }
  .wc-close:hover { background: var(--color-close); color: var(--color-on-danger); }
  .wc-close:active { background: var(--color-close-active); color: var(--color-on-danger); }
</style>
