<!--
  LibraryTab — Encodage › Rangement : tri automatique du fichier ENCODÉ. État en tête, puis trois onglets :
  vue d'ensemble (interrupteur, racine commune, destinations, profil), types de contenu, cas particuliers.
  Types : double-clic, Entrée ou « Régler » = configuration de ce type (LibraryTypeEditor, à la place de la page).
  Chaque type est indépendant des autres. Tout s'applique tout de suite.
-->
<script lang="ts">
  import { LIBRARY_HELP } from "#lib/ui/settingsHelp";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { ChevronDown, ChevronUp, Download, FolderTree, Pencil, Plus, Power, Trash2, Upload } from "@lucide/svelte";
  import { untrack } from "svelte";
  import { Badge, Button, Field, HelpTip, Menu, MenuItem, MenuSeparator, Select, Switch } from "#components/base";
  import WindowBody from "#components/windows/WindowBody.svelte";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { LIBRARY_TABS, type LibraryTabId } from "#lib/ui/windowTabs";
  import { libraryTab } from "#lib/ui/settingCells";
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
  const sorted = $derived(entries.filter((e) => e.rule.enabled));
  const folders = $derived(new Set(sorted.map((e) => folderOf(e).path).filter(Boolean)).size);

  let tab = $state<LibraryTabId>("overview");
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
  /** Menu de « Créer… » : copie du profil actif, ou profil vide. */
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
  <ServicePage label="Rangement" tabs={LIBRARY_TABS} {tab} ontab={(id) => (tab = id)} idPrefix="library">
    {#snippet header()}
      <ServiceHeader
        title={cfg.enabled ? "Le rangement est activé" : "Le rangement est désactivé"}
        detail={cfg.enabled ? `Profil ${active.name} · ${sorted.length} type${sorted.length > 1 ? "s" : ""} sur ${entries.length} rangé${sorted.length > 1 ? "s" : ""}` : "Les fichiers encodés restent dans le dossier de sortie"}
        color="var(--color-{!cfg.enabled ? 'subtext' : missingRoots.length ? 'warning' : 'success'})"
        alert={cfg.enabled && missingRoots.length > 0
          ? { title: `${missingRoots.length > 1 ? "Dossiers introuvables" : "Dossier introuvable"} : ${missingRoots.join(", ")}.`, text: "Disque débranché ? Les fichiers concernés ne pourront pas être rangés.", tone: "warning" }
          : null}
      >
        {#snippet mark()}<FolderTree class="ico" />{/snippet}
        {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => (tab = "types")}>Voir les types</Button>{/snippet}
      </ServiceHeader>
    {/snippet}

    {#if tab === "overview"}
      <div class="grid grid--overview">
        <ServicePanel title="Rangement automatique" note="Chaque fichier encodé rejoint votre bibliothèque selon son type, son titre et sa saison">
          {#snippet actions()}<Switch checked={cfg.enabled} label="Trier automatiquement les fichiers encodés" onchange={(v) => encoder.patchLibrarySort({ enabled: v })} />{/snippet}
          <dl class="figures">
            <div><dt>type{sorted.length > 1 ? "s" : ""} rangé{sorted.length > 1 ? "s" : ""}</dt><dd>{sorted.length} sur {entries.length}</dd></div>
            <div><dt>dossier{folders > 1 ? "s" : ""} utilisé{folders > 1 ? "s" : ""}</dt><dd>{folders}</dd></div>
            <div><dt>type{cfg.custom_types.length > 1 ? "s" : ""} personnalisé{cfg.custom_types.length > 1 ? "s" : ""}</dt><dd>{cfg.custom_types.length}</dd></div>
          </dl>
          <p class="hint">Seul le dossier change. Le nom du fichier vient du Nommage.</p>
        </ServicePanel>

        <ServicePanel title="Racine commune">
          {#snippet actions()}<HelpTip title="Racine commune" text={LIBRARY_HELP.root} />{/snippet}
          <div class="root">
            <label for="library-root">Dossier de la bibliothèque</label>
            <div class="path">
              <Field id="library-root" mono value={cfg.root} placeholder="D:\Médias" spellcheck="false" invalid={rootMsg !== null}
                oninput={(e) => encoder.patchLibrarySort({ root: (e.target as HTMLInputElement).value })} />
              <Button variant="secondary" onclick={browseRoot}>Parcourir</Button>
            </div>
            <p class={["hint", rootMsg && "warn"]} aria-live="polite">{rootMsg ?? "Pour les types qui n'ont pas leur propre dossier."}</p>
          </div>
        </ServicePanel>

        <ServicePanel title="Où vont vos fichiers">
          {#snippet actions()}<Button variant="ghost" onclick={() => (tab = "types")}>Régler les types</Button>{/snippet}
          {#each entries as e (e.ref)}
            {@const f = folderOf(e)}
            <ServiceRow label={e.label} detail={e.rule.enabled ? layoutLabel(e.ref) : "Reste dans le dossier de sortie"}>
              {#if !e.rule.enabled}<span class="dest">Non rangé</span>
              {:else if f.path}<span class="dest mono" title={f.path}>{f.path}</span>
              {:else}<span class={["dest", cfg.enabled && "warn"]}>Aucun dossier</span>{/if}
            </ServiceRow>
          {/each}
        </ServicePanel>

        <ServicePanel title="Profil">
          <ServiceRow label="Profil actif" detail={switchBlocked ?? "Garde toute la configuration de cette page"} wrap>
            <Select class="w-48" options={profileOptions} value={active.id} disabled={!!switchBlocked} aria-label="Profil de rangement actif" onchange={(id) => pickProfile(id as string)} />
          </ServiceRow>
          {#if profileForm}
            <div class="form">
              <Field class="w-full" value={profileForm.name} spellcheck="false" maxlength={LIBRARY_PROFILE_NAME_MAX}
                placeholder={profileForm.mode === "rename" ? "Nom du profil" : "Nom du profil, ex. Disques externes"}
                invalid={!!profileFormProblem} aria-label={profileForm.mode === "rename" ? "Nouveau nom du profil" : "Nom du nouveau profil"}
                oninput={(e) => { if (profileForm) profileForm.name = (e.target as HTMLInputElement).value; }}
                onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") submitProfileForm(); if (e.key === "Escape") profileForm = null; }} />
              <div class="acts">
                <Button variant="primary" disabled={!profileForm.name.trim() || !!profileFormProblem} onclick={submitProfileForm}>
                  {profileForm.mode === "rename" ? "Renommer" : profileForm.mode === "copy" ? "Créer la copie" : "Créer un profil vide"}
                </Button>
                <Button variant="ghost" onclick={() => (profileForm = null)}>Annuler</Button>
              </div>
              <p class={["hint", profileFormProblem && "warn"]} aria-live="polite">{profileFormProblem ?? (profileForm.mode === "copy" ? `Copie de « ${active.name} »` : "")}</p>
            </div>
          {:else}
            <ServiceRow label="Nouveau profil" detail={profiles.items.length >= LIBRARY_PROFILES_MAX ? `${LIBRARY_PROFILES_MAX} profils au plus` : "Copie de l'actif, ou vide"}>
              <Button variant="secondary" aria-haspopup="menu" disabled={profiles.items.length >= LIBRARY_PROFILES_MAX}
                onclick={(ev: MouseEvent) => { const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(); profileMenu = { x: r.left, y: r.bottom + 4 }; }}>Créer…</Button>
            </ServiceRow>
            <ServiceRow label="Renommer « {active.name} »"><Button variant="secondary" aria-label="Renommer le profil actif" onclick={() => openProfileForm("rename")}>Renommer…</Button></ServiceRow>
          {/if}
          <ServiceRow label="Partager des profils" detail="Fichier à échanger entre PC">
            <Button variant="secondary" aria-label="Importer des profils" onclick={() => void startProfilesImport()}>Importer…</Button>
            <Button variant="secondary" aria-label="Exporter des profils" onclick={() => (pick = { kind: "export-profiles" })}>Exporter…</Button>
          </ServiceRow>
          <div class="end">
            <Button variant="danger" class="lib-danger" disabled={profiles.items.length <= 1 || !!switchBlocked} title={profiles.items.length <= 1 ? "Dernier profil" : (switchBlocked ?? undefined)}
              onclick={() => void deleteLibraryProfile(active.id)}>Supprimer « {active.name} »…</Button>
          </div>
        </ServicePanel>
      </div>

    {:else if tab === "types"}
      <section class="card" aria-label="Types de contenu">
        {#if creating}
          <div class="bar">
            <Field class="w-64" value={newName} placeholder="Nom du type, ex. Documentaire" spellcheck="false" maxlength={40}
              invalid={!!newProblem || !!newError} aria-label="Nom du nouveau type"
              oninput={(e) => { newName = (e.target as HTMLInputElement).value; newError = null; }}
              onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter" && newName.trim() && !newProblem) submitCreate(); if (e.key === "Escape") creating = false; }} />
            <Select class="w-48" options={fromSegments(LIBRARY_LAYOUTS.map((l) => ({ id: l.id, label: l.label })))} value={newLayout} aria-label="Schéma de départ"
              onchange={(id) => (newLayout = id as LibraryLayoutId)} />
            <Button variant="primary" disabled={!newName.trim() || !!newProblem} onclick={submitCreate}>Créer et configurer</Button>
            <Button variant="ghost" onclick={() => (creating = false)}>Annuler</Button>
            <span class="bar-text warn" aria-live="polite">{newProblem ?? newError ?? ""}</span>
          </div>
        {:else}
          <div class="bar">
            <span class="bar-text">Double-clic ou « Régler » pour choisir le dossier et le schéma d'un type. Chaque type est indépendant.</span>
            <Button variant="primary" disabled={cfg.custom_types.length >= LIBRARY_CUSTOM_TYPES_MAX} onclick={() => { creating = true; newName = ""; newError = null; }}>Créer un type…</Button>
            <Button variant="secondary" aria-label="Importer des types" onclick={() => void startTypesImport()}>Importer…</Button>
            <Button variant="secondary" aria-label="Exporter des types" onclick={() => (pick = { kind: "export-types" })}>Exporter…</Button>
          </div>
        {/if}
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
              <th scope="col" class="c-act"><span class="sr-only">Configurer</span></th>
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
                <td class="c-act"><Button variant="ghost" size="sm" aria-label="Régler {e.label}" onclick={() => edit(e)}>Régler</Button></td>
              </tr>
            {/each}
          </tbody>
        </table>
        </div>
      </section>

    {:else}
      <div class="grid grid--cases">
        <ServicePanel title="Cas particuliers">
          {#if asksAboutSeason(cfg)}
            <ServiceRow label="Si la saison est introuvable" help={LIBRARY_HELP.noSeason} detail="Épisode numéroté sans saison, comme « One Piece 1180 »" wrap>
              <Select class="w-48" options={fromSegments(NO_SEASON_OPTIONS)} value={cfg.no_season} aria-label="Saison introuvable" onchange={(id) => encoder.patchLibrarySort({ no_season: id as NoSeasonPolicy })} />
            </ServiceRow>
          {/if}
          <ServiceRow label="Si le fichier existe déjà" help={LIBRARY_HELP.ifExists} detail="Dans le dossier de rangement" wrap>
            <Select class="w-48" options={fromSegments(EXISTS_OPTIONS)} value={cfg.if_exists} aria-label="Fichier déjà présent" onchange={(id) => encoder.patchLibrarySort({ if_exists: id as LibraryExistsPolicy })} />
          </ServiceRow>
          <ServiceRow label="Source du titre" help={LIBRARY_HELP.titleSource} detail="D'où vient le nom du dossier du film ou de la série" wrap>
            <Select class="w-48" options={fromSegments(TITLE_SOURCE_CHOICES)} value={cfg.title_source} aria-label="Source du titre" onchange={(id) => encoder.patchLibrarySort({ title_source: id as TitleSource })} />
          </ServiceRow>
        </ServicePanel>
        <ServicePanel title="Contrôle avant déplacement">
          <ServiceRow label="Valider les déplacements" help={LIBRARY_HELP.review} detail="Un tableau montre où ira chaque fichier" wrap>
            <Select class="w-48" options={fromSegments(REVIEW_OPTIONS)} value={cfg.review} aria-label="Validation des déplacements" onchange={(id) => encoder.patchLibrarySort({ review: id as LibraryReviewMode })} />
          </ServiceRow>
          <ServiceRow label="Réutiliser un dossier de titre déjà présent" help={LIBRARY_HELP.mergeVariants} detail="« dark », « Dark » et « Dark (2017) » vont dans le même dossier s'il existe" wrap>
            <Switch checked={cfg.merge_variants} label="Réutiliser un dossier de titre déjà présent" onchange={(v) => encoder.patchLibrarySort({ merge_variants: v })} />
          </ServiceRow>
          <ServiceRow label="Trier seulement si la vérification est OK" help={LIBRARY_HELP.onlyIfVerified} detail="Un échec bloque toujours le tri. Activé, un avertissement le bloque aussi." wrap>
            <Switch checked={cfg.only_if_verified} label="Trier seulement si la vérification est OK" onchange={(v) => encoder.patchLibrarySort({ only_if_verified: v })} />
          </ServiceRow>
        </ServicePanel>
        <section class="card reset">
          <span>Rétablir les réglages par défaut<small>Désactive le rangement, vide les dossiers et supprime les types personnalisés</small></span>
          <Button variant="danger" class="lib-danger" disabled={isDefaultLibrarySortConfig(cfg)} onclick={resetAll}>Réinitialiser…</Button>
        </section>
      </div>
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
  <Menu x={profileMenu.x} y={profileMenu.y} label="Nouveau profil" onclose={() => (profileMenu = null)}>
    <MenuItem onclick={() => openProfileForm("copy")}><Plus class="ico-sm" /> Nouveau profil (copie de l'actif)…</MenuItem>
    <MenuItem onclick={() => openProfileForm("empty")}><FolderTree class="ico-sm" /> Nouveau profil vide…</MenuItem>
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
  .grid { flex: 1 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-6); }
  .grid--overview { grid-template-rows: auto 1fr; }
  .grid--cases { grid-template-rows: 1fr auto; }
  .figures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-6); margin: var(--sp-4) 0 0; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .figures div { display: flex; flex-direction: column-reverse; justify-content: flex-end; min-width: 0; }
  .figures dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .figures dd { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.35; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .hint { margin: 0; min-height: 1.42em; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .figures + .hint { margin-top: var(--sp-5); }
  .hint.warn, .dest.warn, .bar-text.warn { color: var(--color-warning); }
  .root, .form { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); color: var(--color-text); }
  .path { display: flex; gap: var(--sp-4); }
  .path :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
  .acts { display: flex; gap: var(--sp-3); }
  .dest { flex: 0 1 auto; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .end { display: flex; margin-top: var(--sp-4); }
  /* Texte rouge à même la carte : lisible sur tous les thèmes clairs. */
  .end :global(.btn.lib-danger:not(:hover, :active)), .reset :global(.btn.lib-danger:not(:hover, :active)) { background-color: transparent; border-color: var(--color-border2); }
  .card { flex: 1 0 auto; display: flex; flex-direction: column; min-width: 0; padding: var(--sp-6) var(--sp-7); background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .reset { grid-column: 1 / -1; flex-direction: row; align-items: center; gap: var(--sp-5); padding-block: var(--sp-5); font-size: var(--fs-body-lg); color: var(--color-text); }
  .reset span { flex: 1 1 0; min-width: 0; }
  .reset small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); min-height: var(--ctl-h-md); margin-bottom: var(--sp-5); }
  .bar-text { flex: 1 1 calc(var(--ctl-h-lg) * 6); min-width: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .muted { color: var(--color-subtext2); }

  .table-wrap { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 7); overflow: auto; }
  .pl-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: var(--fs-xs); }
  .pl-table th, .pl-table td { height: var(--ctl-h-lg); padding: 0 var(--sp-5); text-align: left; white-space: nowrap; border-top: 1px solid var(--row-line); vertical-align: middle; }
  .pl-table thead th { position: sticky; top: 0; z-index: 1; border-top: none; border-bottom: 1px solid var(--color-border); background: var(--color-layer-2); color: var(--color-subtext); font-weight: 400; }
  .pl-table tbody tr { color: var(--color-subtext); cursor: default; }
  .pl-table tbody tr:first-child td { border-top: none; }
  .pl-table tbody tr:hover { background: var(--row-hover); }
  .pl-table tbody tr:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .row-active, .row-active:hover { color: var(--color-text); background: var(--row-selected); }
  .row-active .name { font-weight: 600; }
  .row-off .name { opacity: 0.6; }
  .pl-table .c-on { width: 3.5rem; padding-right: 0; }
  .pl-table .c-act { width: calc(var(--ctl-h-lg) * 2); text-align: right; }
  .c-num { text-align: right; font-variant-numeric: tabular-nums; }
  .name { font-size: var(--fs-body-lg); color: var(--color-text); }
  .pathv { color: var(--color-text); }
  .own { margin-left: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .c-path { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }

  .lib-editor { height: 100%; min-height: 0; overflow-y: auto; }
  @container win (max-width: 660px) {
    .grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; }
    .figures { gap: var(--sp-4); }
    .bar-text { flex-basis: 100%; }
  }
</style>
