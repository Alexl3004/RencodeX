// windowComponents.ts — composant de chaque clé de `WINDOWS_CONTENT` (« tour » : recouvrement, jamais monté).
// Partagé par AppWindow (console Logs, flottante) et SpaceView (sections affichées en place dans un espace).
import type { Component } from "svelte";
import type { WindowContentKey } from "#lib/stores/app/windowsModel";
import EncodingPresetsWindow from "#components/windows/EncodingPresetsWindow.svelte";
import EncodingAudioWindow from "#components/windows/EncodingAudioWindow.svelte";
import EncodingVerifyWindow from "#components/windows/EncodingVerifyWindow.svelte";
import EncodingBatchWindow from "#components/windows/EncodingBatchWindow.svelte";
import RenamingTemplateWindow from "#components/windows/RenamingTemplateWindow.svelte";
import RenamingLangtagsWindow from "#components/windows/RenamingLangtagsWindow.svelte";
import EncodingPresetEditorWindow from "#components/windows/EncodingPresetEditorWindow.svelte";
import EncodingAutoAssignWindow from "#components/windows/EncodingAutoAssignWindow.svelte";
import RenamingExclusionsWindow from "#components/windows/RenamingExclusionsWindow.svelte";
import RenamingPreviewWindow from "#components/windows/RenamingPreviewWindow.svelte";
import ReleasesWindow from "#components/windows/ReleasesWindow.svelte";
import StatsEncodingWindow from "#components/windows/StatsEncodingWindow.svelte";
import StatsExtractionWindow from "#components/windows/StatsExtractionWindow.svelte";
import StatsHistoryWindow from "#components/windows/StatsHistoryWindow.svelte";
import StatsFilesWindow from "#components/windows/StatsFilesWindow.svelte";
import SettingsHomeWindow from "#components/windows/SettingsHomeWindow.svelte";
import SettingsAppearanceWindow from "#components/windows/SettingsAppearanceWindow.svelte";
import SettingsMotionWindow from "#components/windows/SettingsMotionWindow.svelte";
import SettingsNotificationsWindow from "#components/windows/SettingsNotificationsWindow.svelte";
import SettingsFfmpegWindow from "#components/windows/SettingsFfmpegWindow.svelte";
import SettingsHardwareWindow from "#components/windows/SettingsHardwareWindow.svelte";
import SettingsPathsWindow from "#components/windows/SettingsPathsWindow.svelte";
import SettingsLibraryWindow from "#components/windows/SettingsLibraryWindow.svelte";
import SettingsDetectionWindow from "#components/windows/SettingsDetectionWindow.svelte";
import SettingsOpenSubtitlesWindow from "#components/windows/SettingsOpenSubtitlesWindow.svelte";
import SettingsShortcutsWindow from "#components/windows/SettingsShortcutsWindow.svelte";
import SettingsDiscordWindow from "#components/windows/SettingsDiscordWindow.svelte";
import SettingsBackupsWindow from "#components/windows/SettingsBackupsWindow.svelte";
import HelpAboutWindow from "#components/windows/HelpAboutWindow.svelte";
import HelpGlossaryWindow from "#components/windows/HelpGlossaryWindow.svelte";
import HelpChangelogWindow from "#components/windows/HelpChangelogWindow.svelte";
import LogConsole from "#components/Log/LogConsole.svelte";

/** Composant de chaque clé de `WINDOWS_CONTENT` (« tour » : recouvrement, jamais monté ici). */
export const COMPONENTS: Record<Exclude<WindowContentKey, "tour">, Component<any>> = {
  EncodingPresetsWindow, EncodingPresetEditorWindow, EncodingAutoAssignWindow, EncodingAudioWindow, EncodingVerifyWindow, EncodingBatchWindow,
  RenamingTemplateWindow, RenamingLangtagsWindow, RenamingExclusionsWindow, RenamingPreviewWindow,
  ReleasesWindow,
  StatsEncodingWindow, StatsExtractionWindow, StatsHistoryWindow, StatsFilesWindow,
  SettingsHomeWindow, SettingsAppearanceWindow, SettingsMotionWindow, SettingsNotificationsWindow, SettingsFfmpegWindow, SettingsHardwareWindow, SettingsPathsWindow, SettingsLibraryWindow,
  SettingsDetectionWindow, SettingsOpenSubtitlesWindow, SettingsShortcutsWindow, SettingsDiscordWindow, SettingsBackupsWindow,
  HelpAboutWindow, HelpGlossaryWindow, HelpChangelogWindow, LogConsole,
};


