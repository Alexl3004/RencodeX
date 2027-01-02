import { expect, it } from "vitest";
import { exclusionsTab, langTagsTab, templateTab, appearanceTab, backupsTab, libraryTab, notificationsPage, queueView, verifyTab } from "../../ui/settingCells";
import detectionPage from "../../../ui/setting/detection/DetectionSettings.svelte?raw";
import detectionWindow from "../../../ui/windows/SettingsDetectionWindow.svelte?raw";
import openSubtitlesWindow from "../../../ui/windows/SettingsOpenSubtitlesWindow.svelte?raw";
import resetPage from "../../../ui/setting/ResetPanel.svelte?raw";
import windowsAlerts from "../../../ui/setting/notifications/WindowsIntegration.svelte?raw";
import codecAlerts from "../../../ui/setting/notifications/CodecAlerts.svelte?raw";
import openSubtitlesPage from "../../../ui/setting/OpenSubtitlesTab.svelte?raw";
import ffmpegPage from "../../../ui/setting/FfmpegTab.svelte?raw";
import backupsPage from "../../../ui/setting/BackupsPanel.svelte?raw";
import libraryPage from "../../../ui/setting/LibraryTab.svelte?raw";
import appMessages from "../../../ui/setting/notifications/AppMessages.svelte?raw";
import themePage from "../../../ui/setting/ThemePicker.svelte?raw";
import sizePage from "../../../ui/setting/AppearanceSizeGroup.svelte?raw";
import queuePage from "../../../ui/setting/AppearanceQueueGroup.svelte?raw";
import motionPage from "../../../ui/setting/MotionTab.svelte?raw";
import pathsPage from "../../../ui/setting/PathsTab.svelte?raw";
import existsPage from "../../../ui/setting/OutputExistsGroup.svelte?raw";
import audioPage from "../../../ui/encoding/AudioTab.svelte?raw";
import audioTable from "../../../ui/encoding/AudioCodecTable.svelte?raw";
import rulesPage from "../../../ui/encoding/AutoPresetRules.svelte?raw";
import verifyPage from "../../../ui/encoding/VerifyTab.svelte?raw";
import batchPage from "../../../ui/setting/BatchFlowTab.svelte?raw";
import templatePage from "../../../ui/renaming/TemplateEditor.svelte?raw";
import langTagsPage from "../../../ui/renaming/LangTagsTab.svelte?raw";
import shortcutsPage from "../../../ui/setting/ShortcutsTab.svelte?raw";
import presetsPage from "../../../ui/encoding/PresetsLibrary.svelte?raw";
import presetSheet from "../../../ui/encoding/PresetsTab.svelte?raw";
import presetRecap from "../../../ui/encoding/PresetRecap.svelte?raw";
import presetFile from "../../../ui/encoding/PresetContainer.svelte?raw";
import presetSubs from "../../../ui/encoding/PresetSubtitles.svelte?raw";
import presetTracks from "../../../ui/encoding/PresetTracks.svelte?raw";
import trialPage from "../../../ui/renaming/PreviewTab.svelte?raw";
import { SETTINGS_INDEX, norm } from "../prefs/settingsIndex";
import { BLOCKS, GLOBAL_OPTIONS } from "#lib/renaming/blockSettingsModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { BUILTIN_PRESETS } from "../prefs/builtinPresets";
import { DETECTION_KEY_ANCHOR } from "../app/detectionMenuModel";
import { OS_CREDENTIALS_ANCHOR, OS_LANGUAGES_ANCHOR } from "../app/opensubtitlesMenuModel";

