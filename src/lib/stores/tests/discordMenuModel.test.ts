import { describe, it, expect } from "vitest";
import {
  buildDiscordMenu, discordNotifKey, DISCORD_NOTIF_IDS, DISCORD_OPEN_LABEL, type DiscordMenuInput,
} from "../app/discordMenuModel";

const input = (o: Partial<DiscordMenuInput> = {}): DiscordMenuInput => ({
  status: "disconnected", botName: null, uptime: "—", botStopped: false,
  starting: false, stopping: false, restarting: false, enabled: true, hasToken: true, canStart: true,
  notify: { start: true, file_done: true, progress: false, summary: true, error: true }, windowOpen: false,
  lastEvent: null, now: 1_000_000, lastError: null, testing: false, testResult: null, ...o,
});

describe("buildDiscordMenu", () => {
  it("buildDiscordMenu", () => {
    // connecté : nom, durée, arrêt et redémarrage possibles, pas de démarrage
    {
      const m = buildDiscordMenu(input({ status: "connected", botName: "RenBot", uptime: "1h 05m" }));
      expect(m.value).toBe("Connecté");
      expect(m.infoLine).toBe("Connecté : RenBot · 1h 05m");
      expect(m.dotColor).toBe("var(--color-success)");
      expect(m.start.disabled).toBe(true);
      expect(m.stop.disabled).toBe(false);
      expect(m.restart.disabled).toBe(false);
      expect(m.openLabel).toBe(DISCORD_OPEN_LABEL);
    }
    // connecté sans nom ni durée
    {
      expect(buildDiscordMenu(input({ status: "connected" })).infoLine).toBe("Connecté : bot");
    }
    // déconnecté : seul « Démarrer » est possible
    {
      const m = buildDiscordMenu(input());
      expect(m.value).toBe("Déconnecté");
      expect(m.infoLine).toBe("Bot déconnecté");
      expect([m.start.disabled, m.stop.disabled, m.restart.disabled]).toEqual([false, true, true]);
    }
    // « Démarrer » inactif sans token ou sans salon
    {
      expect(buildDiscordMenu(input({ canStart: false })).start.disabled).toBe(true);
    }
    // arrêté manuellement
    {
      const m = buildDiscordMenu(input({ botStopped: true }));
      expect(m.value).toBe("Arrêté");
      expect(m.infoLine).toBe("Bot arrêté");
      expect(m.start.disabled).toBe(false);
    }
    // en connexion : arrêt possible, pas de démarrage ; « Redémarrer » exige un token
    {
      const m = buildDiscordMenu(input({ status: "connecting", hasToken: false }));
      expect(m.infoLine).toBe("Connexion en cours…");
      expect([m.start.disabled, m.stop.disabled, m.restart.disabled]).toEqual([true, false, true]);
    }
    // une action en cours désactive les trois entrées et change son libellé
    {
      const m = buildDiscordMenu(input({ status: "connected", restarting: true }));
      expect([m.start.disabled, m.stop.disabled, m.restart.disabled]).toEqual([true, true, true]);
      expect(m.restart.label).toBe("Redémarrage…");
      expect(buildDiscordMenu(input({ stopping: true, status: "connected" })).stop.label).toBe("Arrêt…");
      expect(buildDiscordMenu(input({ starting: true })).start.label).toBe("Démarrage…");
    }
    // alerte sur le titre seulement en erreur ET Discord activé
    {
      expect(buildDiscordMenu(input({ status: "error" })).titleAlert).toBe(true);
      expect(buildDiscordMenu(input({ status: "error", enabled: false })).titleAlert).toBe(false);
      expect(buildDiscordMenu(input({ status: "connected" })).titleAlert).toBe(false);
      const err = buildDiscordMenu(input({ status: "error" }));
      expect(err.infoLine).toBe("Erreur de connexion");
      expect(err.dotColor).toBe("var(--color-danger)");
    }
  });
});

describe("buildDiscordMenu — notifications", () => {
  it("buildDiscordMenu — notifications", () => {
    // une case par type, dans l'ordre de la fenêtre, avec l'état enregistré
    {
      const m = buildDiscordMenu(input());
      expect(m.notifications.map((n) => [n.id, n.checked])).toEqual([
        ["start", true], ["file_done", true], ["progress", false], ["summary", true], ["error", true],
      ]);
      expect(m.notifications.map((n) => n.label)).toEqual([
        "Début d'encodage", "Fichier terminé", "Progression", "Résumé global", "Erreur d'encodage",
      ]);
      expect(m.notifications.every((n) => !n.disabled)).toBe(true);
      expect(m.notifLockedLine).toBeNull();
    }
    // fenêtre Bot Discord ouverte : cases inactives, raison affichée
    {
      const m = buildDiscordMenu(input({ windowOpen: true }));
      expect(m.notifications.every((n) => n.disabled)).toBe(true);
      expect(m.notifLockedLine).toBe("Modifiables après fermeture de la fenêtre");
    }
    // la clé de configuration suit l'id du type
    {
      expect(DISCORD_NOTIF_IDS.map(discordNotifKey)).toEqual([
        "discord_notify_start", "discord_notify_file_done", "discord_notify_progress", "discord_notify_summary", "discord_notify_error",
      ]);
    }
  });
});

describe("buildDiscordMenu — dernier événement, test, erreur", () => {
  it("buildDiscordMenu — dernier événement, test, erreur", () => {
    // dernier événement : message et ancienneté ; rien sans événement
    {
      expect(buildDiscordMenu(input()).eventLine).toBeNull();
      const m = buildDiscordMenu(input({ lastEvent: { msg: "Reconnecté", at: 1_000_000 - 3 * 60_000 }, now: 1_000_000 }));
      expect(m.eventLine).toBe("Dernier événement : Reconnecté · il y a 3 min");
    }
    // « Tester la connexion » : inactif sans token ou pendant un test
    {
      expect(buildDiscordMenu(input()).test).toEqual({ label: "Tester la connexion", disabled: false });
      expect(buildDiscordMenu(input({ hasToken: false })).test.disabled).toBe(true);
      expect(buildDiscordMenu(input({ testing: true })).test).toEqual({ label: "Test en cours…", disabled: true });
    }
    // résultat du test : ton selon le succès, absent avant le premier test
    {
      expect(buildDiscordMenu(input()).testResult).toBeNull();
      expect(buildDiscordMenu(input({ testResult: { ok: true, message: "Connexion OK" } })).testResult).toEqual({ tone: "success", text: "Connexion OK" });
      expect(buildDiscordMenu(input({ testResult: { ok: false, message: "Token refusé" } })).testResult).toEqual({ tone: "danger", text: "Token refusé" });
    }
    // « Copier la dernière erreur » : seulement quand une erreur est connue
    {
      expect(buildDiscordMenu(input()).copyError).toBeNull();
      expect(buildDiscordMenu(input({ lastError: "401 Unauthorized" })).copyError).toEqual({ label: "Copier la dernière erreur" });
    }
  });
});
