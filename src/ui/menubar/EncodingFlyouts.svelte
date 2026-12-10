<!--
  EncodingFlyouts.svelte — contenu des sous-menus « Encodage » de la barre de menus (MenuBar) : Presets ▸ (sous-menu par
  défaut), Attribution automatique ▸, Sortie ▸, Règles audio ▸, Vérification ▸, Bibliothèque ▸, et Fichier › Dossiers récents ▸.
  `level` choisit le niveau rendu (sous-menu ou sous-sous-menu). Présentation seulement : l'état vit dans EncodingMenus.
-->
<script lang="ts">
  import { Download, Plus } from "@lucide/svelte";
  import { MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { shortcutLabel } from "#lib/stores/prefs/shortcuts.store.svelte";
  import type { AssignMode, buildAutoAssignMenu, buildPresetMenuItems } from "#lib/stores/app/presetsMenuModel";
  import { checkedLabel } from "#lib/stores/app/radioMenuModel";
  import { recentFolders } from "#lib/stores/app/recentFolders.svelte";
  import { profileSwitchBlocked } from "#lib/actions/libraryProfiles.svelte";
  import { transfer } from "#lib/actions/configTransfer.svelte";
  import type { submenuEntries, WindowId } from "#lib/stores/app/windowsModel";
  import type { EncodingMenus } from "./encodingMenus.svelte";
  import SubEntry from "./SubEntry.svelte";

  let {
    level, sub, sub2, onsub2, pick, hintOf, E,
    presetItems, presetsSubEntries, autoAssign,
    hide, rescanFolder, pickPreset, pickAssignMode, configureAutoAssign, createPreset, importPreset,
  }: {
    /** 1 = sous-menu latéral, 2 = sous-sous-menu. */
    level: 1 | 2;
    /** Sous-menu et sous-sous-menu ouverts (état tenu par MenuBar). */
    sub: string | null;
    sub2: string | null;
    onsub2: (id: string) => void;
    /** Ouvre une section (et un ancrage), en fermant le menu. */
    pick: (id: WindowId, anchor?: string) => void;
    /** Raccourci affiché pour une section. */
    hintOf: (id: WindowId) => string | undefined;
    E: EncodingMenus;
    presetItems: ReturnType<typeof buildPresetMenuItems>;
    presetsSubEntries: ReturnType<typeof submenuEntries>;
    autoAssign: ReturnType<typeof buildAutoAssignMenu>;
    /** Ferme le menu ; `restore` rend le focus à son titre. */
    hide: (restore: boolean) => Promise<void> | void;
    rescanFolder: (path: string) => void;
    pickPreset: (id: string) => void;
    pickAssignMode: (mode: AssignMode) => void;
    configureAutoAssign: (anchor?: string) => void;
    createPreset: () => void;
    importPreset: () => void;
  } = $props();
</script>

{#if level === 1}
        {#if sub === "recent-folders"}
          {#each recentFolders.list as f (f.path)}
            <MenuItem disabled={encoder.encoding} title={f.path} value="{f.count} fichier{f.count > 1 ? 's' : ''}" onclick={() => rescanFolder(f.path)}>
              <span class="preset-label">{E.shortPath(f.path)}</span>
            </MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem onclick={() => { for (const f of [...recentFolders.list]) recentFolders.forget(f.path); void hide(true); }}>
            <span class="preset-label">Vider la liste</span>
          </MenuItem>
        {:else if sub === "output"}
          {#each E.outputChoices as dir (dir)}
            <MenuItem checked={dir === encoder.outputDir} disabled={encoder.encoding} title={dir} onclick={() => { void hide(false); E.setOutputDir(dir); }}>
              <span class="preset-label">{E.shortPath(dir)}</span>
            </MenuItem>
          {/each}
          <MenuItem reserve="check" disabled={encoder.encoding} onclick={() => { void hide(false); void E.pickOutputDir(); }}><span class="preset-label">Parcourir…</span></MenuItem>
          <MenuSeparator />
          <SubEntry id={"output-default"} label={"Dossier par défaut"} value={E.defaultDir ? E.dirName(E.defaultDir) : "Téléchargements"} {sub2} {onsub2} />
          <SubEntry id={"output-exists"} label={"Si le fichier existe"} value={E.existsLabel} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" disabled={!encoder.outputDir} onclick={() => void (E.currentSaved ? cfg.removePreset(encoder.outputDir) : cfg.addPreset(encoder.outputDir))}>
            <span class="preset-label">{E.currentSaved ? "Retirer le dossier actuel des chemins" : "Enregistrer le dossier actuel dans les chemins"}</span>
          </MenuItem>
          <MenuItem reserve="check" hint={hintOf("settings-paths")} onclick={() => pick("settings-paths")}><span class="preset-label">Gérer les chemins…</span></MenuItem>
        {:else if sub === "auto-assign"}
          {#each autoAssign.radios as r (r.mode)}
            <MenuItem checked={r.checked} disabled={encoder.encoding} onclick={() => pickAssignMode(r.mode)}>
              <span class="preset-label">{r.label}</span>
            </MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" hint={shortcutLabel("open-auto-assign") ?? undefined} onclick={() => configureAutoAssign(autoAssign.configure?.anchor)}>
            <span class="preset-label">{autoAssign.configure?.label ?? "Configurer…"}</span>
          </MenuItem>
        {:else if sub === "encoding-audio"}
          <SubEntry id={"audio-preset"} label={E.audioMenu.presetHeading} value={E.audioMenu.value} {sub2} {onsub2} />
          <SubEntry id={"audio-bitrate"} label={E.audioMenu.bitrateHeading} value={checkedLabel(E.audioMenu.bitrates)} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("encoding-audio")} onclick={() => pick("encoding-audio")}>
            <span class="preset-label">{E.audioMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "encoding-verify"}
          {#each E.verifyMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox onclick={() => E.toggleVerify(t.id, !t.checked)}><span class="preset-label">{t.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          <SubEntry id={"verify-quality"} label={E.verifyMenu.qualityHeading} value={checkedLabel(E.verifyMenu.qualityRadios)} {sub2} {onsub2} />
          <SubEntry id={"verify-size"} label={E.verifyMenu.sizeHeading} value={checkedLabel(E.verifyMenu.sizeRadios)} {sub2} {onsub2} />
          <SubEntry id={"verify-source"} label={E.verifyMenu.sourceHeading} value={checkedLabel(E.verifyMenu.sourceRadios)} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("encoding-verify")} onclick={() => pick("encoding-verify")}>
            <span class="preset-label">{E.verifyMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "library"}
          {#if E.showProfiles}
            <SubEntry id={"library-profile"} label={"Profil"} value={E.activeProfileName} {sub2} {onsub2} />
            <MenuSeparator />
          {/if}
          {#each E.libraryMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox onclick={() => E.toggleLibrary(t.id, !t.checked)}>
              <span class="preset-label">{t.label}</span>
            </MenuItem>
          {/each}
          <MenuItem readonly reserve="check"><span class="preset-label">{E.libraryMenu.rootLine}</span></MenuItem>
          <MenuItem reserve="check" onclick={() => void E.pickLibraryRoot()}><span class="preset-label">{E.libraryMenu.rootPickLabel}</span></MenuItem>
          <MenuSeparator />
          <SubEntry id={"library-review"} label={E.libraryMenu.reviewHeading} value={checkedLabel(E.libraryMenu.reviewRadios)} {sub2} {onsub2} />
          {#if E.libraryMenu.fileRadios}
            <SubEntry id={"library-file"} label={E.libraryMenu.fileHeading ?? ""} value={checkedLabel(E.libraryMenu.fileRadios)} {sub2} {onsub2} />
          {/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-library")} onclick={() => pick("settings-library")}>
            <span class="preset-label">{E.libraryMenu.manageLabel}</span>
          </MenuItem>
        {:else}
          <!-- Colonnes : coche + icône. Pas de infobulle ni de raccourci qui n'est pas celui de l'entrée (M4). -->
          {#each presetItems as p (p.id)}
            {@const PIcon = presetIconByKey(p.iconKey)?.component}
            {#if p.readOnly}
              <MenuItem readonly checked={true} reserve="icon"><span class="preset-label">{p.label}</span></MenuItem>
              <MenuSeparator />
            {:else}
              <MenuItem checked={p.active} reserve={PIcon ? undefined : "icon"} disabled={encoder.encoding} onclick={() => pickPreset(p.id)}>
                {#if PIcon}<PIcon class="ico-sm shrink-0" />{/if}
                <span class="preset-label">{p.label}</span>
              </MenuItem>
            {/if}
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" disabled={encoder.encoding} hint={shortcutLabel("create-preset") ?? undefined} onclick={createPreset}>
            <Plus class="ico-sm shrink-0" />
            <span class="preset-label">Créer un préréglage…</span>
          </MenuItem>
          <MenuItem reserve="check" aria-disabled={transfer.busy} onclick={importPreset}>
            <Download class="ico-sm shrink-0" />
            <span class="preset-label">Importer un préréglage…</span>
          </MenuItem>
          <MenuSeparator />
          {#each presetsSubEntries as entry (entry.windowId)}
            <MenuItem reserve="both" hint={hintOf(entry.windowId)} onclick={() => pick(entry.windowId)}><span class="preset-label">{entry.label}</span></MenuItem>
          {/each}
        {/if}
{:else}
        {#if sub === "encoding-audio"}
          {#if sub2 === "audio-preset"}
            {#each E.audioMenu.presets as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => E.pickAudioPreset(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.audioMenu.customLine}<MenuItem readonly checked={true}><span class="preset-label">{E.audioMenu.customLine}</span></MenuItem>{/if}
          {:else if sub2 === "audio-bitrate"}
            {#each E.audioMenu.bitrates as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={E.audioMenu.bitrateDisabled} onclick={() => E.pickBitrate(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "output"}
          {#if sub2 === "output-default"}
            <MenuItem checked={!E.defaultDir} onclick={() => void cfg.setDefaultOutputPreset(null)}><span class="preset-label">Téléchargements</span></MenuItem>
            {#each E.defaultChoices as dir (dir)}
              <MenuItem checked={dir === E.defaultDir} title={dir} onclick={() => void cfg.setDefaultOutputPreset(dir)}><span class="preset-label">{E.shortPath(dir)}</span></MenuItem>
            {/each}
          {:else if sub2 === "output-exists"}
            {#each E.EXISTS_OPTIONS as o (o.id)}
              <MenuItem checked={o.id === encoder.onOutputExists} onclick={() => encoder.setOnOutputExists(o.id)}><span class="preset-label">{o.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "encoding-verify"}
          {#if sub2 === "verify-quality"}
            {#each E.verifyMenu.qualityRadios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => E.pickQuality(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.verifyMenu.qualityNote}<MenuItem readonly reserve="check"><span class="preset-label">{E.verifyMenu.qualityNote}</span></MenuItem>{/if}
          {:else if sub2 === "verify-size"}
            {#each E.verifyMenu.sizeRadios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => E.pickSizeGuard(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "verify-source"}
            {#each E.verifyMenu.sourceRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={E.verifyMenu.sourceDisabled} onclick={() => E.pickSourceAction(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.verifyMenu.sourceLine}<MenuItem readonly reserve="check"><span class="preset-label">{E.verifyMenu.sourceLine}</span></MenuItem>{/if}
          {/if}
        {:else if sub === "library"}
          {#if sub2 === "library-profile"}
            {#each E.libraryProfiles.items as p (p.id)}
              <MenuItem checked={p.id === E.libraryProfiles.active} aria-disabled={!!profileSwitchBlocked()} onclick={() => E.pickLibraryProfile(p.id)}>
                <span class="preset-label">{p.name}</span>
              </MenuItem>
            {/each}
            {#if profileSwitchBlocked()}<MenuItem readonly reserve="check"><span class="preset-label">{profileSwitchBlocked()}</span></MenuItem>{/if}
          {:else if sub2 === "library-review"}
            {#each E.libraryMenu.reviewRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={E.libraryMenu.detailsDisabled} onclick={() => E.pickLibrary({ review: r.id })}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "library-file" && E.libraryMenu.fileRadios}
            {#each E.libraryMenu.fileRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={!!E.libraryMenu.fileLine?.startsWith("Plus modifiable")} onclick={() => E.pickLibraryFileMode(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if E.libraryMenu.fileLine}<MenuItem readonly reserve="check"><span class="preset-label">{E.libraryMenu.fileLine}</span></MenuItem>{/if}
          {/if}
        {/if}
{/if}
