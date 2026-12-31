import { describe, expect, it } from "vitest";
import { explainBotError, kindLabel, mergeHistory, recentFailures, shortTime, type SentMessage } from "../../../ui/setting/bot/botHistory";

const NOW = new Date(2026, 11, 31, 23, 0).getTime();
const msg = (at: number, error?: string): SentMessage => ({ at, kind: "start", text: "", channel: "1", error });

describe("historique des messages du bot", () => {
  it("réunit les deux historiques, le plus récent en tête", () => {
    expect(mergeHistory([msg(3), msg(1)], undefined, [msg(2)]).map((m) => m.at)).toEqual([3, 2, 1]);
  });
  it("ne compte que les échecs des 7 derniers jours", () => {
    expect(recentFailures([msg(NOW - 1000, "x"), msg(NOW - 1000), msg(NOW - 8 * 86_400_000, "x")], NOW)).toBe(1);
  });
  it("donne l'heure aujourd'hui, la date sinon", () => {
    expect(shortTime(NOW - 60_000, NOW)).toBe("22:59");
    expect(shortTime(NOW - 86_400_000, NOW)).toBe("30/12");
    expect([kindLabel("daily"), kindLabel("inconnu")]).toEqual(["Message du jour", "Message"]);
  });
});

describe("erreurs du bot en clair", () => {
  it("reconnaît la cause et propose de changer le token seulement s'il est en cause", () => {
    for (const raw of ["Token refusé par Discord (401) : vérifie le token du bot.", "Token refusé par Discord (4004)"]) expect(explainBotError(raw)).toMatchObject({ title: "Discord a refusé le token.", token: true });
    expect(explainBotError("Intent non autorisé (4014)").advice).toContain("portail");
    expect(explainBotError("HTTP 403").title).toContain("droits");
    expect(explainBotError("réseau : dns error").title).toBe("Discord est injoignable.");
    expect(explainBotError("Autre chose")).toEqual({ title: "Le bot a rencontré une erreur.", advice: "Autre chose", token: false });
  });
});
