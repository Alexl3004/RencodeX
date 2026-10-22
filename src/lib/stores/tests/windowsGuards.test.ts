import { beforeEach, describe, expect, it, vi } from "vitest";
import { windows } from "../app/windows.svelte";
import { navMemory } from "../app/nav.svelte";
import { INITIAL_WINDOWS_STATE, createGuardRegistry, discardsCurrent, openWindow } from "../app/windowsModel";
import { canLeaveBot, needsBotConfirm, switchGuarded } from "../app/botGuard";

const deferred = () => {
  let resolve!: (v: boolean) => void;
  const promise = new Promise<boolean>((r) => (resolve = r));
  return { promise, resolve };
};

beforeEach(() => {
  windows.unregisterGuard("settings");
  windows.unregisterGuard("encoding");
  windows.close();
  navMemory.settings = "appearance";
  navMemory.settingsDiscord = "bot";
});

describe("requestClose + garde", () => {
  it("garde qui refuse : la fenêtre reste ouverte, requestClose retourne false, sans exception", async () => {
    windows.open({ id: "settings", section: "discord" });
    windows.registerGuard("settings", async () => false);
    await expect(windows.requestClose("settings")).resolves.toBe(false);
    expect(windows.isOpen("settings")).toBe(true);
  });

  it("garde qui accepte : la fenêtre est fermée", async () => {
    windows.open({ id: "settings" });
    const guard = vi.fn(async () => true);
    windows.registerGuard("settings", guard);
    await expect(windows.requestClose("settings")).resolves.toBe(true);
    expect(guard).toHaveBeenCalledOnce();
    expect(windows.anyOpen).toBe(false);
  });

  it("sans garde : fermeture directe et synchrone", () => {
    windows.open({ id: "encoding" });
    void windows.requestClose();
    expect(windows.anyOpen).toBe(false); // aucun await avant la fermeture
  });

  it("requestClose sans id consulte la garde de la fenêtre courante", async () => {
    windows.open({ id: "settings" });
    windows.registerGuard("settings", async () => false);
    expect(await windows.requestClose()).toBe(false);
    expect(windows.isOpen("settings")).toBe(true);
  });

  it("une garde qui lève ne bloque pas la fermeture", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    windows.open({ id: "settings" });
    windows.registerGuard("settings", async () => { throw new Error("dialogue indisponible"); });
    expect(await windows.requestClose("settings")).toBe(true);
    expect(windows.anyOpen).toBe(false);
    err.mockRestore();
  });

  it("requestClose pour une autre fenêtre que la courante : rien à fermer, aucune garde consultée", async () => {
    windows.open({ id: "encoding" });
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings", guard);
    expect(await windows.requestClose("settings")).toBe(true);
    expect(guard).not.toHaveBeenCalled();
    expect(windows.isOpen("encoding")).toBe(true);
  });

  it("pas de double invite : une demande pendant la confirmation est refusée", async () => {
    windows.open({ id: "settings" });
    const d = deferred();
    const guard = vi.fn(() => d.promise);
    windows.registerGuard("settings", guard);
    const first = windows.requestClose("settings");
    expect(await windows.requestClose("settings")).toBe(false); // ex. Échap pendant la boîte de dialogue
    expect(guard).toHaveBeenCalledOnce();
    d.resolve(true);
    expect(await first).toBe(true);
    expect(windows.anyOpen).toBe(false);
  });
});

describe("remplacement par une autre fenêtre (open) + garde", () => {
  it("garde qui refuse : Paramètres reste, l'autre fenêtre n'est pas ouverte, la section mémorisée n'est pas touchée", async () => {
    windows.open({ id: "settings", section: "discord" });
    windows.registerGuard("settings", async () => false);
    await expect(windows.open({ id: "encoding", section: "audio" })).resolves.toBe(false);
    expect(windows.current?.id).toBe("settings");
    expect(navMemory.encoding).not.toBe("audio");
  });

  it("garde qui accepte : la fenêtre est remplacée", async () => {
    windows.open({ id: "settings", section: "discord" });
    windows.registerGuard("settings", async () => true);
    await expect(windows.open({ id: "logs" })).resolves.toBe(true);
    expect(windows.current?.id).toBe("logs");
  });

  it("remontage de la même fenêtre (autre section) : garde consultée ; refus = section inchangée", async () => {
    windows.open({ id: "settings", section: "discord", sub: "bot" });
    windows.registerGuard("settings", async () => false);
    const seq = windows.seq;
    await windows.open({ id: "settings", section: "ffmpeg" });
    expect(windows.seq).toBe(seq);
    expect(navMemory.settings).toBe("discord");
  });

  it("même page, simple ancre (aucun remontage) : garde NON consultée", async () => {
    windows.open({ id: "settings", section: "discord", sub: "bot" });
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings", guard);
    await expect(windows.open({ id: "settings", section: "discord", sub: "bot", anchor: "Token du bot" })).resolves.toBe(true);
    expect(guard).not.toHaveBeenCalled();
  });

  it("Ctrl+, depuis Paramètres : ne remonte rien, garde non consultée", async () => {
    windows.open({ id: "settings", section: "discord" });
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings", guard);
    await windows.open({ id: "settings" });
    expect(guard).not.toHaveBeenCalled();
    expect(windows.isOpen("settings")).toBe(true);
  });

  it("sans garde : ouverture synchrone (état à jour dès le retour)", () => {
    void windows.open({ id: "encoding" });
    expect(windows.current?.id).toBe("encoding");
  });
});

