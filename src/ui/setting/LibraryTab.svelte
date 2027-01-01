<!--
  LibraryTab — Encodage › Rangement : tri automatique du fichier ENCODÉ. En tête, l'état, le profil et l'interrupteur ; puis deux
  onglets : types de contenu (où ira le fichier pris en exemple, la liste, les réglages du type choisi) et cas particuliers.
  « Régler en détail… », double-clic ou Entrée ouvrent la configuration complète d'un type (LibraryTypeEditor, à la place de
  la page). Chaque type est indépendant des autres. Tout s'applique tout de suite.
-->
<script lang="ts">
  import { LIBRARY_HELP } from "#lib/ui/settingsHelp";
  import { invoke } from "@tauri-apps/api/core";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { Check, ChevronDown, ChevronUp, Download, Ellipsis, FolderTree, Pencil, Plus, Power, Trash2, Upload } from "@lucide/svelte";
  import { untrack } from "svelte";
  import { Button, Field, Menu, MenuItem, MenuSeparator, Segmented, Select, Switch } from "#components/base";
  import WindowBody from "#components/windows/WindowBody.svelte";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServiceLine from "./service/ServiceLine.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import { useExampleDestination } from "#lib/encoding/encodingExample.svelte";
  import { libraryJobFor } from "#lib/stores/encoding/librarySort";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { LIBRARY_TABS, type LibraryTabId } from "#lib/ui/windowTabs";
  import { libraryTab } from "#lib/ui/settingCells";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AppFile, LibraryExistsPolicy, LibraryPreview, LibraryReviewMode, LibraryTypeRef, NoSeasonPolicy, TitleSource } from "#lib/stores/types";
  import {
    EXISTS_OPTIONS, LIBRARY_CUSTOM_TYPES_MAX, LIBRARY_LAYOUTS, NO_SEASON_OPTIONS, REVIEW_OPTIONS, defaultLibrarySortConfig,
    isDefaultLibrarySortConfig, libraryTypeEntries, validateLibraryTypeName, type LibraryLayoutId, type LibraryTypeEntry,
  } from "#lib/stores/encoding/librarySort";
  import {
    TITLE_SOURCE_CHOICES, addCustomType, asksAboutSeason, detectTypeLayout, exampleJobForType, moveCustomType, removalSummary, removeCustomType,
    rootProblem, typeLabel, withTypeEnabled, withTypeLayout, withTypeRoot,
  } from "#lib/stores/app/libraryWizardModel";
  import { applyLibraryTypesImport, exportLibraryType, exportLibraryTypes, readLibraryTypesFromDisk } from "#lib/actions/libraryTypeTransfer.svelte";
  import type { LibraryTypeEntry as TypeFileEntry } from "#lib/stores/prefs/libraryTypeTransfer";
  import {
    createLibraryProfile, deleteLibraryProfile, exportLibraryProfiles, importLibraryProfiles, missingActiveRoots,
    profileSwitchBlocked, readLibraryProfilesFromDisk, renameLibraryProfileTo, switchToLibraryProfile,
  } from "#lib/actions/libraryProfiles.svelte";
  import {
    LIBRARY_PROFILES_MAX, LIBRARY_PROFILE_NAME_MAX, activeLibraryProfile, libraryConfigRoots, libraryProfileConfig,
    validateLibraryProfileName, type LibraryProfilesFile,
  } from "#lib/stores/encoding/libraryProfiles";
  import LibraryTypeEditor from "./LibraryTypeEditor.svelte";
  import PickListModal, { type PickItem } from "#components/modals/PickListModal.svelte";

  let cfg = $derived(encoder.librarySort);
  let entries = $derived(libraryTypeEntries(cfg));
  let rootMsg = $derived(cfg.root.trim() ? rootProblem(cfg) : null);
  const sorted = $derived(entries.filter((e) => e.rule.enabled));

  let tab = $state<LibraryTabId>("types");
  // Réglage choisi dans la palette, la recherche ou le menu : ouvre l'onglet qui le contient.
  $effect(() => {
    const p = windows.pendingAnchor;
    const wanted = p?.id === "settings-library" ? libraryTab(p.anchor) : null;
    if (wanted) untrack(() => { tab = wanted; editing = null; });
  });

  /** Type en cours de configuration (`null` = la liste). */
  let editing = $state<LibraryTypeRef | null>(null);
  let selected = $state<LibraryTypeRef | null>(null);
  let menu = $state<{ x: number; y: number; entry: LibraryTypeEntry } | null>(null);

  // ── Fichier pris en exemple ──────────────────────────────────────────────
  const dest = useExampleDestination();
  /** Type reconnu par les mêmes règles que le rangement réel. */
  const exampleType = $derived(exampleFile.file ? (libraryJobFor(exampleFile.file as AppFile, cfg).profile as LibraryTypeRef) : null);
  const goesTo = $derived.by(() => {
    const p = dest.current;
    if (!exampleFile.file || !p) return null;
    return p.status === "ok" ? { dir: p.dir ?? p.path ?? "", ok: true } : { dir: p.status === "kept" && p.reason ? `Reste dans le dossier de sortie : ${p.reason}` : "Reste dans le dossier de sortie", ok: false };
  });

  // ── Type choisi dans la liste (celui du fichier pris en exemple au départ) ─
  const shown = $derived(entries.find((e) => e.ref === selected) ?? entries.find((e) => e.ref === exampleType) ?? entries[0]);
  let typeExample = $state.raw<LibraryPreview | null>(null);
  let exampleSeq = 0;
  $effect(() => {
    const { job, fileName } = exampleJobForType(shown.ref, $state.snapshot(cfg));
    const mine = ++exampleSeq;
    // L'exemple se lit aussi quand le rangement ou ce type est coupé.
    job.config = withTypeEnabled({ ...job.config, enabled: true }, shown.ref, true);
    invoke<LibraryPreview>("preview_library_path", { job, fileName })
      .then((r) => { if (mine === exampleSeq) typeExample = r; })
      .catch(() => { if (mine === exampleSeq) typeExample = null; });
  });

  // ── Affichage d'une ligne ────────────────────────────────────────────────
  const NONE = "—";
  function layoutLabel(ref: LibraryTypeRef): string {
    const id = detectTypeLayout(cfg, ref);
    return id === "custom" ? "Personnalisé" : (LIBRARY_LAYOUTS.find((l) => l.id === id)?.label ?? id);
  }
  /** Dossier racine effectif (propre au type, sinon commun) et origine. */
  function folderOf(e: LibraryTypeEntry): { path: string; own: boolean } {
    const own = e.rule.root.trim();
    return own ? { path: own, own: true } : { path: cfg.root.trim(), own: false };
  }
  const rulesOf = (e: LibraryTypeEntry) => cfg.custom_types.find((t) => t.id === e.ref)?.rules.length ?? 0;

  // ── Actions ──────────────────────────────────────────────────────────────
  const edit = (e: LibraryTypeEntry) => { menu = null; selected = e.ref; editing = e.ref; };
  function exportRow(e: LibraryTypeEntry) { menu = null; void exportLibraryType(e.ref); }
  function toggle(e: LibraryTypeEntry, on: boolean) { menu = null; encoder.setLibrarySort(withTypeEnabled(cfg, e.ref, on)); }
  function move(e: LibraryTypeEntry, delta: -1 | 1) {
    menu = null;
    if (!e.builtin) encoder.setLibrarySort(moveCustomType(cfg, e.ref as `ct_${string}`, delta));
  }
  async function remove(e: LibraryTypeEntry) {
    menu = null;
    const rm = removalSummary(cfg, e.ref as `ct_${string}`);
    if (!rm) return;
    const ok = await ask(rm.message, { title: `Supprimer « ${rm.name} » ?`, kind: "warning", okLabel: "Supprimer", cancelLabel: "Annuler" });
    if (ok) encoder.setLibrarySort(removeCustomType(cfg, e.ref as `ct_${string}`));
  }
  function onRowKey(ev: KeyboardEvent, e: LibraryTypeEntry) {
    if (ev.target !== ev.currentTarget) return;
    if (ev.key === "Enter") { ev.preventDefault(); edit(e); }
    else if (ev.key === " ") { ev.preventDefault(); selected = e.ref; }
    else if (ev.key === "ContextMenu" || (ev.key === "F10" && ev.shiftKey)) {
      ev.preventDefault();
      const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      menu = { x: r.left + 24, y: r.bottom, entry: e };
    }
  }

  // ── Nouveau type ─────────────────────────────────────────────────────────
  let creating = $state(false);
  let newName = $state("");
  let newLayout = $state<LibraryLayoutId>("by_category");
  let newError = $state<string | null>(null);
  let newProblem = $derived.by(() => {
    if (!newName.trim()) return null;
    const v = validateLibraryTypeName(newName, cfg.custom_types);
    return v.ok ? null : v.message;
  });
  function submitCreate() {
    const r = addCustomType(cfg, newName, newLayout);
    if (!r.ok) { newError = r.message; return; }
    encoder.setLibrarySort(r.config);
    creating = false; newName = ""; newError = null;
    selected = r.id; editing = r.id; // on enchaîne sur sa configuration
  }

  async function browse(from: string, apply: (dir: string) => void) {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const dir = await dialog.open({ directory: true, defaultPath: from.trim() || undefined });
      if (dir && typeof dir === "string") apply(dir);
    } catch (e) {
      console.warn("[library] sélection de dossier impossible", e);
    }
  }
  async function resetAll() {
    const ok = await ask("Tri désactivé, racines vides, types personnalisés supprimés.", {
      title: "Réinitialiser la bibliothèque ?", kind: "warning", okLabel: "Réinitialiser", cancelLabel: "Annuler",
    });
    if (ok) { encoder.setLibrarySort(defaultLibrarySortConfig()); editing = null; selected = null; }
  }

  // ── Profils de rangement ─────────────────────────────────────────────────
  // Un profil = toute la config de cette page. L'actif est celui de l'encodage ; changer = échanger les configs.
  let profiles = $derived(encoder.libraryProfiles);
  let active = $derived(activeLibraryProfile(profiles));
  let switchBlocked = $derived(profileSwitchBlocked());
  /** Menu « Profil » de l'en-tête. */
  let profileMenu = $state<{ x: number; y: number } | null>(null);

  /** Formulaire en ligne : nouveau profil (copie de l'actif ou vide) ou renommage de l'actif. */
  let profileForm = $state<{ mode: "copy" | "empty" | "rename"; name: string } | null>(null);
  let profileFormProblem = $derived.by(() => {
    if (!profileForm || !profileForm.name.trim()) return null;
    const v = validateLibraryProfileName(profiles, profileForm.name, profileForm.mode === "rename" ? active.id : undefined);
    return v.ok ? null : v.message;
  });
  function openProfileForm(mode: "copy" | "empty" | "rename") {
    profileMenu = null;
    profileForm = { mode, name: mode === "rename" ? active.name : "" };
  }
  function submitProfileForm() {
    if (!profileForm || !profileForm.name.trim() || profileFormProblem) return;
    const err = profileForm.mode === "rename"
      ? renameLibraryProfileTo(active.id, profileForm.name)
      : createLibraryProfile(profileForm.name, profileForm.mode === "copy" ? active.id : null);
    if (err) { encoder.log(err, "error"); return; }
    profileForm = null;
    editing = null;
    selected = null;
  }
  function openProfileMenu(ev: MouseEvent) {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    profileMenu = profileMenu ? null : { x: r.right, y: r.bottom + 4 };
  }
  let typesMenu = $state<{ x: number; y: number } | null>(null);
  function pickProfile(id: string) {
    profileMenu = null;
    if (switchToLibraryProfile(id)) { editing = null; selected = null; profileForm = null; }
  }

  // Racines du profil actif introuvables (disque externe débranché…) : vérifiées après la frappe.
  let missingRoots = $state<string[]>([]);
  $effect(() => {
    void libraryConfigRoots(cfg).join("|");
    const t = setTimeout(() => { void missingActiveRoots().then((m) => (missingRoots = m)); }, 400);
    return () => clearTimeout(t);
  });

  // ── Choix avant un export / import par lot ───────────────────────────────
  type Pick =
    | { kind: "export-profiles" }
    | { kind: "import-profiles"; file: LibraryProfilesFile }
    | { kind: "export-types" }
    | { kind: "import-types"; entries: TypeFileEntry[] };
  let pick = $state<Pick | null>(null);

  function rootOf(c: { root: string }): string { return c.root.trim() || "aucune racine"; }
  let pickItems = $derived.by<PickItem[]>(() => {
    if (!pick) return [];
    switch (pick.kind) {
      case "export-profiles":
        return profiles.items.map((i) => ({
          id: i.id, label: i.id === active.id ? `${i.name} (actif)` : i.name,
          detail: rootOf(libraryProfileConfig(profiles, cfg, i.id) ?? cfg),
        }));
      case "import-profiles":
        return pick.file.profiles.map((p, i) => ({ id: String(i), label: p.name, detail: rootOf(p.config) }));
      case "export-types":
        return entries.map((e) => ({ id: e.ref, label: e.label, detail: e.builtin ? "intégré" : "personnalisé" }));
      case "import-types":
        return pick.entries.map((e, i) => ({
          id: String(i), label: e.type.name,
          detail: e.builtin ? "remplace le réglage actuel" : "ajouté", warn: !!e.builtin,
        }));
    }
  });
  const PICK_TEXT: Record<Pick["kind"], { title: string; verb: string; noun: [string, string] }> = {
    "export-profiles": { title: "Exporter des profils", verb: "Exporter", noun: ["profil", "profils"] },
    "import-profiles": { title: "Importer des profils", verb: "Importer", noun: ["profil", "profils"] },
    "export-types":    { title: "Exporter des types", verb: "Exporter", noun: ["type", "types"] },
    "import-types":    { title: "Importer des types", verb: "Importer", noun: ["type", "types"] },
  };

  async function startProfilesImport() {
    const file = await readLibraryProfilesFromDisk();
    if (file) pick = { kind: "import-profiles", file };
  }
  async function startTypesImport() {
    const list = await readLibraryTypesFromDisk();
    if (!list) return;
    if (list.length === 1) { const ref = await applyLibraryTypesImport(list); if (ref) selected = ref; }
    else pick = { kind: "import-types", entries: list };
  }
  async function confirmPick(ids: string[]) {
    const p = pick;
    pick = null;
    if (!p) return;
    if (p.kind === "export-profiles") void exportLibraryProfiles(ids);
    else if (p.kind === "import-profiles") importLibraryProfiles(p.file, ids.map(Number));
    else if (p.kind === "export-types") void exportLibraryTypes(entries.filter((e) => ids.includes(e.ref)).map((e) => e.ref));
    else { const ref = await applyLibraryTypesImport(p.entries.filter((_, i) => ids.includes(String(i)))); if (ref) selected = ref; }
  }
