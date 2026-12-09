import { describe, expect, it } from "vitest";
import { alertCount, logsButtonView } from "../logsModel";

const logs = (...levels: string[]) => levels.map((level) => ({ level }));

describe("logsButtonView", () => {
  it("compte les erreurs et avertissements", () => {
    expect(alertCount(logs("info", "warn", "error", "success"))).toBe(2);
    expect(logsButtonView(logs("warn", "error"))).toEqual({ showBadge: true, count: 2, ariaLabel: "Activité, 2 nouvelles alertes" });
  });

  it("ne compte que les alertes arrivées depuis la dernière lecture", () => {
    expect(logsButtonView(logs("warn", "error"), 2)).toEqual({ showBadge: false, count: 0, ariaLabel: "Activité" });
    expect(logsButtonView(logs("warn", "error", "error"), 2).count).toBe(1);
    expect(logsButtonView(logs("error"), 2).ariaLabel).toBe("Activité, 1 nouvelle alerte");
  });

  it("logs vidés depuis la lecture : tout ce qui reste est nouveau", () => {
    expect(logsButtonView(logs("error"), 5).count).toBe(1);
  });
});
