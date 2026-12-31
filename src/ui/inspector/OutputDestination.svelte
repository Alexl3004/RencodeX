<!--
  OutputDestination — « Destination » de l'onglet Sortie : dossier de sortie et, pour un fichier seul, rangement en bibliothèque.
  Dossier : celui de la barre d'outils, ou un dossier propre aux fichiers (`file.output_dir`, `encoder.setFileOutputDir`) ; ne change
  jamais le nom. Sur une sélection, il s'applique aussitôt à tous les fichiers modifiables, en une seule entrée d'historique.
  Bibliothèque : `encoder.setFileLibrary` / `setFileLibraryType` ; la destination affichée est calculée par Rust (même fonction que
  le rangement réel).
-->
<script lang="ts">
  import { slide } from "svelte/transition";
  import { invoke } from "@tauri-apps/api/core";
  import { open } from "@tauri-apps/plugin-dialog";
  import { RotateCcw } from "@lucide/svelte";
  import { Button, FolderLink, Menu, MenuItem, Note, Select } from "#components/base";
  import { lockedNote } from "#lib/inspector/liveModel";
  import { motionMs } from "#lib/motion";
  import { profileLabel, resolveLibraryType } from "#lib/stores/encoding/contentProfiles";
  import { cleanLibraryDir, fileLibraryMode, libraryJobFor } from "#lib/stores/encoding/librarySort";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { cleanDir, effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import type { AppFile, LibraryCustomTypeId, LibraryFileMode, LibraryPreview } from "#lib/stores/types";
  import ConfigRow from "./ConfigRow.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import PathField from "./PathField.svelte";

  let { files }: { files: readonly AppFile[] } = $props();

  const file = $derived(files.length === 1 ? files[0] : null);

  async function pickDir(start: string): Promise<string | null> {
    const dir = await open({ directory: true, defaultPath: start || encoder.outputDir || undefined });
    return dir && typeof dir === "string" ? dir : null;
  }

  // ── Dossier ──
  const editable = $derived(files.filter((f) => encoder.canSetFileOutputDir(f)));
  const dirLocked = $derived(encoder.encoding || editable.length === 0);
  const dirs = $derived([...new Set(files.map((f) => effectiveOutputDir(f, encoder.outputDir)))]);
  const dir = $derived(dirs.length === 1 ? dirs[0] : "");
  const ownDir = $derived(editable.some((f) => cleanDir(f.output_dir) !== null));

  /** `null` = retour au dossier de la barre d'outils. */
  function setDir(next: string | null) {
    if (dirLocked) return;
    const paths = editable.map((f) => f.path);
    const who = file ? `« ${file.filename} »` : filesLabel(paths.length);
    encoder.recordHistory(`Dossier de sortie de ${who}`);
    encoder.setFileOutputDir(paths, next);
    encoder.log(next ? `Dossier de sortie de ${who} : ${next}` : `Dossier de sortie par défaut rétabli pour ${who}`, "success");
  }
  function onCommitDir(next: string) {
    if (!next) { if (ownDir) setDir(null); return; }
    if (next !== dir) setDir(next);
  }
  async function onPickDir() {
    const next = await pickDir(dir);
    if (next) setDir(next);
  }

  // ── Bibliothèque (fichier seul) ──
  // Le rangement général peut être coupé : « Automatique » seul laisserait croire que le fichier sera rangé.
  const LIB_OPTIONS = $derived<{ value: LibraryFileMode; label: string }[]>([
    { value: "auto", label: encoder.librarySort.enabled ? "Automatique" : "Selon les réglages (désactivé)" },
    { value: "off", label: "Ne pas ranger" },
    { value: "custom", label: "Dossier choisi" },
  ]);
  const libMode = $derived<LibraryFileMode>(file ? fileLibraryMode(file) : "auto");
  const libDir = $derived(file ? cleanLibraryDir(file.library_dir) : null);
  const libLocked = $derived(!file || encoder.encoding || !encoder.canSetFileLibrary(file));
  let preview = $state<LibraryPreview | null>(null);
  let seq = 0;
  // Une réponse périmée est ignorée.
  $effect(() => {
    if (!file) { preview = null; return; }
    const job = libraryJobFor($state.snapshot(file), $state.snapshot(encoder.librarySort));
    const fileName = file.output_name || file.filename;
    const mine = ++seq;
    invoke<LibraryPreview>("preview_library_path", { job, fileName })
      .then((r) => { if (mine === seq) preview = r; })
      .catch((e) => { if (mine === seq) preview = { status: "kept", reason: String(e) }; });
  });
  const previewText = $derived(
    !preview ? "…"
    : preview.status === "ok" ? `Rangé dans ${preview.path ?? preview.dir ?? ""}`
    : preview.status === "kept" ? `Non rangé : ${preview.reason ?? "réglage incomplet"}`
    : libMode === "off" ? "Le fichier reste dans le dossier de sortie."
    : encoder.librarySort.enabled ? "Ce fichier ne sera pas rangé." : "Rangement désactivé dans Encodage › Rangement.",
  );

  function onLibMode(mode: LibraryFileMode) {
    if (!file || libLocked || mode === libMode) return;
    if (mode === "custom") {
      // Sans dossier connu, on en demande un ; annulé = le mode ne change pas.
      void (async () => {
        const next = libDir ?? (await pickDir(dir));
        if (next && file) setLibDir(next);
      })();
      return;
    }
    encoder.setFileLibrary([file.path], mode);
    encoder.log(mode === "off" ? `« ${file.filename} » ne sera pas rangé en bibliothèque` : `Rangement automatique rétabli pour « ${file.filename} »`, "success");
  }
  function setLibDir(next: string) {
    if (!file || libLocked) return;
    encoder.setFileLibrary([file.path], "custom", next);
    encoder.log(`Bibliothèque de « ${file.filename} » : ${next}`, "success");
  }
  function onCommitLibDir(next: string) {
    if (!file || libLocked) return;
    if (!next) encoder.setFileLibrary([file.path], "auto");
    else if (next !== libDir) setLibDir(next);
  }
  async function onPickLibDir() {
    const next = await pickDir(libDir ?? dir);
    if (next) setLibDir(next);
  }

  // Type de bibliothèque : un type personnalisé affecté à la main passe avant les règles et la détection.
  const customTypes = $derived(encoder.librarySort.custom_types);
  const typeId = $derived<LibraryCustomTypeId | null>(file?.library_type ?? null);
  const typeOwn = $derived(typeId ? (customTypes.find((t) => t.id === typeId) ?? null) : null);
  const typeManual = $derived(!!typeOwn?.enabled);
  const autoType = $derived.by(() => {
    if (!file) return "";
    const r = resolveLibraryType(file, { customTypes, manual: null });
    return `Automatique (${profileLabel(r.ref, customTypes)}${r.source === "rule" ? ", par une règle" : ""})`;
  });
  let typeMenu = $state<{ x: number; y: number } | null>(null);
  function toggleTypes(e: MouseEvent) {
    if (typeMenu) { typeMenu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    typeMenu = { x: r.left, y: r.bottom + 2 };
  }
  function onType(id: LibraryCustomTypeId | null) {
    typeMenu = null;
    if (!file || libLocked || id === typeId) return;
    encoder.setFileLibraryType([file.path], id);
    const name = id ? (customTypes.find((t) => t.id === id)?.name ?? id) : null;
    encoder.log(name ? `Type de bibliothèque de « ${file.filename} » : ${name}` : `Type de bibliothèque automatique rétabli pour « ${file.filename} »`, "success");
  }

  const lockText = $derived(
    !dirLocked && (!file || !libLocked) ? ""
    : startRecapUi.current ? (file ? "Pendant la revue, la destination se change dans la revue : menu « … » de la ligne du fichier." : "Pendant la revue, la destination se change dans la revue.")
    : !file ? "Encodage en cours ou terminé : la destination n'est plus modifiable."
    : lockedNote(file.status) ?? (
      file.status === "done" ? "Fichier terminé : sa destination ne change plus."
      : encoder.encoding ? "Un autre encodage est en cours : la destination sera modifiable à la fin du lot."
      : "La destination se choisit quand le fichier est prêt à encoder."),
  );
</script>

{#snippet dirActions()}
  {#if ownDir}
    <Button size="sm" variant="ghost" disabled={dirLocked} onclick={() => setDir(null)} title="Revenir au dossier de la barre d'outils">
      <RotateCcw class="ico" aria-hidden="true" /> Dossier par défaut
    </Button>
  {/if}
{/snippet}

<ConfigSection title="Destination" actions={dirActions} flush>
  <ConfigRow label="Dossier" control>
    <span class="od-line">
      <PathField class="min-w-0 flex-1" value={dirs.length > 1 ? `${dirs.length} dossiers différents` : dir} editValue={dir} disabled={dirLocked} openOnCtrlClick={dirs.length === 1} onCommit={onCommitDir} />
      <Button size="md" variant="secondary" disabled={dirLocked} onclick={onPickDir}>Choisir…</Button>
    </span>
  </ConfigRow>
  {#if file}
    <ConfigRow label="Bibliothèque" control>
      <Select class="w-full" aria-label="Rangement en bibliothèque" options={LIB_OPTIONS} value={libMode} disabled={libLocked} onchange={onLibMode} />
    </ConfigRow>
    {#if libMode === "custom"}
      <div transition:slide={{ duration: motionMs(120) }}>
        <ConfigRow label="" control>
          <span class="od-line">
            <PathField class="min-w-0 flex-1" value={libDir ?? ""} placeholder="Choisir un dossier" disabled={libLocked} openOnCtrlClick onCommit={onCommitLibDir} />
            <Button size="md" variant="secondary" disabled={libLocked} onclick={onPickLibDir}>Choisir…</Button>
          </span>
        </ConfigRow>
      </div>
    {/if}
    {#if customTypes.length > 0 || typeId}
      <ConfigRow label="Type" control>
        <Button size="md" variant="secondary" class="min-w-0" aria-haspopup="menu" aria-expanded={!!typeMenu} disabled={libLocked} onclick={toggleTypes}>{typeManual ? typeOwn?.name : autoType}</Button>
      </ConfigRow>
      {#if typeId && !typeManual}
        <div class="od-note"><Note tone="warn">Le type choisi pour ce fichier n'existe plus ou est désactivé : la détection s'applique.</Note></div>
      {/if}
    {/if}
    <div class="od-note"><FolderLink class="min-w-0" path={preview?.status === "ok" ? (preview.dir ?? "") : ""} title={previewText}>{previewText}</FolderLink></div>
  {/if}
  {#if lockText}<div class="od-note"><Note>{lockText}</Note></div>{/if}
</ConfigSection>

{#if typeMenu}
  <Menu x={typeMenu.x} y={typeMenu.y} onclose={() => (typeMenu = null)} label="Type de bibliothèque du fichier" width={260}>
    <MenuItem checked={!typeManual} onclick={() => onType(null)}>{autoType}</MenuItem>
    {#each customTypes.filter((t) => t.enabled) as t (t.id)}
      <MenuItem checked={typeManual && typeId === t.id} onclick={() => onType(t.id)}>{t.name}</MenuItem>
    {/each}
  </Menu>
{/if}

<style>
  .od-line { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .od-line :global(.pf-view), .od-line :global(.ctl-input) { flex: 1 1 auto; height: var(--ctl-h-md); min-height: var(--ctl-h-md); }
  .od-note { padding: var(--sp-2) var(--sp-6); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
</style>
