<!--
  SettingsFlyouts.svelte — contenu des sous-menus « Paramètres » et « Aide » de la barre de menus (MenuBar) : Notifications ▸,
  Apparence ▸, Animations ▸, FFmpeg ▸, Détection ▸, OpenSubtitles ▸, Bot Discord ▸, Sauvegardes ▸, À propos ▸.
  `level` choisit le niveau rendu (sous-menu ou sous-sous-menu). Présentation seulement : l'état vit dans SettingsMenus.
-->
<script lang="ts">
  import { MenuItem, MenuSeparator } from "#components/base";
  import { about } from "#lib/stores/app/about.svelte";
  import type { buildAboutMenu } from "#lib/stores/app/helpMenuModel";
  import { checkedLabel } from "#lib/stores/app/radioMenuModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { THEME_MODES, theme, type ThemeMode } from "#lib/stores/appearance/theme.svelte";
  import type { Density, FontScale, ListLines } from "#lib/stores/appearance/appearanceModel";
  import type { MotionLevel, MotionSpeed } from "#lib/stores/appearance/motionModel";
  import type { CodecAlertRow } from "#lib/stores/appearance/codecAlertPrefsModel";
  import { detectionSettings as detection } from "#lib/stores/prefs/detectionSettings.svelte";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { openSubtitlesSettings as openSubtitles } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import type { SettingsMenus } from "./settingsMenus.svelte";
  import SubEntry from "./SubEntry.svelte";

  let { level, sub, sub2, onsub2, pick, hintOf, S, aboutMenu }: {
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
    S: SettingsMenus;
    aboutMenu: ReturnType<typeof buildAboutMenu>;
  } = $props();

  /** « Rechercher des mises à jour » : sans fenêtre, le menu reste ouvert pour voir le résultat ; `checkNow` ignore l'appel pendant une opération. */
  function checkForUpdates() {
    void about.checkNow();
  }
</script>