describe("registerGuard / unregisterGuard — pas de fuite entre fenêtres", () => {
  it("la garde de Paramètres ne touche ni Encodage ni Logs", async () => {
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings", guard);
    windows.open({ id: "encoding" });
    expect(await windows.requestClose("encoding")).toBe(true);
    windows.open({ id: "logs" });
    expect(await windows.requestClose("logs")).toBe(true);
    expect(guard).not.toHaveBeenCalled();
  });

  it("une fois désinscrite, la fenêtre se ferme librement", async () => {
    windows.open({ id: "settings" });
    windows.registerGuard("settings", async () => false);
    windows.unregisterGuard("settings");
    expect(await windows.requestClose("settings")).toBe(true);
  });

  it("unregister(id, fn) ne retire que sa propre garde (remontage de la page)", async () => {
    const old = async () => false;
    const fresh = async () => false;
    windows.open({ id: "settings" });
    windows.registerGuard("settings", old);
    windows.registerGuard("settings", fresh); // la nouvelle instance s'est enregistrée avant le démontage de l'ancienne
    windows.unregisterGuard("settings", old);
    expect(await windows.requestClose("settings")).toBe(false); // `fresh` protège toujours
  });
});

describe("windowsModel — registre et prédicat purs", () => {
  it("createGuardRegistry : has / check / unregister", async () => {
    const r = createGuardRegistry();
    expect(r.has("settings")).toBe(false);
    expect(await r.check("settings")).toBe(true);
    const fn = async () => false;
    r.register("settings", fn);
    expect(r.has("settings")).toBe(true);
    expect(await r.check("settings")).toBe(false);
    expect(await r.check("encoding")).toBe(true);
    r.unregister("settings", async () => false); // autre fonction : ignoré
    expect(r.has("settings")).toBe(true);
    r.unregister("settings");
    expect(r.has("settings")).toBe(false);
  });

  it("discardsCurrent : remplacement et remontage oui ; rien, ancre seule, première ouverture non", () => {
    const S = openWindow(INITIAL_WINDOWS_STATE, { id: "settings", section: "discord" });
    expect(discardsCurrent(INITIAL_WINDOWS_STATE, S)).toBe(false);
    expect(discardsCurrent(S, openWindow(S, { id: "encoding" }))).toBe(true);
    expect(discardsCurrent(S, openWindow(S, { id: "settings", section: "ffmpeg" }, "discord"))).toBe(true);
    expect(discardsCurrent(S, openWindow(S, { id: "settings", section: "discord" }, "discord"))).toBe(false);
    expect(discardsCurrent(S, openWindow(S, { id: "settings", anchor: "x" }, "discord"))).toBe(false);
  });
});

describe("botGuard — Discord › Connexion", () => {
  const st = (o: Partial<{ dirty: boolean; tab: string; sub: string }> = {}) => ({ dirty: false, tab: "discord", sub: "bot", ...o });

  it("needsBotConfirm : seulement dirty + Discord + Connexion", () => {
    expect(needsBotConfirm(st({ dirty: true }))).toBe(true);
    expect(needsBotConfirm(st())).toBe(false);
    expect(needsBotConfirm(st({ dirty: true, sub: "notifs" }))).toBe(false);
    expect(needsBotConfirm(st({ dirty: true, tab: "ffmpeg" }))).toBe(false);
  });

  it("botDirty = false : sortie directe, aucune confirmation", async () => {
    const confirm = vi.fn(async () => false);
    expect(await canLeaveBot(st(), confirm)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("botDirty = true : la confirmation décide", async () => {
    expect(await canLeaveBot(st({ dirty: true }), async () => true)).toBe(true);
    expect(await canLeaveBot(st({ dirty: true }), async () => false)).toBe(false);
  });

  it("botDirty = true + annulation : le sous-onglet est inchangé", async () => {
    const confirm = vi.fn(async () => false);
    const kept = await switchGuarded("bot", "notifs", () => canLeaveBot(st({ dirty: true }), confirm));
    expect(kept).toBe("bot");
    expect(confirm).toHaveBeenCalledOnce();
    expect(await switchGuarded("bot", "notifs", () => canLeaveBot(st({ dirty: true }), async () => true))).toBe("notifs");
    expect(await switchGuarded("bot", "bot", async () => false)).toBe("bot");
  });

  it("de bout en bout : botDirty + annulation → ×, remplacement et remontage laissent Paramètres ouverte", async () => {
    windows.open({ id: "settings", section: "discord", sub: "bot" });
    let dirty = true;
    const confirm = vi.fn(async () => false);
    windows.registerGuard("settings", () => canLeaveBot(st({ dirty }), confirm));

    expect(await windows.requestClose("settings")).toBe(false);
    expect(await windows.open({ id: "encoding" })).toBe(false);
    expect(await windows.open({ id: "settings", section: "ffmpeg" })).toBe(false);
    expect(await windows.open({ id: "settings", section: "discord", sub: "notifs" })).toBe(false);
    expect(windows.current?.id).toBe("settings");
    expect(navMemory.settings).toBe("discord");
    expect(navMemory.settingsDiscord).toBe("bot");
    expect(confirm).toHaveBeenCalledTimes(4);

    dirty = false; // enregistré : plus rien à perdre → fermeture directe
    confirm.mockClear();
    expect(await windows.requestClose("settings")).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(windows.anyOpen).toBe(false);
  });
});
