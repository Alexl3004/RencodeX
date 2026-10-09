import { describe, it, expect } from "vitest";
import { restoreTab } from "../app/activeTab";

const TABS = ["home", "encoding", "renaming", "stats", "logs", "settings"] as const;

describe("restoreTab", () => {
  it("restaure un onglet valide", () => expect(restoreTab("stats", TABS, "home")).toBe("stats"));
  it("rien de sauvegardé → défaut", () => expect(restoreTab(null, TABS, "home")).toBe("home"));
  it("onglet inconnu (ancienne version) → défaut", () => expect(restoreTab("ancien", TABS, "home")).toBe("home"));
  it("chaîne vide → défaut", () => expect(restoreTab("", TABS, "home")).toBe("home"));
});