it("Détection et OpenSubtitles : la recherche et les menus visent un texte affiché dès l'ouverture", () => {
  const pages = { "settings-detection": norm(detectionPage + detectionWindow), "settings-opensubtitles": norm(openSubtitlesPage + openSubtitlesWindow) };
  const wanted = SETTINGS_INDEX.filter((e) => e.window in pages && !e.label.startsWith("Attribution")).map((e) => [e.window, e.anchor ?? e.label]);
  wanted.push(["settings-detection", DETECTION_KEY_ANCHOR], ["settings-opensubtitles", OS_CREDENTIALS_ANCHOR], ["settings-opensubtitles", OS_LANGUAGES_ANCHOR]);
  expect(wanted.length).toBeGreaterThan(9);
  for (const [win, anchor] of wanted) expect(pages[win as keyof typeof pages], `${win} › ${anchor}`).toMatch(new RegExp(`[">]${norm(anchor)}`));
});
it("Pages d'Encodage : chaque réglage cherché existe, dans le bon onglet", () => {
  const pages = { "encoding-audio": audioPage + audioTable, "encoding-auto-assign": rulesPage, "encoding-batch": batchPage, "encoding-verify": verifyPage };
  const entries = [...SETTINGS_INDEX, ...ENCODING_INDEX].filter((e) => e.window in pages);
  expect(entries.length).toBeGreaterThan(16);
  for (const e of entries) {
    const anchor = e.anchor ?? e.label;
    expect(norm(pages[e.window as keyof typeof pages]), `${e.window} › ${anchor}`).toMatch(new RegExp(`[">]\\s*${norm(anchor)}`));
    if (e.window === "encoding-verify") expect(verifyTab(anchor), anchor).toBe(/critère/.test(anchor) ? "criteria" : "checks");
  }
});
it("FFmpeg, Sauvegardes, Rangement et Notifications : chaque réglage cherché existe, dans le bon onglet", () => {
  const of = (win: string) => SETTINGS_INDEX.filter((e) => e.window === win).map((e) => ({ sub: e.sub, anchor: e.anchor ?? e.label }));
  const has = (page: string, anchor: string) => expect(norm(page), anchor).toMatch(new RegExp(`[">]\\s*${norm(anchor)}`));
  for (const { anchor } of of("settings-ffmpeg")) has(ffmpegPage, anchor);
  for (const { anchor } of of("settings-backups")) { has(backupsPage + resetPage, anchor); expect(backupsTab(anchor), anchor).not.toBeNull(); }
  const library = of("settings-library");
  expect(library).toHaveLength(10);
  for (const { anchor } of library) { has(libraryPage, anchor); expect(libraryTab(anchor), anchor).not.toBeNull(); }
  const notifications = of("settings-notifications");
  expect(notifications).toHaveLength(10);
  for (const { sub, anchor } of notifications) {
    has({ app: appMessages, windows: windowsAlerts, codec: codecAlerts }[sub as "app" | "windows" | "codec"], anchor);
    expect(notificationsPage(anchor), anchor).toBe(sub);
  }
});
it("Apparence, Animations et Sortie : chaque réglage cherché existe, dans le bon onglet", () => {
  const of = (win: string) => SETTINGS_INDEX.filter((e) => e.window === win).map((e) => e.anchor ?? e.label);
  const has = (page: string, anchor: string) => expect(norm(page), anchor).toMatch(new RegExp(`[">]\\s*${norm(anchor)}`));
  const pages = { theme: themePage, size: sizePage, queue: queuePage };
  const appearance = of("settings-appearance");
  expect(appearance.length).toBeGreaterThan(20);
  for (const anchor of appearance) {
    const tab = appearanceTab(anchor);
    expect(tab, anchor).not.toBeNull();
    has(pages[tab!], anchor);
  }
  expect(["Image", "Infos sous l'image", "Infos de la sous-ligne", "Lignes de la liste", "Éléments par ligne", "Vue réglée"].map(queueView)).toEqual(["grid", "grid", "list", "list", "grid", null]);
  for (const anchor of of("settings-motion")) has(motionPage, anchor);
  for (const anchor of of("settings-paths")) has(pathsPage + existsPage, anchor);
});
it("Pages de Nommage : chaque réglage cherché existe, dans le bon onglet", () => {
  const pages = { "renaming-template": templatePage, "renaming-langtags": langTagsPage, "renaming-preview": trialPage };
  const blocks = [...BLOCKS, ...GLOBAL_OPTIONS].map((b) => b.label);
  const entries = RENAMING_INDEX.filter((e) => e.window in pages);
  expect(entries.length).toBeGreaterThan(14);
  for (const e of entries) {
    const anchor = e.anchor ?? e.label;
    if (e.window === "renaming-template" && blocks.some((b) => norm(b).startsWith(norm(anchor)))) continue;
    expect(norm(pages[e.window as keyof typeof pages]), `${e.window} › ${anchor}`).toMatch(new RegExp(`[">]\\s*${norm(anchor).replace(/[()?.]/g, "\\$&")}`));
  }
  expect(["Le nom", "Deviendra", "Entre les blocs", "Modèle en texte", "Titre", "Tous les blocs et leurs écritures"].map(templateTab)).toEqual(["model", "model", "model", "text", "formats", "formats"]);
  expect(["Règles", "Tester les règles", "Alias de région"].map(langTagsTab)).toEqual(["rules", "rules", "aliases"]);
  expect(RENAMING_INDEX.filter((e) => e.window === "renaming-exclusions").map((e) => exclusionsTab(e.anchor ?? e.label))).toEqual(["groups", "tags", "providers", "sources"]);
});
it("Raccourcis et Préréglages : chaque réglage cherché existe", () => {
  const entries = [...SETTINGS_INDEX, ...ENCODING_INDEX].filter((e) => e.window === "settings-shortcuts" || e.window === "encoding-presets" || (e.window === "encoding-preset-editor" && !/^(Langues|Garder les|Choisir la piste|Jeux prêts|Sous-titres par défaut)/.test(e.anchor ?? e.label)));
  expect(entries.length).toBeGreaterThan(4);
  const names = BUILTIN_PRESETS.map((p) => `>${p.label}`).join("");
  const sheets = presetsPage + presetSheet + presetFile + presetSubs + presetTracks;
  const pages = { "settings-shortcuts": shortcutsPage, "encoding-preset-editor": sheets, "encoding-presets": presetsPage + presetSheet + presetRecap + names };
  for (const e of entries) {
    const anchor = e.anchor ?? e.label;
    expect(norm(pages[e.window as keyof typeof pages]), `${e.window} › ${anchor}`).toMatch(new RegExp(`[">]\\s*${norm(anchor).replace(/[()]/g, "\\$&")}`));
  }
});
