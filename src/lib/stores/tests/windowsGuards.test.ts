import { beforeEach, describe, expect, it, vi } from "vitest";
import { windows } from "../app/windows.svelte";
import { INITIAL_WINDOWS_STATE, SETTINGS_WINDOW_IDS, createGuardRegistry, discardsCurrent, openWindow } from "../app/windowsModel";
import { canLeaveBot, needsBotConfirm, switchGuarded } from "../app/botGuard";

const deferred = () => {
  let resolve!: (v: boolean) => void;
  const promise = new Promise<boolean>((r) => (resolve = r));
  return { promise, resolve };
};

beforeEach(() => {
  windows.unregisterGuard("settings-discord");
  windows.unregisterGuard("settings-appearance");
  windows.unregisterGuard("encoding-presets");
  windows.close();
});

describe("requestClose + garde", () => {
  it("garde qui refuse : la fenêtre reste ouverte, requestClose retourne false, sans exception", async () => {
    windows.open({ id: "settings-discord" });
    windows.registerGuard("settings-discord", async () => false);
    await expect(windows.requestClose("settings-discord")).resolves.toBe(false);
    expect(windows.isOpen("settings-discord")).toBe(true);
  });

  it("garde qui accepte : la fenêtre est fermée", async () => {
    windows.open({ id: "settings-discord" });
    const guard = vi.fn(async () => true);
    windows.registerGuard("settings-discord", guard);
    await expect(windows.requestClose("settings-discord")).resolves.toBe(true);
    expect(guard).toHaveBeenCalledOnce();
    expect(windows.anyOpen).toBe(false);
  });

  it("sans garde : fermeture directe et synchrone", () => {
    windows.open({ id: "encoding-presets" });
    void windows.requestClose();
    expect(windows.anyOpen).toBe(false); // aucun await avant la fermeture
  });

  it("requestClose sans id consulte la garde de la fenêtre courante", async () => {
    windows.open({ id: "settings-discord" });
    windows.registerGuard("settings-discord", async () => false);
    expect(await windows.requestClose()).toBe(false);
    expect(windows.isOpen("settings-discord")).toBe(true);
  });

  it("une garde qui lève ne bloque pas la fermeture", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    windows.open({ id: "settings-discord" });
    windows.registerGuard("settings-discord", async () => { throw new Error("dialogue indisponible"); });
    expect(await windows.requestClose("settings-discord")).toBe(true);
    expect(windows.anyOpen).toBe(false);
    err.mockRestore();
  });

  it("requestClose pour une autre fenêtre que la courante : rien à fermer, aucune garde consultée", async () => {
    windows.open({ id: "encoding-presets" });
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings-discord", guard);
    expect(await windows.requestClose("settings-discord")).toBe(true);
    expect(guard).not.toHaveBeenCalled();
    expect(windows.isOpen("encoding-presets")).toBe(true);
  });

  it("pas de double invite : une demande pendant la confirmation est refusée", async () => {
    windows.open({ id: "settings-discord" });
    const d = deferred();
    const guard = vi.fn(() => d.promise);
    windows.registerGuard("settings-discord", guard);
    const first = windows.requestClose("settings-discord");
    expect(await windows.requestClose("settings-discord")).toBe(false); // ex. Échap pendant la boîte de dialogue
    expect(guard).toHaveBeenCalledOnce();
    d.resolve(true);
    expect(await first).toBe(true);
    expect(windows.anyOpen).toBe(false);
  });
});

describe("seconde fenêtre (open) + garde", () => {
  it("un second id est refusé AVANT toute garde : Paramètres reste, la garde n'est pas consultée", async () => {
    windows.open({ id: "settings-discord" });
    const guard = vi.fn(async () => true);
    windows.registerGuard("settings-discord", guard);
    await expect(windows.open({ id: "encoding-audio" })).resolves.toBe(false);
    await expect(windows.open({ id: "logs" })).resolves.toBe(false);
    expect(windows.current?.id).toBe("settings-discord");
    expect(guard).not.toHaveBeenCalled();
  });

  it("remontage de la même fenêtre (autre sous-onglet Discord) : garde consultée ; refus = rien ne bouge", async () => {
    windows.open({ id: "settings-discord", sub: "bot" });
    windows.registerGuard("settings-discord", async () => false);
    const seq = windows.seq;
    await expect(windows.open({ id: "settings-discord", sub: "notifs" })).resolves.toBe(false);
    expect(windows.seq).toBe(seq);
    expect(windows.current?.sub).toBe("bot");
  });

  it("remontage accepté par la garde : sous-onglet changé", async () => {
    windows.open({ id: "settings-discord", sub: "bot" });
    windows.registerGuard("settings-discord", async () => true);
    const seq = windows.seq;
    await expect(windows.open({ id: "settings-discord", sub: "notifs" })).resolves.toBe(true);
    expect(windows.seq).toBe(seq + 1);
    expect(windows.current?.sub).toBe("notifs");
  });

  it("même page, simple ancre (aucun remontage) : garde NON consultée", async () => {
    windows.open({ id: "settings-discord", sub: "bot" });
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings-discord", guard);
    await expect(windows.open({ id: "settings-discord", sub: "bot", anchor: "Token du bot" })).resolves.toBe(true);
    expect(guard).not.toHaveBeenCalled();
  });

  it("Ctrl+, / menu sur la fenêtre déjà ouverte : ne remonte rien, garde non consultée", async () => {
    windows.open({ id: "settings-discord" });
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings-discord", guard);
    await windows.open({ id: "settings-discord" });
    expect(guard).not.toHaveBeenCalled();
    expect(windows.isOpen("settings-discord")).toBe(true);
  });

  it("sans garde : ouverture synchrone (état à jour dès le retour)", () => {
    void windows.open({ id: "encoding-presets" });
    expect(windows.current?.id).toBe("encoding-presets");
  });
});

