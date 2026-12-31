import { expect, it } from "vitest";
import { audioCell } from "../../ui/settingCells";
import detectionPage from "../../../ui/setting/detection/DetectionOverview.svelte?raw";
import openSubtitlesPage from "../../../ui/setting/OpenSubtitlesTab.svelte?raw";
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
