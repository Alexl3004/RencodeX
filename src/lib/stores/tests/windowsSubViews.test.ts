import { describe, it, expect } from "vitest";
import { resolveSub, openWindow, INITIAL_WINDOWS_STATE } from "../app/windowsModel";
import { NAV_ALLOWED, NAV_DEFAULTS, restoreNav } from "../app/navModel";
import { SETTINGS_INDEX } from "../prefs/settingsIndex";
import { DISCORD_TABS, NOTIFICATIONS_TABS } from "../../ui/windowTabs";

describe("sous-vues des fenêtres", () => {
  it("sous-vues des fenêtres", () => {
    // Discord et Notifications acceptent leurs vues, rien d'autre
    {
      expect(resolveSub("settings-discord", "encoding")).toBe("encoding");
      expect(resolveSub("settings-notifications", "windows")).toBe("windows");
      expect(resolveSub("settings-notifications", "codec")).toBe("codec");
      // Une vue d'une autre fenêtre n'est pas valide ici.
      expect(resolveSub("settings-notifications", "encoding")).toBeUndefined();
      expect(resolveSub("settings-discord", "windows")).toBeUndefined();
      expect(resolveSub("settings-notifications", "inconnue")).toBeUndefined();
      expect(resolveSub("settings-notifications", undefined)).toBeUndefined();
      // Les autres fenêtres n'ont pas de sous-vues.
      expect(resolveSub("settings-paths", "app")).toBeUndefined();
    }
    // les onglets affichés sont exactement les vues autorisées
    {
      expect(NOTIFICATIONS_TABS.map((t) => t.id)).toEqual([...NAV_ALLOWED.settingsNotifications]);
      expect(DISCORD_TABS.map((t) => t.id)).toEqual([...NAV_ALLOWED.settingsDiscord]);
    }
    // la vue demandée d'une ouverture est conservée, et change la fenêtre seulement si elle diffère
    {
      const first = openWindow(INITIAL_WINDOWS_STATE, { id: "settings-notifications", sub: "windows" });
      expect(first.current).toMatchObject({ id: "settings-notifications", sub: "windows" });
      const same = openWindow(first, { id: "settings-notifications", sub: "windows" }, "windows");
      expect(same.seq).toBe(first.seq);
      const other = openWindow(first, { id: "settings-notifications", sub: "codec" }, "windows");
      expect(other.seq).toBe(first.seq + 1);
      expect(other.current?.sub).toBe("codec");
    }
    // la mémoire de navigation restaure la vue Notifications, valide ou non
    {
      expect(NAV_DEFAULTS.settingsNotifications).toBe("app");
      expect(restoreNav(JSON.stringify({ settingsNotifications: "codec" })).settingsNotifications).toBe("codec");
      expect(restoreNav(JSON.stringify({ settingsNotifications: "encoding" })).settingsNotifications).toBe("app");
      expect(restoreNav(JSON.stringify({ settingsDiscord: "encoding" })).settingsNotifications).toBe("app");
    }
    // chaque entrée de l'index de recherche qui précise une vue vise une vue valide de sa fenêtre
    {
      for (const e of SETTINGS_INDEX.filter((x) => x.sub)) {
        expect(resolveSub(e.window, e.sub), `${e.window} › ${e.label}`).toBe(e.sub);
      }
    }
    // les réglages de la fenêtre Notifications pointent tous vers une vue
    {
      const notifs = SETTINGS_INDEX.filter((e) => e.window === "settings-notifications");
      expect(notifs.length).toBeGreaterThan(0);
      for (const e of notifs) expect(e.sub, e.label).toBeDefined();
    }
  });
});