describe("registerGuard / unregisterGuard — pas de fuite entre fenêtres", () => {
  it("la garde de Discord ne touche ni Encodage ni Logs", async () => {
    const guard = vi.fn(async () => false);
    windows.registerGuard("settings-discord", guard);
    windows.open({ id: "encoding-presets" });
    expect(await windows.requestClose("encoding-presets")).toBe(true);
    windows.open({ id: "logs" });
    expect(await windows.requestClose("logs")).toBe(true);
    expect(guard).not.toHaveBeenCalled();
  });

  it("une fois désinscrite, la fenêtre se ferme librement", async () => {
    windows.open({ id: "settings-discord" });
    windows.registerGuard("settings-discord", async () => false);
    windows.unregisterGuard("settings-discord");
    expect(await windows.requestClose("settings-discord")).toBe(true);
  });

  it("unregister(id, fn) ne retire que sa propre garde (remontage de la page)", async () => {
    const old = async () => false;
    const fresh = async () => false;
    windows.open({ id: "settings-discord" });
    windows.registerGuard("settings-discord", old);
    windows.registerGuard("settings-discord", fresh); // la nouvelle instance s'est enregistrée avant le démontage de l'ancienne
    windows.unregisterGuard("settings-discord", old);
    expect(await windows.requestClose("settings-discord")).toBe(false); // `fresh` protège toujours
  });

  it("la page Paramètres pose sa garde sur chaque fenêtre settings-* : la fermer de n'importe laquelle la consulte", async () => {
    const canLeave = vi.fn(async () => false);
    for (const id of SETTINGS_WINDOW_IDS) windows.registerGuard(id, canLeave);
    for (const id of SETTINGS_WINDOW_IDS) {
      windows.open({ id });
      expect(await windows.requestClose(id), id).toBe(false);
      expect(windows.isOpen(id), id).toBe(true);
      windows.close();
    }
    for (const id of SETTINGS_WINDOW_IDS) windows.unregisterGuard(id, canLeave);
    windows.open({ id: "settings-ffmpeg" });
    expect(await windows.requestClose()).toBe(true);
  });
});

describe("windowsModel — registre et prédicat purs", () => {
  it("createGuardRegistry : has / check / unregister", async () => {
    const r = createGuardRegistry();
    expect(r.has("settings-discord")).toBe(false);
    expect(await r.check("settings-discord")).toBe(true);
    const fn = async () => false;
    r.register("settings-discord", fn);
    expect(r.has("settings-discord")).toBe(true);
    expect(await r.check("settings-discord")).toBe(false);
    expect(await r.check("encoding-presets")).toBe(true);
    r.unregister("settings-discord", async () => false); // autre fonction : ignoré
    expect(r.has("settings-discord")).toBe(true);
    r.unregister("settings-discord");
    expect(r.has("settings-discord")).toBe(false);
  });

  it("discardsCurrent : remontage oui ; rien, ancre seule, première ouverture, refus non", () => {
    const S = openWindow(INITIAL_WINDOWS_STATE, { id: "settings-discord", sub: "bot" });
    expect(discardsCurrent(INITIAL_WINDOWS_STATE, S)).toBe(false);
    expect(discardsCurrent(S, openWindow(S, { id: "settings-discord", sub: "notifs" }))).toBe(true);
    expect(discardsCurrent(S, openWindow(S, { id: "settings-discord", sub: "bot" }))).toBe(false);
    expect(discardsCurrent(S, openWindow(S, { id: "settings-discord", anchor: "x" }))).toBe(false);
    expect(discardsCurrent(S, openWindow(S, { id: "encoding-presets" }))).toBe(false); // second id : refusé, rien n'est perdu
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

  it("de bout en bout : botDirty + annulation → ×, seconde fenêtre et remontage laissent Discord ouverte", async () => {
    windows.open({ id: "settings-discord", sub: "bot" });
    let dirty = true;
    const confirm = vi.fn(async () => false);
    windows.registerGuard("settings-discord", () => canLeaveBot(st({ dirty }), confirm));

    expect(await windows.requestClose("settings-discord")).toBe(false);
    expect(await windows.open({ id: "encoding-presets" })).toBe(false); // refusé d'emblée : pas d'invite
    expect(await windows.open({ id: "settings-ffmpeg" })).toBe(false);  // idem
    expect(await windows.open({ id: "settings-discord", sub: "notifs" })).toBe(false); // remontage : invite, annulée
    expect(windows.current?.id).toBe("settings-discord");
    expect(windows.current?.sub).toBe("bot");
    expect(confirm).toHaveBeenCalledTimes(2);

    dirty = false; // enregistré : plus rien à perdre → fermeture directe
    confirm.mockClear();
    expect(await windows.requestClose("settings-discord")).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(windows.anyOpen).toBe(false);
  });
});
