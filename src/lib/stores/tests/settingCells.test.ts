import { expect, it } from "vitest";
import { appearanceTab, audioCell, libraryTab, notificationsPage, queueView } from "../../ui/settingCells";
import detectionPage from "../../../ui/setting/detection/DetectionOverview.svelte?raw";
import openSubtitlesPage from "../../../ui/setting/OpenSubtitlesTab.svelte?raw";
import ffmpegPage from "../../../ui/setting/FfmpegTab.svelte?raw";
import backupsPage from "../../../ui/setting/BackupsPanel.svelte?raw";
import libraryPage from "../../../ui/setting/LibraryTab.svelte?raw";
import appMessages from "../../../ui/setting/notifications/AppMessages.svelte?raw";
import systemAlerts from "../../../ui/setting/notifications/SystemAlerts.svelte?raw";
import themePage from "../../../ui/setting/ThemePicker.svelte?raw";
import sizePage from "../../../ui/setting/AppearanceSizeGroup.svelte?raw";
import queuePage from "../../../ui/setting/AppearanceQueueGroup.svelte?raw";
import motionPage from "../../../ui/setting/MotionTab.svelte?raw";
import pathsPage from "../../../ui/setting/PathsTab.svelte?raw";
import existsPage from "../../../ui/setting/OutputExistsGroup.svelte?raw";
import { SETTINGS_INDEX, norm } from "../prefs/settingsIndex";
import { DETECTION_KEY_ANCHOR } from "../app/detectionMenuModel";
import { OS_CREDENTIALS_ANCHOR, OS_LANGUAGES_ANCHOR } from "../app/opensubtitlesMenuModel";

it("Détection et OpenSubtitles : la recherche et les menus visent un texte affiché dès l'ouverture", () => {
  const pages = { "settings-detection": norm(detectionPage), "settings-opensubtitles": norm(openSubtitlesPage) };
  const wanted = SETTINGS_INDEX.filter((e) => e.window in pages && !e.label.startsWith("Attribution")).map((e) => [e.window, e.anchor ?? e.label]);
  wanted.push(["settings-detection", DETECTION_KEY_ANCHOR], ["settings-opensubtitles", OS_CREDENTIALS_ANCHOR], ["settings-opensubtitles", OS_LANGUAGES_ANCHOR]);
  expect(wanted.length).toBeGreaterThan(9);
  for (const [win, anchor] of wanted) expect(pages[win as keyof typeof pages], `${win} › ${anchor}`).toMatch(new RegExp(`[">]${norm(anchor)}`));
});
it("Règles audio : le profil et le débit sont hors des cases", () => {
  expect(["Profil", "Débit des pistes converties", "Format d'origine", "Effet sur vos fichiers"].map(audioCell)).toEqual([null, null, "rules", "effect"]);
  expect(audioCell(undefined)).toBeNull();
});
it("FFmpeg, Sauvegardes, Rangement et Notifications : chaque réglage cherché existe, dans le bon onglet", () => {
  const of = (win: string) => SETTINGS_INDEX.filter((e) => e.window === win).map((e) => ({ sub: e.sub, anchor: e.anchor ?? e.label }));
  const has = (page: string, anchor: string) => expect(norm(page), anchor).toMatch(new RegExp(`[">]\\s*${norm(anchor)}`));
  for (const { anchor } of of("settings-ffmpeg")) has(ffmpegPage, anchor);
  for (const { anchor } of of("settings-backups")) has(backupsPage, anchor);
  const library = of("settings-library");
  expect(library).toHaveLength(10);
  for (const { anchor } of library) { has(libraryPage, anchor); expect(libraryTab(anchor), anchor).not.toBeNull(); }
  const notifications = of("settings-notifications");
  expect(notifications).toHaveLength(9);
  for (const { sub, anchor } of notifications) {
    has(sub === "app" ? appMessages : systemAlerts, anchor);
    expect(notificationsPage(anchor), anchor).toBe(sub === "app" ? "app" : "windows");
  }
});
it("Apparence, Animations et Sortie : chaque réglage cherché existe, dans le bon onglet", () => {
  const of = (win: string) => SETTINGS_INDEX.filter((e) => e.window === win).map((e) => e.anchor ?? e.label);
  const has = (page: string, anchor: string) => expect(norm(page), anchor).toMatch(new RegExp(`[">]\\s*${norm(anchor)}`));
  const pages = { theme: themePage, size: sizePage, queue: queuePage, reset: "" };
  const appearance = of("settings-appearance");
  expect(appearance.length).toBeGreaterThan(20);
  for (const anchor of appearance) {
    const tab = appearanceTab(anchor);
    expect(tab, anchor).not.toBeNull();
    has(pages[tab!], anchor);
  }
  expect(["Image", "Infos sous l'image", "Infos de la sous-ligne", "Contenu de la file"].map(queueView)).toEqual(["grid", "grid", "list", null]);
  for (const anchor of of("settings-motion")) has(motionPage, anchor);
  for (const anchor of of("settings-paths")) has(pathsPage + existsPage, anchor);
});
