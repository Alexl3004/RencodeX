import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS, modifiedSettings, whereOf } from "../app/modifiedSettings";

describe("modifiedSettings", () => {
  it("ne liste rien quand tout est au défaut", () => {
    expect(modifiedSettings({ ...SETTING_DEFAULTS })).toEqual([]);
  });

  it("liste les réglages modifiés avec leur emplacement et les deux valeurs", () => {
    const rows = modifiedSettings({ ...SETTING_DEFAULTS, onOutputExists: "number", startRecapAuto: false, themeMode: "system" });
    expect(rows.map((r) => r.id)).toEqual(["themeMode", "onOutputExists", "startRecapAuto"]);
    expect(rows[1]).toMatchObject({
      value: "numéroter", defaultValue: "ignorer", windowId: "settings-paths",
      anchor: "Si la sortie existe déjà", where: "Encodage › Sortie",
    });
    expect(rows[2]).toMatchObject({ value: "désactivé", defaultValue: "activé", where: "Encodage › Déroulement du lot" });
    expect(rows[0]).toMatchObject({ value: "Système", defaultValue: "Sombre", where: "Paramètres › Apparence" });
  });

  it("nomme l'emplacement par espace puis section", () => {
    expect(whereOf("settings-library")).toBe("Encodage › Rangement");
    expect(whereOf("settings-notifications")).toBe("Paramètres › Notifications et Windows");
  });
});
