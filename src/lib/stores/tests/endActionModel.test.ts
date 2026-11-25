import { describe, expect, it } from "vitest";
import { countdownCopy, endActionLabel, endActionOptions, isEndActionId } from "../encoding/endActionModel";

describe("endActionModel", () => {
  it("ne propose la veille prolongée que si Windows l'a activée", () => {
    expect(endActionOptions(false).map((o) => o.id)).toEqual(["none", "sleep", "shutdown"]);
    expect(endActionOptions(true).map((o) => o.id)).toEqual(["none", "sleep", "hibernate", "shutdown"]);
  });

  it("libellés et identifiants", () => {
    expect(endActionLabel("shutdown")).toBe("Arrêt du PC");
    expect(isEndActionId("sleep")).toBe(true);
    expect(isEndActionId("reboot")).toBe(false);
  });

  it("textes du compte à rebours", () => {
    const c = countdownCopy("sleep", 41.2);
    expect(c.title).toBe("Mise en veille dans 42 s");
    expect(c.body).toContain("se mettre en veille");
    expect(countdownCopy("shutdown", 10).now).toBe("Éteindre maintenant");
    expect(countdownCopy("hibernate", -3).title).toBe("Veille prolongée dans 0 s");
  });
});
