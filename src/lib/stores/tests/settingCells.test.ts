import { expect, it } from "vitest";
import { audioCell, detectionCell, openSubtitlesCell } from "../../ui/settingCells";
import { SETTINGS_INDEX } from "../prefs/settingsIndex";
import { DETECTION_KEY_ANCHOR } from "../app/detectionMenuModel";
import { OS_CREDENTIALS_ANCHOR, OS_LANGUAGES_ANCHOR } from "../app/opensubtitlesMenuModel";

it("chaque réglage de la recherche ouvre une case (l'attribution est hors des cases)", () => {
  const of = (w: string) => SETTINGS_INDEX.filter((e) => e.window === w && !e.label.startsWith("Attribution")).map((e) => e.anchor ?? e.label);
  expect(of("settings-detection").map(detectionCell)).toEqual(["on", "key", "cache", "history"]);
  expect(of("settings-opensubtitles").map(openSubtitlesCell)).toEqual(["on", "account", "quota", "langs"]);
});
it("les menus ouvrent la clé, les identifiants et les langues", () => {
  expect(detectionCell(DETECTION_KEY_ANCHOR)).toBe("key");
  expect(openSubtitlesCell(OS_CREDENTIALS_ANCHOR)).toBe("account");
  expect(openSubtitlesCell(OS_LANGUAGES_ANCHOR)).toBe("langs");
});
it("Règles audio : le profil et le débit sont hors des cases", () => {
  expect(["Profil", "Débit des pistes converties", "Format d'origine", "Effet sur vos fichiers"].map(audioCell)).toEqual([null, null, "rules", "effect"]);
  expect(audioCell(undefined)).toBeNull();
});
