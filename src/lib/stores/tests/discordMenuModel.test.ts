import { describe, it, expect } from "vitest";
import { buildDiscordMenu, DISCORD_OPEN_LABEL, type DiscordMenuInput } from "../app/discordMenuModel";

const input = (o: Partial<DiscordMenuInput> = {}): DiscordMenuInput => ({
  status: "disconnected", botName: null, uptime: "—", botStopped: false,
  starting: false, stopping: false, restarting: false, enabled: true, hasToken: true, canStart: true, ...o,
});

describe("buildDiscordMenu", () => {
  it("connecté : nom, durée, arrêt et redémarrage possibles, pas de démarrage", () => {
    const m = buildDiscordMenu(input({ status: "connected", botName: "RenBot", uptime: "1h 05m" }));
    expect(m.value).toBe("Connecté");
    expect(m.infoLine).toBe("Connecté : RenBot · 1h 05m");
    expect(m.dotColor).toBe("var(--color-success)");
    expect(m.start.disabled).toBe(true);
    expect(m.stop.disabled).toBe(false);
    expect(m.restart.disabled).toBe(false);
    expect(m.openLabel).toBe(DISCORD_OPEN_LABEL);
  });

  it("connecté sans nom ni durée", () => {
    expect(buildDiscordMenu(input({ status: "connected" })).infoLine).toBe("Connecté : bot");
  });

  it("déconnecté : seul « Démarrer » est possible", () => {
    const m = buildDiscordMenu(input());
    expect(m.value).toBe("Déconnecté");
    expect(m.infoLine).toBe("Bot déconnecté");
    expect([m.start.disabled, m.stop.disabled, m.restart.disabled]).toEqual([false, true, true]);
  });

  it("« Démarrer » inactif sans token ou sans salon", () => {
    expect(buildDiscordMenu(input({ canStart: false })).start.disabled).toBe(true);
  });

  it("arrêté manuellement", () => {
    const m = buildDiscordMenu(input({ botStopped: true }));
    expect(m.value).toBe("Arrêté");
    expect(m.infoLine).toBe("Bot arrêté");
    expect(m.start.disabled).toBe(false);
  });

  it("en connexion : arrêt possible, pas de démarrage ; « Redémarrer » exige un token", () => {
    const m = buildDiscordMenu(input({ status: "connecting", hasToken: false }));
    expect(m.infoLine).toBe("Connexion en cours…");
    expect([m.start.disabled, m.stop.disabled, m.restart.disabled]).toEqual([true, false, true]);
  });

  it("une action en cours désactive les trois entrées et change son libellé", () => {
    const m = buildDiscordMenu(input({ status: "connected", restarting: true }));
    expect([m.start.disabled, m.stop.disabled, m.restart.disabled]).toEqual([true, true, true]);
    expect(m.restart.label).toBe("Redémarrage…");
    expect(buildDiscordMenu(input({ stopping: true, status: "connected" })).stop.label).toBe("Arrêt…");
    expect(buildDiscordMenu(input({ starting: true })).start.label).toBe("Démarrage…");
  });

  it("alerte sur le titre seulement en erreur ET Discord activé", () => {
    expect(buildDiscordMenu(input({ status: "error" })).titleAlert).toBe(true);
    expect(buildDiscordMenu(input({ status: "error", enabled: false })).titleAlert).toBe(false);
    expect(buildDiscordMenu(input({ status: "connected" })).titleAlert).toBe(false);
    const err = buildDiscordMenu(input({ status: "error" }));
    expect(err.infoLine).toBe("Erreur de connexion");
    expect(err.dotColor).toBe("var(--color-danger)");
  });
});