</script>

{#if editing}
  <!-- Éditeur d'un type : page qui défile seule (la fenêtre est une page « desktop » sans défilement). -->
  <WindowBody dense fit>
    <div class="lib-editor">
      {#key editing}
        <LibraryTypeEditor typeRef={editing} onclose={() => (editing = null)} />
      {/key}
    </div>
  </WindowBody>
{:else}
  <ServicePage label="Rangement" tabs={LIBRARY_TABS} {tab} ontab={(id) => (tab = id)} idPrefix="library" example>
    {#snippet header()}
      <ServiceHeader
        title={cfg.enabled ? "Le rangement est activé" : "Le rangement est coupé"}
        detail={!cfg.enabled ? "Les fichiers restent dans le dossier de sortie" : goesTo ? `Fichier choisi : ${goesTo.ok ? `ira dans ${goesTo.dir}` : "reste dans le dossier de sortie"}` : "Seul le dossier change, le nom du fichier vient du Nommage"}
        color="var(--color-{!cfg.enabled ? 'subtext' : missingRoots.length ? 'warning' : 'success'})"
        alert={cfg.enabled && missingRoots.length > 0
          ? { title: `${missingRoots.length > 1 ? "Dossiers introuvables" : "Dossier introuvable"} : ${missingRoots.join(", ")}.`, text: "Disque débranché ? Les fichiers concernés ne pourront pas être rangés.", tone: "warning" }
          : null}
      >
        {#snippet mark()}<FolderTree class="ico" />{/snippet}
        {#snippet actions()}
          {#if profileForm}
            <Field class="w-48" value={profileForm.name} spellcheck="false" maxlength={LIBRARY_PROFILE_NAME_MAX}
              placeholder={profileForm.mode === "rename" ? "Nom du profil" : "Nom du nouveau profil"} title={profileFormProblem ?? undefined}
              invalid={!!profileFormProblem} aria-label={profileForm.mode === "rename" ? "Nouveau nom du profil" : "Nom du nouveau profil"}
              oninput={(e) => { if (profileForm) profileForm.name = (e.target as HTMLInputElement).value; }}
              onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") submitProfileForm(); if (e.key === "Escape") profileForm = null; }} />
            <Button variant="primary" disabled={!profileForm.name.trim() || !!profileFormProblem} title={profileFormProblem ?? undefined} onclick={submitProfileForm}>
              {profileForm.mode === "rename" ? "Renommer" : profileForm.mode === "copy" ? "Créer la copie" : "Créer un profil vide"}
            </Button>
            <Button variant="ghost" onclick={() => (profileForm = null)}>Annuler</Button>
          {:else}
            <Button variant="secondary" aria-haspopup="menu" aria-expanded={!!profileMenu} title="Un profil garde toute la configuration de cette page" onclick={openProfileMenu}>Profil : {active.name}<ChevronDown class="ico" aria-hidden="true" /></Button>
          {/if}
          <Segmented options={[{ id: "on", label: "Activé" }, { id: "off", label: "Coupé" }]} value={cfg.enabled ? "on" : "off"} onchange={(v) => encoder.patchLibrarySort({ enabled: v === "on" })} label="Rangement automatique" />
        {/snippet}
        {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => (tab = "types")}>Voir les types</Button>{/snippet}
      </ServiceHeader>
    {/snippet}

    {#if tab === "types"}
      <ServiceGrid cols="stack">
        <ServicePanel title="Le fichier choisi">
          <ServiceLine label="Nom de sortie">{#if exampleFile.file}<span>{exampleFile.file.output_name || exampleFile.file.filename}</span>{:else}<span class="hint">Ajoutez un fichier à la file pour voir où il ira</span>{/if}</ServiceLine>
          <ServiceLine label="Ira dans">
            {#if goesTo}<b>{goesTo.dir}</b>{#if exampleType}<span class="hint">Reconnu comme {typeLabel(cfg, exampleType)}</span>{/if}{:else}<span class="hint">{exampleFile.file ? "…" : "—"}</span>{/if}
          </ServiceLine>
        </ServicePanel>
        <ServiceGrid>
          <ServicePanel title="Types de contenu" note="{sorted.length} sur {entries.length} rangé{sorted.length > 1 ? 's' : ''}">
            <ul class="types" aria-label="Types de contenu">
              {#each entries as e (e.ref)}
                {@const f = folderOf(e)}
                <li class={["type", shown.ref === e.ref && "type--on"]} oncontextmenu={(ev) => { ev.preventDefault(); selected = e.ref; menu = { x: ev.clientX, y: ev.clientY, entry: e }; }}>
                  <Switch checked={e.rule.enabled} label={`Ranger : ${e.label}`} onchange={(v) => toggle(e, v)} />
                  <Button variant="ghost" class="type-main" aria-pressed={shown.ref === e.ref} title="Double-clic : régler en détail"
                    onclick={() => (selected = e.ref)} ondblclick={() => edit(e)} onkeydown={(ev: KeyboardEvent) => onRowKey(ev, e)}>
                    <span class={["type-text", !e.rule.enabled && "type-off"]}>{e.label}<small>{e.rule.enabled ? layoutLabel(e.ref) : "Reste dans le dossier de sortie"}{#if !e.builtin}, {rulesOf(e) ? `personnalisé, ${rulesOf(e)} règle${rulesOf(e) > 1 ? "s" : ""}` : "personnalisé, choisi à la main"}{/if}</small></span>
                    <span class={["type-path", e.rule.enabled && !f.path && cfg.enabled && "warn"]} title={f.path}>{f.path || "Aucun dossier"}</span>
                  </Button>
                </li>
              {/each}
            </ul>
            <div class="foot">
              {#if creating}
                <Field class="w-48" value={newName} placeholder="Ex. Documentaire" spellcheck="false" maxlength={40}
                  invalid={!!newProblem || !!newError} aria-label="Nom du nouveau type"
                  oninput={(e) => { newName = (e.target as HTMLInputElement).value; newError = null; }}
                  onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && newName.trim() && !newProblem) submitCreate(); if (e.key === "Escape") creating = false; }} />
                <Select class="w-48" options={fromSegments(LIBRARY_LAYOUTS.map((l) => ({ id: l.id, label: l.label })))} value={newLayout} aria-label="Schéma de départ"
                  onchange={(id) => (newLayout = id as LibraryLayoutId)} />
                <Button variant="primary" disabled={!newName.trim() || !!newProblem} onclick={submitCreate}>Créer</Button>
                <Button variant="ghost" onclick={() => (creating = false)}>Annuler</Button>
                <span class="warn" aria-live="polite">{newProblem ?? newError ?? ""}</span>
              {:else}
                <Button variant="secondary" disabled={cfg.custom_types.length >= LIBRARY_CUSTOM_TYPES_MAX} onclick={() => { creating = true; newName = ""; newError = null; }}>Créer un type…</Button>
                <Button variant="ghost" aria-label="Importer ou exporter des types" title="Importer ou exporter des types" aria-haspopup="menu" aria-expanded={!!typesMenu}
                  onclick={(ev: MouseEvent) => { const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(); typesMenu = typesMenu ? null : { x: r.left, y: r.bottom + 4 }; }}><Ellipsis class="ico" /></Button>
              {/if}
            </div>
          </ServicePanel>

          <ServicePanel title="Type « {shown.label} »" note="Ne vaut que pour ce type">
            <ServiceRow label="Dossier" detail={folderOf(shown).own ? "Propre à ce type" : "Vide : la racine commune"}>
              <Field mono class="path-input" value={shown.rule.root} placeholder={cfg.root.trim() || "Racine commune"} spellcheck="false" aria-label="Dossier du type {shown.label}"
                oninput={(e) => encoder.setLibrarySort(withTypeRoot(cfg, shown.ref, (e.target as HTMLInputElement).value))} />
              <Button variant="secondary" aria-label="Parcourir, dossier du type" onclick={() => void browse(folderOf(shown).path, (d) => encoder.setLibrarySort(withTypeRoot(cfg, shown.ref, d)))}>Parcourir</Button>
            </ServiceRow>
            <ServiceRow label="Rangement">
              <Select class="w-48" value={detectTypeLayout(cfg, shown.ref)} aria-label="Rangement du type {shown.label}"
                options={[...LIBRARY_LAYOUTS.map((l) => ({ value: l.id as string, label: l.label })), ...(detectTypeLayout(cfg, shown.ref) === "custom" ? [{ value: "custom", label: "Personnalisé" }] : [])]}
                onchange={(id) => { if (id && id !== "custom") encoder.setLibrarySort(withTypeLayout(cfg, shown.ref, id as LibraryLayoutId)); }} />
            </ServiceRow>
            <ServiceRow label="Exemple"><b class={["ex", typeExample?.status !== "ok" && "hint"]}>{typeExample?.status === "ok" ? (typeExample.dir ?? typeExample.path) : folderOf(shown).path ? (typeExample?.reason ?? "…") : "Choisissez un dossier"}</b></ServiceRow>
            <ServiceRow label="Racine commune" help={LIBRARY_HELP.root} detail={rootMsg ?? "Pour les types sans dossier propre"} tone={rootMsg ? "warn" : undefined}>
              <Field mono class="path-input" value={cfg.root} placeholder="D:\Médias" spellcheck="false" invalid={rootMsg !== null} aria-label="Racine commune"
                oninput={(e) => encoder.patchLibrarySort({ root: (e.target as HTMLInputElement).value })} />
              <Button variant="secondary" aria-label="Parcourir, racine commune" onclick={() => void browse(cfg.root, (d) => encoder.patchLibrarySort({ root: d }))}>Parcourir</Button>
            </ServiceRow>
            <div class="foot">
              <Button variant="secondary" onclick={() => edit(shown)}>Régler en détail…</Button>
              {#if !shown.builtin}<Button variant="danger" onclick={() => void remove(shown)}>Supprimer…</Button>{/if}
            </div>
          </ServicePanel>
        </ServiceGrid>
      </ServiceGrid>
    {:else}
      <ServiceGrid>
        <ServicePanel title="Où ranger" note="Pour tous les types">
          {#if asksAboutSeason(cfg)}
            <ServiceRow label="Si la saison est introuvable" help={LIBRARY_HELP.noSeason} detail="Épisode numéroté sans saison, comme « One Piece 1180 »" wrap>
              <Select class="w-48" options={fromSegments(NO_SEASON_OPTIONS)} value={cfg.no_season} aria-label="Saison introuvable" onchange={(id) => encoder.patchLibrarySort({ no_season: id as NoSeasonPolicy })} />
            </ServiceRow>
          {/if}
          <ServiceRow label="Nom du dossier" help={LIBRARY_HELP.titleSource} detail="D'où vient le titre du film ou de la série" wrap>
            <Select class="w-48" options={fromSegments(TITLE_SOURCE_CHOICES)} value={cfg.title_source} aria-label="Source du titre" onchange={(id) => encoder.patchLibrarySort({ title_source: id as TitleSource })} />
          </ServiceRow>
          <ServiceRow label="Réutiliser un dossier déjà présent" help={LIBRARY_HELP.mergeVariants} detail="« dark », « Dark » et « Dark (2017) » vont ensemble" wrap>
            <Switch checked={cfg.merge_variants} label="Réutiliser un dossier de titre déjà présent" onchange={(v) => encoder.patchLibrarySort({ merge_variants: v })} />
          </ServiceRow>
        </ServicePanel>
        <ServicePanel title="Avant de déplacer" note="Pour tous les types">
          <ServiceRow label="Si le fichier existe déjà" help={LIBRARY_HELP.ifExists} detail="Dans le dossier de rangement" wrap>
            <Select class="w-48" options={fromSegments(EXISTS_OPTIONS)} value={cfg.if_exists} aria-label="Fichier déjà présent" onchange={(id) => encoder.patchLibrarySort({ if_exists: id as LibraryExistsPolicy })} />
          </ServiceRow>
          <ServiceRow label="Valider les déplacements" help={LIBRARY_HELP.review} detail="Un tableau montre où ira chaque fichier" wrap>
            <Select class="w-48" options={fromSegments(REVIEW_OPTIONS)} value={cfg.review} aria-label="Validation des déplacements" onchange={(id) => encoder.patchLibrarySort({ review: id as LibraryReviewMode })} />
          </ServiceRow>
          <ServiceRow label="Seulement si la vérification est OK" help={LIBRARY_HELP.onlyIfVerified} detail="Un échec bloque toujours. Activé, un avertissement aussi." wrap>
            <Switch checked={cfg.only_if_verified} label="Trier seulement si la vérification est OK" onchange={(v) => encoder.patchLibrarySort({ only_if_verified: v })} />
          </ServiceRow>
          <div class="foot">
            <Button variant="ghost" disabled={isDefaultLibrarySortConfig(cfg)} title="Coupe le rangement, vide les dossiers et supprime les types personnalisés" onclick={resetAll}>Réinitialiser le rangement…</Button>
          </div>
        </ServicePanel>
      </ServiceGrid>
    {/if}
  </ServicePage>
{/if}

{#if menu}
  {@const e = menu.entry}
  {@const idx = cfg.custom_types.findIndex((t) => t.id === e.ref)}
  <Menu x={menu.x} y={menu.y} label={`Actions pour ${e.label}`} onclose={() => (menu = null)}>
    <MenuItem onclick={() => edit(e)}><Pencil class="ico-sm" /> Configurer…</MenuItem>
    <MenuItem onclick={() => exportRow(e)}><Upload class="ico-sm" /> Exporter…</MenuItem>
    <MenuItem onclick={() => toggle(e, !e.rule.enabled)}><Power class="ico-sm" /> {e.rule.enabled ? "Ne plus ranger" : "Ranger ce type"}</MenuItem>
    {#if !e.builtin}
      <MenuSeparator />
      <MenuItem disabled={idx <= 0} onclick={() => move(e, -1)}><ChevronUp class="ico-sm" /> Priorité plus haute</MenuItem>
      <MenuItem disabled={idx >= cfg.custom_types.length - 1} onclick={() => move(e, 1)}><ChevronDown class="ico-sm" /> Priorité plus basse</MenuItem>
      <MenuSeparator />
      <MenuItem danger onclick={() => remove(e)}><Trash2 class="ico-sm" /> Supprimer…</MenuItem>
    {/if}
  </Menu>
{/if}

{#if profileMenu}
  <Menu x={profileMenu.x} y={profileMenu.y} anchor="element" alignEnd label="Profil de rangement" onclose={() => (profileMenu = null)}>
    {#each profiles.items as p (p.id)}
      <MenuItem disabled={p.id !== active.id && !!switchBlocked} title={switchBlocked ?? undefined} onclick={() => pickProfile(p.id)}>{#if p.id === active.id}<Check class="ico-sm" />{/if} {p.name}</MenuItem>
    {/each}
    <MenuSeparator />
    <MenuItem disabled={profiles.items.length >= LIBRARY_PROFILES_MAX} onclick={() => openProfileForm("copy")}><Plus class="ico-sm" /> Nouveau profil, copie de l'actif…</MenuItem>
    <MenuItem disabled={profiles.items.length >= LIBRARY_PROFILES_MAX} onclick={() => openProfileForm("empty")}><FolderTree class="ico-sm" /> Nouveau profil vide…</MenuItem>
    <MenuItem onclick={() => openProfileForm("rename")}><Pencil class="ico-sm" /> Renommer…</MenuItem>
    <MenuItem onclick={() => { profileMenu = null; void startProfilesImport(); }}><Download class="ico-sm" /> Importer…</MenuItem>
    <MenuItem onclick={() => { profileMenu = null; pick = { kind: "export-profiles" }; }}><Upload class="ico-sm" /> Exporter…</MenuItem>
    <MenuSeparator />
    <MenuItem danger disabled={profiles.items.length <= 1 || !!switchBlocked} onclick={() => { profileMenu = null; void deleteLibraryProfile(active.id); }}><Trash2 class="ico-sm" /> Supprimer « {active.name} »…</MenuItem>
  </Menu>
{/if}

{#if typesMenu}
  <Menu x={typesMenu.x} y={typesMenu.y} label="Importer ou exporter des types" onclose={() => (typesMenu = null)}>
    <MenuItem onclick={() => { typesMenu = null; void startTypesImport(); }}><Download class="ico-sm" /> Importer des types…</MenuItem>
    <MenuItem onclick={() => { typesMenu = null; pick = { kind: "export-types" }; }}><Upload class="ico-sm" /> Exporter des types…</MenuItem>
  </Menu>
{/if}

{#if pick}
  {@const t = PICK_TEXT[pick.kind]}
  <PickListModal
    title={t.title}
    icon={pick.kind.startsWith("export") ? Upload : Download}
    items={pickItems}
    confirmLabel={(n) => `${t.verb} ${n} ${n > 1 ? t.noun[1] : t.noun[0]}`}
    onconfirm={(ids) => void confirmPick(ids)}
    onclose={() => (pick = null)}
  />
{/if}

<style>
  b { font-weight: 600; }
  .hint { font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .warn { color: var(--color-warning); }
  .types { flex: 1 0 auto; display: flex; flex-direction: column; list-style: none; margin: var(--sp-4) 0 0; padding: 0; }
  .type { flex: 1 0 auto; display: flex; align-items: center; gap: var(--sp-5); min-height: calc(var(--ctl-h-lg) + var(--sp-5)); max-height: calc(var(--ctl-h-lg) * 2); padding: 0 var(--sp-4); border-top: 1px solid var(--color-border); }
  .type:hover { background: var(--row-hover); }
  .type--on, .type--on:hover { background: var(--row-selected); }
  .type :global(.btn.type-main) {
    flex: 1 1 0; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-5); min-width: 0; height: auto; min-height: var(--ctl-h-lg);
    padding: var(--sp-2) 0; border: 0; background: transparent; box-shadow: none; font-weight: 400; text-align: left; white-space: normal;
  }
  .type-text { flex: 1 1 0; min-width: 0; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .type-text small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  .type-off { opacity: 0.6; }
  .type-path { flex: 0 1 auto; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .type-path.warn { color: var(--color-warning); }
  .foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); min-height: calc(var(--ctl-h-md) + var(--sp-5)); margin-top: auto; padding-top: var(--sp-5); font-size: var(--fs-xs); }
  .ex { max-width: 70%; text-align: right; overflow-wrap: anywhere; }
  :global(.ctl-input.path-input) { flex: 0 1 calc(var(--ctl-h-lg) * 7); min-width: 0; }

  .lib-editor { height: 100%; min-height: 0; overflow-y: auto; }
</style>
