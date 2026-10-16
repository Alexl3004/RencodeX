import { describe, it, expect } from "vitest";
import {
  parseUserId, formatUptime, fmtSecs, statusLabel, statusColor, sameIds, canStartBot, BOT_COMMANDS,
  formatAgo, formatLogText, filterLog, canRestartAfterSave, type BotLogEntry,
} from "../../../ui/setting/bot/botModel";

describe("parseUserId", () => {
  it("accepte 17 à 20 chiffres et normalise", () => {
    expect(parseUserId(" 123456789012345678 ")).toBe("123456789012345678");
    expect(parseUserId("12345678901234567")).toBe("12345678901234567");
  });
  it("refuse trop court, trop long, non numérique, zéro et > u64", () => {
    expect(parseUserId("1234567890123456")).toBeNull();
    expect(parseUserId("123456789012345678901")).toBeNull();
    expect(parseUserId("12345678901234567a")).toBeNull();
    expect(parseUserId("00000000000000000")).toBeNull();
    expect(parseUserId("99999999999999999999")).toBeNull(); // 20 chiffres > 2^64
  });
});

describe("durées", () => {
  it("formatUptime", () => {
    expect(formatUptime(null, 1000)).toBe("—");
    expect(formatUptime(0, 1000)).toBe("—");
    const t0 = 1_000_000;
    expect(formatUptime(t0, t0 + 249_000)).toBe("4m 09s");
    expect(formatUptime(t0, t0 + 3_900_000)).toBe("1h 05m");
    expect(formatUptime(t0, t0 - 5000)).toBe("0m 00s");
  });
  it("fmtSecs", () => {
    expect(fmtSecs(0)).toBe("—");
    expect(fmtSecs(NaN)).toBe("—");
    expect(fmtSecs(42)).toBe("42s");
    expect(fmtSecs(185)).toBe("3m 05s");
  });
});

describe("état", () => {
  it("libellés et couleurs", () => {
    expect(statusLabel("connected")).toBe("Connecté");
    expect(statusLabel("connecting")).toBe("Connexion…");
    expect(statusLabel("error")).toBe("Erreur");
    expect(statusLabel("disconnected")).toBe("Déconnecté");
    expect(statusColor("error")).toContain("danger");
  });
  it("sameIds / canStartBot / commandes", () => {
    expect(sameIds(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameIds(["a", "b"], ["b", "a"])).toBe(false);
    expect(canStartBot("t", "c")).toBe(true);
    expect(canStartBot("", "c")).toBe(false);
    expect(new Set(BOT_COMMANDS.map((c) => c.cmd)).size).toBe(BOT_COMMANDS.length);
  });
});

describe("formatAgo", () => {
  const t = 1_000_000_000;
  it("paliers", () => {
    expect(formatAgo(t, t + 3_000)).toBe("à l'instant");
    expect(formatAgo(t, t + 42_000)).toBe("il y a 42 s");
    expect(formatAgo(t, t + 3 * 60_000)).toBe("il y a 3 min");
    expect(formatAgo(t, t + 2 * 3_600_000)).toBe("il y a 2 h");
    expect(formatAgo(t, t + 4 * 86_400_000)).toBe("il y a 4 j");
  });
  it("horloge en retard : jamais négatif", () => {
    expect(formatAgo(t, t - 5_000)).toBe("à l'instant");
  });
});

describe("journal", () => {
  const e = (id: number, type: BotLogEntry["type"], msg: string): BotLogEntry => ({ id, time: "10:00:0" + id, msg, type });
  const list = [e(3, "error", "c"), e(2, "success", "b"), e(1, "info", "a")]; // récent en tête

  it("filterLog garde les erreurs seulement", () => {
    expect(filterLog(list, "all")).toHaveLength(3);
    expect(filterLog(list, "error").map((x) => x.msg)).toEqual(["c"]);
  });
  it("formatLogText exporte dans l'ordre chronologique", () => {
    expect(formatLogText(list)).toBe("10:00:01 [info] a\n10:00:02 [success] b\n10:00:03 [error] c");
    expect(formatLogText([])).toBe("");
  });
});

describe("canRestartAfterSave", () => {
  it("seulement si le bot tourne ou se connecte", () => {
    expect(canRestartAfterSave("connected")).toBe(true);
    expect(canRestartAfterSave("connecting")).toBe(true);
    expect(canRestartAfterSave("disconnected")).toBe(false);
    expect(canRestartAfterSave("error")).toBe(false);
  });
});
