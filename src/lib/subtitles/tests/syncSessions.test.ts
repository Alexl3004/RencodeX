import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(undefined)) }));

import { clearSyncSessions, dropSession, getSession, hasSession, MAX_SESSIONS, sessionKey, type SyncForm } from "../syncSessions.svelte";

const form = (): SyncForm => ({ lang: "fre", forced: false, sdh: false, title: "Français", outputPath: "next-to-video", customDir: "" });

beforeEach(() => clearSyncSessions());

describe("syncSessions", () => {
  it("la même clé renvoie la même session : le calage survit à la fermeture", () => {
    const k = sessionKey("C:\\v\\a.mkv", 42);
    const a = getSession(k, form);
    a.sync.setOffset(1500);
    a.form.title = "Français (calé)";
    a.resumeMs = 61_000;
    const b = getSession(k, () => ({ ...form(), title: "ignoré" }));
    expect(b).toBe(a);
    expect(b.sync.offsetMs).toBe(1500);
    expect(b.form.title).toBe("Français (calé)");
    expect(b.resumeMs).toBe(61_000);
  });

  it("des couples (vidéo, résultat) différents ont des sessions distinctes", () => {
    const a = getSession(sessionKey("C:\\v\\a.mkv", 1), form);
    const b = getSession(sessionKey("C:\\v\\a.mkv", 2), form);
    const c = getSession(sessionKey("C:\\v\\b.mkv", 1), form);
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it("première ouverture : resumeMs nul, formulaire issu de initForm", () => {
    const s = getSession(sessionKey("C:\\v\\a.mkv", 7), () => ({ ...form(), lang: "eng", forced: true }));
    expect(s.resumeMs).toBeNull();
    expect(s.form.lang).toBe("eng");
    expect(s.form.forced).toBe(true);
  });

  it("hasSession / dropSession : abandon explicite → la prochaine ouverture repart de zéro", () => {
    const k = sessionKey("C:\\v\\a.mkv", 3);
    expect(hasSession(k)).toBe(false);
    const a = getSession(k, form);
    a.sync.setOffset(500);
    expect(hasSession(k)).toBe(true);
    dropSession(k);
    expect(hasSession(k)).toBe(false);
    const b = getSession(k, form);
    expect(b).not.toBe(a);
    expect(b.sync.offsetMs).toBe(0);
  });

  it("plafond : les sessions les plus anciennes sont supprimées", () => {
    const keys = Array.from({ length: MAX_SESSIONS + 2 }, (_, i) => sessionKey("C:\\v\\a.mkv", i));
    for (const k of keys) getSession(k, form);
    expect(hasSession(keys[0])).toBe(false);
    expect(hasSession(keys[1])).toBe(false);
    expect(hasSession(keys[keys.length - 1])).toBe(true);
  });

  it("une session consultée récemment n'est pas évincée en premier", () => {
    const keys = Array.from({ length: MAX_SESSIONS }, (_, i) => sessionKey("C:\\v\\a.mkv", i));
    for (const k of keys) getSession(k, form);
    getSession(keys[0], form); // la plus ancienne redevient la plus récente
    getSession(sessionKey("C:\\v\\a.mkv", 999), form);
    expect(hasSession(keys[0])).toBe(true);
    expect(hasSession(keys[1])).toBe(false);
  });
});
