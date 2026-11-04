<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import ShortcutKbd from "#components/ShortcutKbd.svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { autoAssignEntries, buildPresetMenuItems, presetButtonLabel } from "#lib/stores/app/presetsMenuModel";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { open } from "@tauri-apps/plugin-dialog";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import {
    Plus,
    File,
    FolderOpen,
    FolderInput,
    ChevronDown,
    Play,
    Pause,
    SkipForward,
    RotateCcw,
    X,
    Ellipsis,
    Captions,
  } from "@lucide/svelte";

  let scanning = $state(false);
  let scanFound = $state(0);

  // loadDirConfig() est appelé par Settings après sauvegarde via l'event ci-dessous.
  $effect(() => {
    function onConfigSaved() {
      encoder.loadDirConfig();
    }
    window.addEventListener("rencodex:config-saved", onConfigSaved);
    return () =>
      window.removeEventListener("rencodex:config-saved", onConfigSaved);
  });

  // ── Menus (<Menu> commun : même surface, même clavier que la barre de menus) ──
  type MenuKind = "add" | "preset" | "out" | "more";
  let menu = $state<{ kind: MenuKind; x: number; y: number } | null>(null);

  function toggle(kind: MenuKind, e: MouseEvent) {
    if (menu?.kind === kind) { menu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // « Plus » est collé au bord droit : le menu s'ouvre vers la gauche (alignEnd).
    menu = { kind, x: kind === "more" ? r.right : r.left, y: r.bottom + 2 };
  }
  const closeMenu = () => (menu = null);
  /** Ferme le menu puis lance l'action. */
  function act(fn: () => void | Promise<void>) {
    menu = null;
    void fn();
  }

  // ── Préréglage (même source et mêmes règles que Encodage › Presets de la barre de menus) ──
  const presetItems = $derived(
    buildPresetMenuItems(encoder.allEncodePresets(), encoder.activePresetId, encoder.assignMode, null),
  );
  /** Valeur affichée : preset actif, « Personnalisé », ou « Auto · Profils / Règles » en mode automatique. */
  const presetValue = $derived(presetButtonLabel(encoder.assignMode, presetItems));
  const autoEntries = $derived(autoAssignEntries(encoder.assignMode));
  /** Choisir un mode automatique : coché dans le menu, le bouton affiche « Auto · … ». */
  function pickAuto(mode: "profiles" | "rules") {
    menu = null;
    encoder.setAssignMode(mode);
  }
  /** Choisir un preset fixe quitte les modes automatiques (comme dans le menu Encodage). */
  function pickPreset(id: string) {
    menu = null;
    encoder.applyPreset(id);
    encoder.setAssignMode("none");
  }

  // ── Dossier de sortie ────────────────────────────────────────────────────
  /** Dernier segment d'un chemin (nom du dossier) et chemin parent, pour l'affichage du bouton de sortie. */
  function dirName(p: string): string {
    const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
    return parts[parts.length - 1] || p;
  }
  function dirParent(p: string): string {
    const t = p.replace(/[\\/]+$/, "");
    const i = Math.max(t.lastIndexOf("\\"), t.lastIndexOf("/"));
    return i > 0 ? t.slice(0, i) : "";
  }
  /** Séparateur du chemin affiché (\\ ou /), pour le rendre tel quel. */
  const sepOf = (p: string) => (p.includes("\\") ? "\\" : "/");
  function shortPath(p: string): string {
    if (!p) return "";
    const parts = p.split(/[\\/]/);
    if (p.length <= 48) return p;
    return "…/" + parts.slice(-2).join("/");
  }

  // Le dossier courant est toujours dans la liste (coché), même s'il n'est pas un prédéfini.
  let outputChoices = $derived.by(() => {
    const cur = encoder.outputDir;
    const presets = encoder.outputDirPresets;
    return cur && !presets.includes(cur) ? [cur, ...presets] : presets;
  });

  async function pickOutputDir() {
    const dir = await open({ directory: true, defaultPath: encoder.outputDir });
    if (dir && typeof dir === "string") setOutputDir(dir);
  }
  function setOutputDir(dir: string) {
    encoder.outputDir = dir;
    encoder.log(`Dossier de sortie : ${dir}`, "info");
  }

  // ── Ajout de fichiers ────────────────────────────────────────────────────
  async function pickFiles() {
    const result = await open({
      multiple: true,
      filters: [
        { name: "Vidéo", extensions: ["mp4", "mkv", "avi", "mov", "flv"] },
      ],
    });
    if (!result) return;
    await encoder.addFiles(Array.isArray(result) ? result : [result]);
  }

  async function pickFolder() {
    const folder = await open({ directory: true });
    if (!folder || typeof folder !== "string") return;
    scanning = true;
    scanFound = 0;
    const scanId = crypto.randomUUID();
    const unlisten = await listen<{
      scan_id: string;
      found: number;
      done: boolean;
    }>("scan-progress", (event) => {
      if (event.payload.scan_id !== scanId) return;
      scanFound = event.payload.found;
    });
    try {
      const paths = await invoke<string[]>("scan_folder", {
        folder,
        extensions: ["mp4", "mkv", "avi", "mov", "flv"],
        scanId,
      });
      if (paths.length === 0) {
        encoder.log(`Aucun fichier vidéo : ${folder}`, "warn");
        return;
      }
      await encoder.addFiles(paths);
    } catch (e) {
      encoder.log(`Erreur scan : ${e}`, "error");
    } finally {
      unlisten();
      scanning = false;
    }
  }

  // ── Actions d'encodage / extraction ──────────────────────────────────────
  let readyCount = $derived(
    encoder.files.filter((f) => f.status === "ready").length,
  );

  let encodeTargetCount = $derived(
    encoder.encodeSelectionMode && encoder.selectedForEncoding.size > 0
      ? encoder.selectedForEncoding.size
      : readyCount,
  );
  let canEncode = $derived(!encoder.encoding && !encoder.analysis.active && encodeTargetCount > 0);

  // Échecs d'encodage (hors erreurs d'analyse) + fichiers ignorés car leur sortie
  // existait déjà → bouton « Réessayer ».
  let failedCount = $derived(encoder.files.filter(isRetryable).length);
  // Plus rien à encoder mais des échecs : « Réessayer » prend la place de « Lancer ».
  let retryMode = $derived(
    !encoder.encoding && failedCount > 0 && encodeTargetCount === 0,
  );
  let encodeLabel = $derived(`Lancer (${encodeTargetCount})`);

  // Pourquoi « Lancer » est grisé (infobulle).
  let encodeDisabledReason = $derived.by(() => {
    if (encoder.encoding) return "Encodage en cours";
    const files = encoder.files;
    if (encoder.analysis.active || files.some((f) => f.status === "analysing")) return "Analyse des fichiers en cours…";
    if (files.length === 0) return "Aucun fichier : ajoutez des fichiers ou un dossier";
    if (encoder.encodeSelectionMode && encoder.selectedForEncoding.size === 0 && readyCount > 0)
      return "Aucun fichier sélectionné pour l'encodage";
    if (files.every((f) => f.status === "done")) return "Tous les fichiers sont déjà encodés";
    return "Aucun fichier prêt à encoder";
  });

  // « Suivant » n'a de sens que s'il reste d'autres fichiers dans le lot.
  let hasNextFile = $derived((encoder.progress?.file_total ?? 0) > 1);

  // Mêmes gardes que le clavier (ShortcutManager) via l'évènement commun.
  function run(id: string) {
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }
</script>

<!--
  FileToolbar — barre de commandes de l'Accueil, une seule ligne (fenêtre ≥ 1100 px : plus de repli sur 2 lignes).

  Hiérarchie, de gauche à droite, avec UN dialecte par rôle :
    commande secondaire  → <Button variant="secondary">   Ajouter ▾
    valeur (état)        → champ (fond --color-field)     Sortie : dossier ▾
    action rare          → <Button variant="ghost">       ⋯ (menu « Plus »)
    action principale    → <Button variant="primary">     Lancer (N)

  Le dernier emplacement (« slot », largeur constante) change de contenu sans rien décaler :
    Lancer (N)  →  Pause · Annuler · Suivant (pendant l'encodage)  →  Réessayer (N) (s'il ne reste que des échecs).
  L'extraction de sous-titres réutilise exactement la même grille (icône Captions devant le groupe).

  Les trois menus sont des <Menu> / <MenuItem> (comme la barre de menus et les menus contextuels) :
  même ombre, même survol, clavier, saisie de lettres, réglage « Animations › Menus ».
  « Vider la session » et « Palette de commandes » ne sont plus dans « Plus » : ils sont déjà dans la barre
  de titre (et au clavier). Pour les remettre, ajouter deux <MenuItem> qui appellent
  window.dispatchEvent(new CustomEvent("shortcut:clear-session")) et run("command-palette").
  Progression : bandeau du bas (ProgressStrip).
-->
<div class="tb-row">
  <!-- Source : un seul bouton, menu « fichiers / dossier » -->
  <Button
    variant="secondary"
    data-tour="add-files"
    disabled={encoder.encoding || scanning}
    aria-haspopup="menu"
    aria-expanded={menu?.kind === "add"}
    aria-label="Ajouter des fichiers ou un dossier"
    title={encoder.encoding
      ? "Indisponible pendant l'encodage"
      : scanning
        ? "Scan du dossier en cours…"
        : withShortcut("Ajouter des fichiers vidéo", "add-files")}
    onclick={(e) => toggle("add", e)}
  >
    {#if scanning}
      <Loader size={14} />
      <span>Scan…{scanFound > 0 ? ` ${scanFound}` : ""}</span>
    {:else}
      <Plus class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Ajouter</span>
      <ChevronDown class="w-3 h-3 shrink-0" aria-hidden="true" />
    {/if}
  </Button>

  <!-- Préréglage : champ de valeur (même gabarit que Sortie), entre la source et la destination. -->
  <div class="path-field preset-field" class:path-field--off={encoder.encoding} role="group" aria-label="Préréglage">
    <Button
      class="path-main"
      data-tour="preset"
      disabled={encoder.encoding}
      aria-haspopup="menu"
      aria-expanded={menu?.kind === "preset"}
      aria-label={`Préréglage : ${presetValue}. Choisir un préréglage`}
      title={encoder.encoding ? "Verrouillé pendant l'encodage" : `Préréglage : ${presetValue}`}
      onclick={(e) => toggle("preset", e)}
    >
      <span class="path-label">Préréglage</span>
      <span class="path-text"><span class="path-name preset-name">{presetValue}</span></span>
      <ChevronDown class="w-3 h-3 shrink-0 text-subtext2" aria-hidden="true" />
    </Button>
  </div>

  <!-- Destination : un champ-chemin (menu des dossiers prédéfinis) + bouton Parcourir collé, comme un champ « fichier ».
       Le préréglage se choisit ici ou dans Encodage › Presets. -->
  <div class="path-field" class:path-field--off={encoder.encoding} role="group" aria-label="Dossier de sortie">
    <Button
      class="path-main"
      data-tour="output-dir"
      disabled={encoder.encoding}
      aria-haspopup="menu"
      aria-expanded={menu?.kind === "out"}
      aria-label={`Dossier de sortie : ${encoder.outputDir || "aucun"}. Choisir un dossier prédéfini`}
      title={`${encoder.outputDir ? `Sortie : ${encoder.outputDir}` : "Choisir un dossier de sortie"}${withShortcut("", "cycle-output")}${encoder.encoding ? " — verrouillé pendant l'encodage" : ""}`}
      onclick={(e) => toggle("out", e)}
    >
      <FolderInput class="w-3.5 h-3.5 shrink-0 text-subtext2" aria-hidden="true" />
      <span class="path-label">Sortie</span>
      <span class="path-text">
        {#if encoder.outputDir}
          {#if dirParent(encoder.outputDir)}
            <span class="path-parent"><bdi>{dirParent(encoder.outputDir)}</bdi></span><span class="path-sep">{sepOf(encoder.outputDir)}</span>
          {/if}
          <span class="path-name">{dirName(encoder.outputDir)}</span>
        {:else}
          <span class="path-placeholder">Aucun dossier choisi</span>
        {/if}
      </span>
      <ChevronDown class="w-3 h-3 shrink-0 text-subtext2" aria-hidden="true" />
    </Button>
    <Button
      class="path-browse"
      disabled={encoder.encoding}
      aria-label="Parcourir…"
      title={encoder.encoding ? "Indisponible pendant l'encodage" : "Choisir un autre dossier…"}
      onclick={() => void pickOutputDir()}
    >
      <FolderOpen class="w-3.5 h-3.5" aria-hidden="true" />
    </Button>
  </div>

  <div class="tb-spacer"></div>

  <!-- Extraction en cours : même grille que l'encodage -->
  {#if encoder.extractingSubs}
    <div class="tb-ext">
      <Captions class="w-3.5 h-3.5 shrink-0 text-subtext2" aria-hidden="true" />
      <div class="tb-run" role="group" aria-label="Extraction des sous-titres">
        <Button
          variant="secondary"
          class="tb-ico"
          aria-label={encoder.extractPaused ? "Reprendre l'extraction" : "Mettre l'extraction en pause"}
          title={withShortcut(
            encoder.extractPaused ? "Reprendre l'extraction" : "Mettre l'extraction en pause",
            "pause-resume",
          )}
          onclick={() =>
            encoder.extractPaused
              ? encoder.resumeSubtitleExtraction()
              : encoder.pauseSubtitleExtraction()}
        >
          {#if encoder.extractPaused}<Play class="w-3.5 h-3.5" />{:else}<Pause class="w-3.5 h-3.5" />{/if}
        </Button>
        <Button
          variant="danger"
          class="tb-ico"
          aria-label="Annuler l'extraction"
          title="Annuler l'extraction"
          onclick={() => encoder.cancelSubtitleExtraction()}
        >
          <X class="w-3.5 h-3.5" />
        </Button>
        <Button
          variant="secondary"
          class="tb-ico"
          aria-label="Suivant"
          title="Ignorer ce fichier et passer au suivant"
          onclick={() => encoder.skipSubtitleExtraction()}
        >
          <SkipForward class="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  {/if}

  <!-- Actions rares -->
  <Button
    variant="ghost"
    class="tb-more"
    aria-haspopup="menu"
    aria-expanded={menu?.kind === "more"}
    aria-label="Plus d'actions"
    title="Plus d'actions"
    onclick={(e) => toggle("more", e)}
  >
    <Ellipsis class="w-3.5 h-3.5" />
    {#if failedCount > 0 && !encoder.encoding}<span class="tb-dot" aria-hidden="true"></span>{/if}
  </Button>

  <!-- Action principale : « Lancer » devient « Pause · Annuler · Suivant » (largeur constante) -->
  <div class="tb-run">
    {#if encoder.encoding}
      <Button
        variant="secondary"
        class="tb-ico"
        aria-label={encoder.paused ? "Reprendre" : "Pause"}
        title={withShortcut(
          encoder.paused ? "Reprendre l'encodage" : "Mettre en pause",
          "pause-resume",
        )}
        onclick={() =>
          encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding()}
      >
        {#if encoder.paused}<Play class="w-3.5 h-3.5" />{:else}<Pause class="w-3.5 h-3.5" />{/if}
      </Button>
      <Button
        variant="danger"
        class="tb-ico"
        aria-label="Annuler"
        title="Annuler l'encodage"
        onclick={() => encoder.cancelEncoding()}
      >
        <X class="w-3.5 h-3.5" />
      </Button>
      {#if hasNextFile}
        <Button
          variant="secondary"
          class="tb-ico"
          aria-label="Suivant"
          disabled={encoder.paused}
          title={encoder.paused ? "Reprenez l'encodage pour passer au fichier suivant" : "Ignorer ce fichier et passer au suivant"}
          onclick={() => encoder.skipEncoding()}
        >
          <SkipForward class="w-3.5 h-3.5" />
        </Button>
      {/if}
    {:else if retryMode}
      <Button
        variant="primary"
        class="tb-wide"
        title={withShortcut(
          `Relancer les ${failedCount} fichier${failedCount > 1 ? "s" : ""} en échec`,
          "start-encoding",
        )}
        onclick={() => encoder.retryFailed()}
      >
        <RotateCcw class="w-3.5 h-3.5 shrink-0" />
        <span>Réessayer ({failedCount})</span>
      </Button>
    {:else}
      <Button
        variant="primary"
        class="tb-wide"
        data-tour="encode"
        disabled={!canEncode}
        title={canEncode ? withShortcut(encodeLabel, "start-encoding") : encodeDisabledReason}
        onclick={() => encoder.startEncoding()}
      >
        <Play class="w-3.5 h-3.5 shrink-0" fill="currentColor" stroke="none" />
        <span>{encodeLabel}</span>
      </Button>
    {/if}
  </div>
</div>

<!-- ── Menus ─────────────────────────────────────────────────────────────── -->
{#if menu?.kind === "preset"}
  <Menu x={menu.x} y={menu.y} anchor="element" label="Préréglage" onclose={closeMenu}>
    {#each autoEntries as a (a.mode)}
      <MenuItem checked={a.checked} reserve="icon" onclick={() => pickAuto(a.mode)}>{a.label}</MenuItem>
    {/each}
    <MenuSeparator />
    {#each presetItems as p (p.id)}
      {@const PIcon = presetIconByKey(p.iconKey)?.component}
      {#if p.readOnly}
        <MenuItem readonly checked={true} reserve="icon">{p.label}</MenuItem>
        <MenuSeparator />
      {:else}
        <MenuItem checked={p.active} reserve={PIcon ? undefined : "icon"} onclick={() => pickPreset(p.id)}>
          {#if PIcon}<PIcon class="w-3.5 h-3.5 shrink-0" />{/if}
          {p.label}
        </MenuItem>
      {/if}
    {/each}
  </Menu>
{/if}
{#if menu?.kind === "add"}
  <Menu x={menu.x} y={menu.y} anchor="element" label="Ajouter" onclose={closeMenu}>
    <MenuItem onclick={() => act(pickFiles)}>
      <File class="w-3.5 h-3.5 shrink-0" />
      Ouvrir des fichiers…
      <ShortcutKbd id="add-files" />
    </MenuItem>
    <MenuItem onclick={() => act(pickFolder)}>
      <FolderOpen class="w-3.5 h-3.5 shrink-0" />
      Ouvrir un dossier…
      <ShortcutKbd id="scan-folder" />
    </MenuItem>
  </Menu>
{:else if menu?.kind === "out"}
  <Menu x={menu.x} y={menu.y} anchor="element" label="Dossier de sortie" width={360} onclose={closeMenu}>
    {#each outputChoices as dir (dir)}
      <MenuItem checked={dir === encoder.outputDir} title={dir} onclick={() => act(() => setOutputDir(dir))}>
        <span class="out-item">{shortPath(dir)}</span>
      </MenuItem>
    {/each}
    {#if outputChoices.length > 0}<MenuSeparator />{/if}
    <MenuItem onclick={() => act(pickOutputDir)}>
      <FolderOpen class="w-3.5 h-3.5 shrink-0" />
      Parcourir…
    </MenuItem>
  </Menu>
{:else if menu?.kind === "more"}
  <Menu x={menu.x} y={menu.y} alignEnd label="Plus d'actions" onclose={closeMenu}>
    <MenuItem
      disabled={encoder.encoding || failedCount === 0}
      title={encoder.encoding ? "Indisponible pendant l'encodage" : failedCount === 0 ? "Aucun fichier en échec" : undefined}
      onclick={() => act(() => encoder.retryFailed())}
    >
      <RotateCcw class="w-3.5 h-3.5 shrink-0" />
      Réessayer les échecs{failedCount > 0 ? ` (${failedCount})` : ""}
    </MenuItem>
    <MenuItem
      disabled={encoder.encoding}
      title={encoder.encoding ? "Indisponible pendant l'encodage" : undefined}
      onclick={() => act(() => run("extract-subs"))}
    >
      <Captions class="w-3.5 h-3.5 shrink-0" />
      Extraire les sous-titres…
      <ShortcutKbd id="extract-subs" />
    </MenuItem>
  </Menu>
{/if}

<style>
  /* ── Rangée unique ──────────────────────────── */
  .tb-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: var(--sp-3);
    --tb-slot: 112px; /* largeur de l'emplacement d'action (tient « Lancer (999) ») */
  }
  .tb-spacer { flex: 1 1 0; min-width: 0; }

  /* ── Emplacement d'action : largeur constante, rien ne bouge quand son contenu change ── */
  .tb-run {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    width: var(--tb-slot);
    flex-shrink: 0;
  }
  .tb-ext { display: flex; align-items: center; gap: var(--sp-3); flex-shrink: 0; }
  /* Les boutons sont des <Button> : on cible leur racine via :global (le style des variantes reste dans app.css). */
  :global(.btn.tb-wide) { flex: 1 1 0; min-width: 0; padding-inline: var(--sp-3); }
  :global(.btn.tb-ico) { flex: 1 1 0; min-width: 0; padding: 0; }

  /* « Plus » : carré discret, pastille d'avertissement s'il reste des échecs. */
  :global(.btn.tb-more) { position: relative; flex-shrink: 0; width: var(--ctl-h-md); padding: 0; }
  .tb-dot {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--color-warning);
  }

  /* ── Sortie : champ-chemin (fond « champ », bordure fixe) = [ Sortie · chemin ▾ | Parcourir ] ──
     Les deux <Button> internes perdent fond et bordure : le conteneur porte l'apparence du champ. */
  .path-field {
    display: flex;
    align-items: stretch;
    flex: 0 1 auto;
    min-width: 200px;
    max-width: 520px;
    height: var(--ctl-h-md);
    overflow: hidden;
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl);
  }
  .path-field--off { opacity: 0.38; }
  .path-field :global(.btn:disabled) { opacity: 1; cursor: not-allowed; }
  .path-field :global(.btn) { min-height: 0; height: 100%; background-color: transparent; border: 0; border-radius: 0; }
  :global(.btn.path-main) { flex: 1 1 auto; min-width: 0; justify-content: flex-start; padding: 0 var(--sp-4); color: var(--color-text); font-weight: 400; }
  :global(.btn.path-browse) { flex: 0 0 auto; width: var(--ctl-h-md); padding: 0; color: var(--color-subtext); border-left: 1px solid var(--color-border2); }
  :global(.btn.path-browse:hover:not(:disabled)) { color: var(--color-text); }
  .path-label { flex-shrink: 0; padding-right: var(--sp-4); border-right: 1px solid var(--color-border2); font-size: var(--fs-xs); color: var(--color-subtext2); line-height: 1.6; }
  .path-text { display: flex; align-items: baseline; min-width: 0; flex: 1; overflow: hidden; text-align: left; white-space: nowrap; }
  .path-parent { min-width: 0; overflow: hidden; text-overflow: ellipsis; direction: rtl; color: var(--color-subtext); }
  .path-sep { flex-shrink: 0; color: var(--color-subtext2); }
  .path-name { flex-shrink: 0; max-width: 60%; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
  .path-placeholder { color: var(--color-subtext2); }
  /* Préréglage : s'adapte (ellipse) avant de rogner le chemin de sortie, plancher 140 px pour tenir à 1100 px. */
  .path-field.preset-field { min-width: 140px; max-width: 220px; }
  .preset-name { flex-shrink: 1; max-width: 100%; min-width: 0; }
  .out-item { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>