{#if level === 1}
        {#if sub === "notifications"}
          {#each S.notificationsMenu.groups as g (g.id)}
            <MenuItem sub={g.id} expanded={sub2 === g.id} value={g.value} reserve="check" onclick={() => onsub2(g.id)}>
              <span class="preset-label">{g.label}</span>
            </MenuItem>
          {/each}
          <MenuItem sub={S.notificationsMenu.row.id} expanded={sub2 === S.notificationsMenu.row.id} value={S.notificationsMenu.row.value} reserve="check" onclick={() => onsub2(S.notificationsMenu.row.id)}>
            <span class="preset-label">{S.notificationsMenu.row.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-notifications")} onclick={() => pick("settings-notifications")}>
            <span class="preset-label">{S.notificationsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "display"}
          <SubEntry id={"display-mode"} label={"Mode"} value={THEME_MODES.find((m) => m.id === theme.mode)?.label} {sub2} {onsub2} />
          <SubEntry id={"display-theme"} label={S.displayMenu.themeHeading} value={S.displayMenu.value} {sub2} {onsub2} />
          <MenuItem checked={S.displayMenu.systemAccent.checked} checkbox onclick={() => appearance.setSystemAccent(!S.displayMenu.systemAccent.checked)}>
            <span class="preset-label">{S.displayMenu.systemAccent.label}</span>
          </MenuItem>
          <MenuSeparator />
          <SubEntry id={"display-scale"} label={S.displayMenu.uiScaleHeading} value={checkedLabel(S.displayMenu.uiScales)} {sub2} {onsub2} />
          <SubEntry id={"display-font"} label={S.displayMenu.fontScaleHeading} value={checkedLabel(S.displayMenu.fontScales)} {sub2} {onsub2} />
          <SubEntry id={"display-density"} label={S.displayMenu.densityHeading} value={checkedLabel(S.displayMenu.densities)} {sub2} {onsub2} />
          <SubEntry id={"display-lines"} label={S.displayMenu.listLinesHeading} value={checkedLabel(S.displayMenu.listLines)} {sub2} {onsub2} />
          <SubEntry id={"display-radius"} label={S.displayMenu.radiusHeading} value={S.displayMenu.radiusValue} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-appearance")} onclick={() => pick("settings-appearance")}>
            <span class="preset-label">{S.displayMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "motion"}
          <!-- Paramètres › Animations ▸ : niveau puis vitesse, choisis sur place (le menu reste ouvert), puis la page. -->
          <MenuItem readonly reserve="check"><span class="preset-label">{S.displayMenu.motionHeading}</span></MenuItem>
          {#each S.displayMenu.motionLevels as r (r.id)}
            <MenuItem checked={r.checked} onclick={() => appearance.setMotion({ level: r.id as MotionLevel })}><span class="preset-label">{r.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem readonly reserve="check"><span class="preset-label">{S.displayMenu.motionSpeedHeading}</span></MenuItem>
          {#each S.displayMenu.motionSpeeds as r (r.id)}
            <MenuItem checked={r.checked} disabled={S.displayMenu.motionSpeedDisabled} onclick={() => appearance.setMotion({ speed: r.id as MotionSpeed })}><span class="preset-label">{r.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-motion")} onclick={() => pick("settings-motion")}>
            <span class="preset-label">{S.displayMenu.motionManageLabel}</span>
          </MenuItem>
        {:else if sub === "ffmpeg"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.ffmpegMenu.statusLine}</span></MenuItem>
          <MenuItem reserve="check" disabled={S.ffmpegMenu.refresh.disabled} onclick={() => void ffmpegSetup.refresh()}>
            <span class="preset-label">{S.ffmpegMenu.refresh.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" disabled={S.ffmpegMenu.checkUpdate.disabled} onclick={() => void ffmpegSetup.checkUpdate()}>
            <span class="preset-label">{S.ffmpegMenu.checkUpdate.label}</span>
          </MenuItem>
          {#if S.ffmpegMenu.updateLine}<MenuItem readonly reserve="check"><span class="preset-label">{S.ffmpegMenu.updateLine}</span></MenuItem>{/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-ffmpeg")} onclick={() => pick("settings-ffmpeg")}>
            <span class="preset-label">{S.ffmpegMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "detection"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.statusLine}</span></MenuItem>
          <MenuItem checked={S.detectionMenu.toggle.checked} checkbox aria-disabled={S.detectionMenu.toggle.disabled}
            onclick={() => { if (!S.detectionMenu.toggle.disabled) void detection.setEnabled(!S.detectionMenu.toggle.checked); }}>
            <span class="preset-label">{S.detectionMenu.toggle.label}</span>
          </MenuItem>
          <MenuItem checked={S.detectionMenu.cacheToggle.checked} checkbox aria-disabled={S.detectionMenu.cacheToggle.disabled}
            onclick={() => { if (!S.detectionMenu.cacheToggle.disabled) void detection.setUseCacheWhenDisabled(!S.detectionMenu.cacheToggle.checked); }}>
            <span class="preset-label">{S.detectionMenu.cacheToggle.label}</span>
          </MenuItem>
          <MenuSeparator />
          <SubEntry id={"detection-key"} label={"Clé API TMDB"} {sub2} {onsub2} />
          <SubEntry id={"detection-cache"} label={"Cache"} {sub2} {onsub2} />
          <SubEntry id={"detection-history"} label={"Historique"} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" aria-disabled={S.detectionMenu.report.disabled} onclick={() => void S.copyDetectionReport()}>
            <span class="preset-label">{S.detectionMenu.report.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-detection")} onclick={() => pick("settings-detection")}>
            <span class="preset-label">{S.detectionMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "opensubtitles"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.statusLine}</span></MenuItem>
          <MenuItem checked={S.openSubtitlesMenu.toggle.checked} checkbox aria-disabled={S.openSubtitlesMenu.toggle.disabled}
            onclick={() => { if (!S.openSubtitlesMenu.toggle.disabled) void openSubtitles.setEnabledNow(!S.openSubtitlesMenu.toggle.checked); }}>
            <span class="preset-label">{S.openSubtitlesMenu.toggle.label}</span>
          </MenuItem>
          <MenuSeparator />
          <SubEntry id={"os-credentials"} label={S.openSubtitlesMenu.credentials.heading} value={S.openSubtitlesMenu.credentials.value} {sub2} {onsub2} />
          <SubEntry id={"os-quota"} label={S.openSubtitlesMenu.quota.heading} value={S.openSubtitlesMenu.quota.value} {sub2} {onsub2} />
          <SubEntry id={"os-languages"} label={S.openSubtitlesMenu.languages.heading} value={S.openSubtitlesMenu.languages.value} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-opensubtitles")} onclick={() => pick("settings-opensubtitles")}>
            <span class="preset-label">{S.openSubtitlesMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "discord"}
          <MenuItem readonly reserve="check"><span class="preset-label">{S.discordMenu.infoLine}</span></MenuItem>
          {#if S.discordMenu.eventLine}<MenuItem readonly reserve="check"><span class="preset-label">{S.discordMenu.eventLine}</span></MenuItem>{/if}
          <SubEntry id={"discord-control"} label={"Contrôle du bot"} {sub2} {onsub2} />
          <SubEntry id={"discord-notif"} label={S.discordMenu.notifHeading} value={`${S.discordMenu.notifications.filter((n) => n.checked).length}/${S.discordMenu.notifications.length}`} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" aria-disabled={S.discordMenu.test.disabled} onclick={() => void S.testDiscord()}>
            <span class="preset-label">{S.discordMenu.test.label}</span>
          </MenuItem>
          {#if S.discordMenu.testResult}
            <MenuItem readonly reserve="check" class={`menu-result menu-result--${S.discordMenu.testResult.tone}`}><span class="preset-label">{S.discordMenu.testResult.text}</span></MenuItem>
          {/if}
          {#if S.discordMenu.copyError}
            <MenuItem reserve="check" onclick={() => void S.bot.copyError()}><span class="preset-label">{S.discordMenu.copyError.label}</span></MenuItem>
          {/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-discord")} onclick={() => pick("settings-discord")}>
            <span class="preset-label">{S.discordMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "backups"}
          <MenuItem aria-disabled={S.backupsMenu.create.disabled} onclick={() => void S.backupNow()}>
            <span class="preset-label">{S.backupsMenu.create.label}</span>
          </MenuItem>
          <MenuItem readonly><span class="preset-label">{S.backupsMenu.lastLine}</span></MenuItem>
          <MenuSeparator />
          <MenuItem aria-disabled={S.backupsMenu.exportConfig.disabled} onclick={() => S.runTransfer("export")}>
            <span class="preset-label">{S.backupsMenu.exportConfig.label}</span>
          </MenuItem>
          <MenuItem aria-disabled={S.backupsMenu.exportWithPaths.disabled} onclick={() => S.runTransfer("export-paths")}>
            <span class="preset-label">{S.backupsMenu.exportWithPaths.label}</span>
          </MenuItem>
          <MenuItem aria-disabled={S.backupsMenu.importConfig.disabled} onclick={() => S.runTransfer("import")}>
            <span class="preset-label">{S.backupsMenu.importConfig.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem hint={hintOf("settings-backups")} onclick={() => pick("settings-backups")}>
            <span class="preset-label">{S.backupsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "about"}
          <MenuItem readonly><span class="preset-label">{aboutMenu.versionLine}</span></MenuItem>
          <MenuItem aria-disabled={aboutMenu.check.disabled} onclick={checkForUpdates}>
            <span class="preset-label">{aboutMenu.check.label}</span>
          </MenuItem>
          {#if aboutMenu.result}
            <MenuItem readonly class={`menu-result menu-result--${aboutMenu.result.tone}`}><span class="preset-label">{aboutMenu.result.text}</span></MenuItem>
          {/if}
          {#if aboutMenu.update}
            <MenuItem onclick={() => pick("help-about")}><span class="preset-label">{aboutMenu.update.label}</span></MenuItem>
          {/if}
          <MenuSeparator />
          <MenuItem hint={hintOf("help-about")} onclick={() => pick("help-about")}>
            <span class="preset-label">{aboutMenu.openLabel}</span>
          </MenuItem>
        {/if}
{:else}
        {#if sub === "notifications"}
          {#each S.notificationsMenu.groups as g (g.id)}
            {#if sub2 === g.id}
              {#each g.toggles as t (t.id)}
                <MenuItem checked={t.checked} checkbox onclick={() => S.toggleNotification(t.id, !t.checked)}>
                  <span class="preset-label">{t.label}</span>
                </MenuItem>
              {/each}
            {/if}
          {/each}
          {#if sub2 === S.notificationsMenu.row.id}
            {#each S.notificationsMenu.row.radios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setCodecAlert({ row: r.id as CodecAlertRow })}>
                <span class="preset-label">{r.label}</span>
              </MenuItem>
            {/each}
          {/if}
        {:else if sub === "display"}
          {#if sub2 === "display-mode"}
            {#each THEME_MODES as m (m.id)}
              <MenuItem checked={theme.mode === m.id} onclick={() => theme.setMode(m.id as ThemeMode)}><span class="preset-label">{m.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-theme"}
            {#each S.displayMenu.themes as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => S.pickTheme(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if S.displayMenu.moreLabel}<MenuItem readonly reserve="check"><span class="preset-label">{S.displayMenu.moreLabel}</span></MenuItem>{/if}
          {:else if sub2 === "display-density"}
            {#each S.displayMenu.densities as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setDensity(r.id as Density)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-scale"}
            {#each S.displayMenu.uiScales as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setUiScale(Number(r.id))}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-font"}
            {#each S.displayMenu.fontScales as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setFontScale(r.id as FontScale)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-lines"}
            {#each S.displayMenu.listLines as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setListLines(r.id as ListLines)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-radius"}
            {#each S.displayMenu.radii as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setRadius(Number(r.id))}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "detection"}
          {#if sub2 === "detection-key"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.keyLine}</span></MenuItem>
            <MenuItem reserve="check" onclick={() => pick("settings-detection", S.detectionMenu.keyAnchor)}>
              <span class="preset-label">{S.detectionMenu.keyEdit.label}</span>
            </MenuItem>
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.test.disabled} onclick={() => { if (!S.detectionMenu.test.disabled) void detection.testConnection(); }}>
              <span class="preset-label">{S.detectionMenu.test.label}</span>
            </MenuItem>
            {#if S.detectionMenu.testResult}
              <MenuItem readonly reserve="check" class={`menu-result menu-result--${S.detectionMenu.testResult.tone}`}><span class="preset-label">{S.detectionMenu.testResult.text}</span></MenuItem>
            {/if}
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.removeKey.disabled} onclick={() => { if (!S.detectionMenu.removeKey.disabled) void detection.removeKey(); }}>
              <span class="preset-label">{S.detectionMenu.removeKey.label}</span>
            </MenuItem>
          {:else if sub2 === "detection-cache"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.cacheLine}</span></MenuItem>
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.clearCache.disabled} onclick={() => { if (!S.detectionMenu.clearCache.disabled) void detection.clearCache(); }}>
              <span class="preset-label">{S.detectionMenu.clearCache.label}</span>
            </MenuItem>
          {:else if sub2 === "detection-history"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.detectionMenu.historyLine}</span></MenuItem>
            <MenuItem reserve="check" aria-disabled={S.detectionMenu.clearHistory.disabled} onclick={() => { if (!S.detectionMenu.clearHistory.disabled) detectionHistory.clear(); }}>
              <span class="preset-label">{S.detectionMenu.clearHistory.label}</span>
            </MenuItem>
          {/if}
        {:else if sub === "opensubtitles"}
          {#if sub2 === "os-credentials"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.credentials.keyLine}</span></MenuItem>
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.credentials.userLine}</span></MenuItem>
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.credentials.passLine}</span></MenuItem>
            <MenuSeparator />
            <MenuItem reserve="check" onclick={() => pick("settings-opensubtitles", S.openSubtitlesMenu.anchors.credentials)}>
              <span class="preset-label">{S.openSubtitlesMenu.credentials.edit.label}</span>
            </MenuItem>
            <MenuItem reserve="check" aria-disabled={S.openSubtitlesMenu.credentials.test.disabled} onclick={() => { if (!S.openSubtitlesMenu.credentials.test.disabled) void openSubtitles.testConnection(); }}>
              <span class="preset-label">{S.openSubtitlesMenu.credentials.test.label}</span>
            </MenuItem>
            {#if S.openSubtitlesMenu.credentials.testResult}
              <MenuItem readonly reserve="check" class={`menu-result menu-result--${S.openSubtitlesMenu.credentials.testResult.tone}`}><span class="preset-label">{S.openSubtitlesMenu.credentials.testResult.text}</span></MenuItem>
            {/if}
          {:else if sub2 === "os-quota"}
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.quota.line}</span></MenuItem>
            {#if S.openSubtitlesMenu.quota.resetLine}<MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.quota.resetLine}</span></MenuItem>{/if}
            {#if S.openSubtitlesMenu.quota.errorLine}<MenuItem readonly reserve="check" class="menu-result menu-result--danger"><span class="preset-label">{S.openSubtitlesMenu.quota.errorLine}</span></MenuItem>{/if}
            <MenuItem reserve="check" aria-disabled={S.openSubtitlesMenu.quota.refresh.disabled} onclick={() => { if (!S.openSubtitlesMenu.quota.refresh.disabled) void openSubtitles.refreshQuota(); }}>
              <span class="preset-label">{S.openSubtitlesMenu.quota.refresh.label}</span>
            </MenuItem>
          {:else if sub2 === "os-languages"}
            {#each S.openSubtitlesMenu.languages.rows as l (l.id)}
              <MenuItem checked={l.checked} checkbox aria-disabled={l.disabled} onclick={() => { if (!l.disabled) void openSubtitles.toggleLanguageNow(l.id); }}>
                <span class="preset-label">{l.label}</span>
              </MenuItem>
            {/each}
            <MenuSeparator />
            <MenuItem readonly reserve="check"><span class="preset-label">{S.openSubtitlesMenu.languages.orderLine}</span></MenuItem>
            <MenuItem reserve="check" onclick={() => pick("settings-opensubtitles", S.openSubtitlesMenu.anchors.languages)}>
              <span class="preset-label">Changer l'ordre…</span>
            </MenuItem>
          {/if}
        {:else if sub === "discord"}
          {#if sub2 === "discord-control"}
            <MenuItem aria-disabled={S.discordMenu.start.disabled} onclick={() => S.runBot("start")}><span class="preset-label">{S.discordMenu.start.label}</span></MenuItem>
            <MenuItem aria-disabled={S.discordMenu.stop.disabled} onclick={() => S.runBot("stop")}><span class="preset-label">{S.discordMenu.stop.label}</span></MenuItem>
            <MenuItem aria-disabled={S.discordMenu.restart.disabled} onclick={() => S.runBot("restart")}><span class="preset-label">{S.discordMenu.restart.label}</span></MenuItem>
          {:else if sub2 === "discord-notif"}
            {#each S.discordMenu.notifications as n (n.id)}
              <MenuItem checked={n.checked} checkbox aria-disabled={n.disabled} onclick={() => void S.toggleDiscordNotif(n.id, !n.checked)}>
                <span class="preset-label">{n.label}</span>
              </MenuItem>
            {/each}
            {#if S.discordMenu.notifLockedLine}
              <MenuItem readonly reserve="check"><span class="preset-label">{S.discordMenu.notifLockedLine}</span></MenuItem>
            {/if}
          {/if}
        {/if}
{/if}
