<!--
  LibraryTab — Encodage › Rangement : tri automatique du fichier ENCODÉ.
  Même principe que la liste des préréglages : la liste des TYPES DE CONTENU (intégrés + personnalisés). Double-clic (ou Entrée,
  ou « Modifier » du menu contextuel) = configuration de ce type (LibraryTypeEditor : dossier de rangement, schéma, règles).
  Chaque type est indépendant des autres ; seuls quelques réglages communs (cas particuliers, contrôle) sont sous la liste.
-->
<script lang="ts">
  import { LIBRARY_HELP } from "#lib/ui/settingsHelp";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { ChevronDown, ChevronUp, Download, Ellipsis, FolderOpen, FolderTree, Pencil, Plus, Power, RotateCcw, Trash2, Upload } from "@lucide/svelte";
  import { Badge, Button, Field, HelpTip, Menu, MenuItem, MenuSeparator, Note, SettingGrid, SettingGroup, SettingPage, SettingRow, SettingStats, Switch, Select } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { LibraryExistsPolicy, LibraryReviewMode, LibraryTypeRef, NoSeasonPolicy, TitleSource } from "#lib/stores/types";
  import {
    EXISTS_OPTIONS, LIBRARY_CUSTOM_TYPES_MAX, LIBRARY_LAYOUTS, NO_SEASON_OPTIONS, REVIEW_OPTIONS, defaultLibrarySortConfig,
    isDefaultLibrarySortConfig, libraryTypeEntries, validateLibraryTypeName, type LibraryLayoutId, type LibraryTypeEntry,
  } from "#lib/stores/encoding/librarySort";
  import {
    TITLE_SOURCE_CHOICES, addCustomType, asksAboutSeason, detectTypeLayout, moveCustomType, removalSummary, removeCustomType,
    rootProblem, withTypeEnabled,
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
  // Direction B : chiffres clés en tête de page (le profil actif est lu plus bas, d'où la fonction).
  const statsOf = (profileName: string): StatItem[] => {
    const on = entries.filter((e) => e.rule.enabled).length;
    const root = cfg.root.trim();
    return [
      { label: "Profil actif", value: profileName, detail: "Configuration de cette page", tone: "ok" },
      { label: "Tri automatique", value: cfg.enabled ? "Activé" : "Désactivé", detail: cfg.enabled ? "Après chaque encodage" : "Les fichiers restent en sortie", tone: cfg.enabled ? "ok" : "off" },
      { label: "Racine commune", value: root ? (root.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || root) : "Non définie", detail: rootMsg ?? (root || "Types avec leur propre dossier seulement"), tone: rootMsg ? "warn" : root ? "ok" : "off", mono: !!root && !rootMsg },
      { label: "Types rangés", value: `${on} / ${entries.length}`, detail: "Types de contenu actifs", tone: on ? "ok" : "off" },
    ];
  };

  /** Type en cours de configuration (`null` = la liste). */
  let editing = $state<LibraryTypeRef | null>(null);
  let selected = $state<LibraryTypeRef | null>(null);
  let menu = $state<{ x: number; y: number; entry: LibraryTypeEntry } | null>(null);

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

  async function browseRoot() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const dir = await dialog.open({ directory: true, defaultPath: cfg.root.trim() || undefined });
      if (dir && typeof dir === "string") encoder.patchLibrarySort({ root: dir });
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
  let profileOptions = $derived(fromSegments(profiles.items.map((i) => ({ id: i.id, label: i.name }))));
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
  function pickProfile(id: string) {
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
    profileMenu = null;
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
  <div class="lib-editor">
    {#key editing}
      <LibraryTypeEditor typeRef={editing} onclose={() => (editing = null)} />
    {/key}
  </div>
{:else}
  <!-- Page à navigation : une section à la fois (activation, types, cas particuliers, contrôle, réinitialisation). -->
  <SettingPage title="Rangement" nav heading description="Ranger chaque fichier encodé dans votre bibliothèque, selon son type, son titre et sa saison.">
    <SettingStats items={statsOf(active.name)} label="Rangement" />
    <!-- Direction B : Activation | Profil, Racine, Types (pleine largeur), Cas particuliers | Contrôle, Réinitialiser (pleine largeur).
         Les cartes côte à côte ont à peu près la même hauteur : pas de grand vide sous la plus courte. -->
    <SettingGrid>
    <SettingGroup boxed title="Activation" description="Le fichier encodé est rangé dans votre bibliothèque selon son type, son titre et sa saison. Désactivé : il reste dans le dossier de sortie.">
      <SettingRow title="Trier automatiquement les fichiers encodés" description="Seul le dossier change : le nom du fichier vient du Nommage.">
        <Switch checked={cfg.enabled} label="Trier automatiquement les fichiers encodés" onchange={(v) => encoder.patchLibrarySort({ enabled: v })} />
      </SettingRow>
    </SettingGroup>

    <SettingGroup boxed title="Profil" description="Toute la configuration de cette page. Changez de profil selon les disques branchés : la configuration de l'autre profil est gardée telle quelle.">
      <SettingRow title="Profil actif" description={switchBlocked ?? undefined}>
        <div class="path">
          <Select size="sm" class="w-48" options={profileOptions} value={active.id} disabled={!!switchBlocked} aria-label="Profil de rangement actif"
            onchange={(id) => pickProfile(id as string)} />
          <Button variant="secondary" size="sm" aria-label="Actions sur les profils" title="Nouveau, renommer, exporter…"
            onclick={(ev: MouseEvent) => { const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(); profileMenu = { x: r.left, y: r.bottom + 4 }; }}>
            <Ellipsis class="ico" />
          </Button>
        </div>
      </SettingRow>
      {#if profileForm}
        <div class="create">
          <Field size="sm" class="w-full" value={profileForm.name} spellcheck="false" maxlength={LIBRARY_PROFILE_NAME_MAX}
            placeholder={profileForm.mode === "rename" ? "Nom du profil" : "Nom du profil, ex. Disques externes"}
            invalid={!!profileFormProblem} aria-label={profileForm.mode === "rename" ? "Nouveau nom du profil" : "Nom du nouveau profil"}
            oninput={(e) => { if (profileForm) profileForm.name = (e.target as HTMLInputElement).value; }}
            onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") submitProfileForm(); if (e.key === "Escape") profileForm = null; }} />
          {#if profileFormProblem}<Note tone="warn">{profileFormProblem}</Note>{/if}
          <div class="actions">
            <Button variant="primary" size="sm" disabled={!profileForm.name.trim() || !!profileFormProblem} onclick={submitProfileForm}>
              {profileForm.mode === "rename" ? "Renommer" : profileForm.mode === "copy" ? `Créer (copie de « ${active.name} »)` : "Créer un profil vide"}
            </Button>
            <Button variant="ghost" size="sm" onclick={() => (profileForm = null)}>Annuler</Button>
          </div>
        </div>
      {/if}
      {#if cfg.enabled && missingRoots.length > 0}
        <Note tone="warn">
          {missingRoots.length > 1 ? "Dossiers introuvables" : "Dossier introuvable"} : {missingRoots.join(", ")}. Disque débranché ? Les fichiers concernés ne pourront pas être rangés.
        </Note>
      {/if}
    </SettingGroup>

    <!-- Maquette L4-07 : « Racine commune » en groupe à part, champ large et « Parcourir ». -->
    <SettingGroup boxed wide title="Racine commune" description="Utilisée par les types qui n'ont pas leur propre dossier.">
      <div class="path">
        <Field size="md" mono class="flex-1 min-w-0" value={cfg.root} placeholder="D:\Médias" spellcheck="false" invalid={rootMsg !== null}
          aria-label="Racine commune de la bibliothèque" oninput={(e) => encoder.patchLibrarySort({ root: (e.target as HTMLInputElement).value })} />
        <Button variant="secondary" size="md" onclick={browseRoot}><FolderOpen class="ico" aria-hidden="true" />Parcourir</Button>
        <HelpTip title="Racine commune" text={LIBRARY_HELP.root} />
      </div>
      {#if rootMsg}<Note tone="warn">{rootMsg}</Note>{/if}
    </SettingGroup>

    <SettingGroup boxed wide title="Types de contenu" description="Double-clic sur un type pour configurer son dossier de rangement. Chaque type est indépendant.">
      <div class="table-wrap">
        <table class="pl-table">
          <caption class="sr-only">Types de contenu. Entrée : configurer. Touche Menu : actions.</caption>
          <thead>
            <tr>
              <th scope="col" class="c-on">Rangé</th>
              <th scope="col">Type</th>
              <th scope="col">Rangement</th>
              <th scope="col">Dossier</th>
              <th scope="col" class="c-num">Règles</th>
            </tr>
          </thead>
          <tbody>
            {#each entries as e (e.ref)}
              {@const f = folderOf(e)}
              <tr
                class:row-active={selected === e.ref}
                class:row-off={!e.rule.enabled}
                tabindex="0"
                aria-current={selected === e.ref ? "true" : undefined}
                title="Double-clic : configurer ce type"
                onclick={() => (selected = e.ref)}
                ondblclick={() => edit(e)}
                oncontextmenu={(ev) => { ev.preventDefault(); selected = e.ref; menu = { x: ev.clientX, y: ev.clientY, entry: e }; }}
                onkeydown={(ev) => onRowKey(ev, e)}
              >
                <td class="c-on" onclick={(ev) => ev.stopPropagation()} ondblclick={(ev) => ev.stopPropagation()}>
                  <Switch checked={e.rule.enabled} label={`Ranger : ${e.label}`} onchange={(v) => toggle(e, v)} />
                </td>
                <td class="c-name">
                  <span class="name">{e.label}</span>
                  {#if !e.builtin}<span class="own">personnalisé</span>{/if}
                </td>
                <td>{e.rule.enabled ? layoutLabel(e.ref) : NONE}</td>
                <td class="c-path" title={f.path}>
                  {#if !e.rule.enabled}{NONE}
                  {:else if !f.path}
                    <!-- Tri désactivé : le dossier ne manque à personne, pas d'alerte. -->
                    {#if cfg.enabled}<Badge tone="warn">Aucun dossier</Badge>{:else}Aucun dossier{/if}
                  {:else}<span class="pathv">{f.path}</span>{#if f.own}<span class="own">propre</span>{/if}{/if}
                </td>
                <td class="c-num">{#if e.builtin}{NONE}{:else if rulesOf(e)}{rulesOf(e)}{:else}<span class="muted">manuel</span>{/if}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      {#if creating}
        <div class="create">
          <Field size="sm" class="w-full" value={newName} placeholder="Nom du type, ex. Documentaire" spellcheck="false" maxlength={40}
            invalid={!!newProblem || !!newError} aria-label="Nom du nouveau type"
            oninput={(e) => { newName = (e.target as HTMLInputElement).value; newError = null; }}
            onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && newName.trim() && !newProblem) submitCreate(); if (e.key === "Escape") creating = false; }} />
          {#if newProblem || newError}<Note tone="warn">{newProblem ?? newError}</Note>{/if}
          <Select size="sm" class="w-48" options={fromSegments(LIBRARY_LAYOUTS.map((l) => ({ id: l.id, label: l.label })))} value={newLayout} aria-label="Schéma de départ"
            onchange={(id) => (newLayout = id as LibraryLayoutId)} />
          <div class="actions">
            <Button variant="primary" size="sm" disabled={!newName.trim() || !!newProblem} onclick={submitCreate}><Plus class="ico" /> Créer et configurer</Button>
            <Button variant="ghost" size="sm" onclick={() => (creating = false)}>Annuler</Button>
          </div>
        </div>
      {:else}
        <div class="actions">
          <Button variant="primary" size="md" disabled={cfg.custom_types.length >= LIBRARY_CUSTOM_TYPES_MAX}
            onclick={() => { creating = true; newName = ""; newError = null; }}><Plus class="ico" /> Créer un type…</Button>
          <Button variant="secondary" size="md" onclick={() => void startTypesImport()}><Download class="ico" /> Importer…</Button>
          <Button variant="secondary" size="md" onclick={() => (pick = { kind: "export-types" })}><Upload class="ico" /> Exporter…</Button>
          <Button variant="secondary" size="md" disabled={!selected} onclick={() => { const e = entries.find((x) => x.ref === selected); if (e) edit(e); }}>
            <Pencil class="ico" /> Configurer
          </Button>
        </div>
      {/if}
    </SettingGroup>

        <SettingGroup boxed title="Cas particuliers">
          {#if asksAboutSeason(cfg)}
            <SettingRow title="Si la saison est introuvable" help={LIBRARY_HELP.noSeason} description="Épisode numéroté sans saison, par exemple « One Piece 1180 ».">
              <Select size="sm" class="w-48" options={fromSegments(NO_SEASON_OPTIONS)} value={cfg.no_season} aria-label="Saison introuvable" onchange={(id) => encoder.patchLibrarySort({ no_season: id as NoSeasonPolicy })} />
            </SettingRow>
          {/if}
          <SettingRow title="Si le fichier existe déjà" help={LIBRARY_HELP.ifExists}>
            <Select size="sm" class="w-48" options={fromSegments(EXISTS_OPTIONS)} value={cfg.if_exists} aria-label="Fichier déjà présent" onchange={(id) => encoder.patchLibrarySort({ if_exists: id as LibraryExistsPolicy })} />
          </SettingRow>
          <SettingRow title="Source du titre" help={LIBRARY_HELP.titleSource} description="D'où vient le nom du dossier du film ou de la série.">
            <Select size="sm" class="w-48" options={fromSegments(TITLE_SOURCE_CHOICES)} value={cfg.title_source} aria-label="Source du titre" onchange={(id) => encoder.patchLibrarySort({ title_source: id as TitleSource })} />
          </SettingRow>
        </SettingGroup>
        <SettingGroup boxed title="Contrôle avant déplacement">
          <SettingRow title="Valider les déplacements" help={LIBRARY_HELP.review}>
            <Select size="sm" class="w-48" options={fromSegments(REVIEW_OPTIONS)} value={cfg.review} aria-label="Validation des déplacements" onchange={(id) => encoder.patchLibrarySort({ review: id as LibraryReviewMode })} />
          </SettingRow>
          <SettingRow title="Réutiliser un dossier de titre déjà présent" help={LIBRARY_HELP.mergeVariants} description="« dark », « Dark » et « Dark (2017) » vont dans le même dossier s'il existe.">
            <Switch checked={cfg.merge_variants} label="Réutiliser un dossier de titre déjà présent" onchange={(v) => encoder.patchLibrarySort({ merge_variants: v })} />
          </SettingRow>
          <SettingRow title="Trier seulement si la vérification est OK" help={LIBRARY_HELP.onlyIfVerified} description="Un échec de vérification bloque toujours le tri ; l'avertissement le bloque aussi si coché.">
            <Switch checked={cfg.only_if_verified} label="Trier seulement si la vérification est OK" onchange={(v) => encoder.patchLibrarySort({ only_if_verified: v })} />
          </SettingRow>
        </SettingGroup>
        <SettingGroup boxed wide title="Réinitialiser">
          <SettingRow title="Rétablir les réglages par défaut de la bibliothèque" description="Tri désactivé, racines vides, types personnalisés supprimés.">
            <Button variant="secondary" size="sm" disabled={isDefaultLibrarySortConfig(cfg)} onclick={resetAll}><RotateCcw class="ico" /> Réinitialiser</Button>
          </SettingRow>
        </SettingGroup>
    </SettingGrid>
  </SettingPage>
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
  <Menu x={profileMenu.x} y={profileMenu.y} label="Actions sur les profils" onclose={() => (profileMenu = null)}>
    <MenuItem disabled={profiles.items.length >= LIBRARY_PROFILES_MAX} onclick={() => openProfileForm("copy")}><Plus class="ico-sm" /> Nouveau profil (copie de l'actif)…</MenuItem>
    <MenuItem disabled={profiles.items.length >= LIBRARY_PROFILES_MAX} onclick={() => openProfileForm("empty")}><FolderTree class="ico-sm" /> Nouveau profil vide…</MenuItem>
    <MenuItem onclick={() => openProfileForm("rename")}><Pencil class="ico-sm" /> Renommer « {active.name} »…</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => { profileMenu = null; pick = { kind: "export-profiles" }; }}><Upload class="ico-sm" /> Exporter des profils…</MenuItem>
    <MenuItem onclick={() => void startProfilesImport()}><Download class="ico-sm" /> Importer des profils…</MenuItem>
    <MenuSeparator />
    <MenuItem danger disabled={profiles.items.length <= 1 || !!switchBlocked} note={profiles.items.length <= 1 ? "Dernier profil" : (switchBlocked ?? undefined)}
      onclick={() => { profileMenu = null; void deleteLibraryProfile(active.id); }}><Trash2 class="ico-sm" /> Supprimer « {active.name} »…</MenuItem>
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
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .path { display: flex; align-items: center; gap: var(--sp-4); }
  .path :global(.btn) { gap: var(--sp-3); }
  .actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4); margin-top: var(--sp-4); }
  .actions :global(.btn) { gap: var(--sp-3); }
  .create { display: flex; flex-direction: column; gap: var(--sp-4); margin-top: var(--sp-4); }
  .muted { color: var(--color-subtext2); }

  /* Maquette L4-07 : tableau des types en carte (couche 1), en-tête léger, lignes de 40 px. */
  /* Dans sa carte : tableau bord à bord, sans second cadre. */
  .table-wrap { max-height: var(--win-rows-max, 360px); overflow: auto; margin: 0 calc(-1 * var(--sp-5)) calc(-1 * var(--sp-4)); }
  .pl-table { width: 100%; border-collapse: collapse; font-size: var(--fs-xs); }
  .pl-table th, .pl-table td { height: var(--ctl-h-lg); padding: 0 var(--sp-5); text-align: left; white-space: nowrap; border-top: 1px solid var(--row-line); vertical-align: middle; }
  .pl-table thead th { position: sticky; top: 0; z-index: 1; border-top: none; border-bottom: 1px solid var(--color-border); background: var(--color-layer-1); color: var(--color-subtext); font-weight: 400; }
  .pl-table tbody tr { color: var(--color-subtext); cursor: default; }
  .pl-table tbody tr:first-child td { border-top: none; }
  .pl-table tbody tr:hover { background: var(--row-hover); }
  .pl-table tbody tr:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .row-active, .row-active:hover { color: var(--color-text); background: var(--row-selected); }
  .row-active .name { font-weight: 600; }
  .row-off .name { opacity: 0.6; }
  .pl-table .c-on { width: 3.5rem; padding-right: 0; }
  .c-num { text-align: right; font-variant-numeric: tabular-nums; }
  .name { font-size: var(--fs-body-lg); color: var(--color-text); }
  .pathv { color: var(--color-text); }
  .own { margin-left: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .c-path { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }

  .lib-editor { height: 100%; min-height: 0; overflow-y: auto; }
</style>
