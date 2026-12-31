import { describe, expect, it } from "vitest";
import { CalendarControl, calendarSummary, type CalendarState } from "../../../ui/setting/bot/calendarControl.svelte";

const STATE: CalendarState = { paused: false, passAt: 1, error: null, publishedAt: 1, updatedAt: 1, relay: true, sameBot: true };

function fake(linked = true, answer: (request: any) => unknown = (r) => ({ ...STATE, paused: r?.action === "pause" })) {
  const requests: unknown[] = [];
  const control = new CalendarControl(async (command, args) => {
    if (command === "calendar_sync_enabled") return linked;
    requests.push(args?.request);
    return answer(args?.request);
  });
  return { control, requests };
}

describe("contrôle du calendrier Discord", () => {
  it("ne demande rien sur un PC non relié", async () => {
    const { control, requests } = fake(false);
    await control.init();
    expect([control.linked, requests]).toEqual([false, []]);
  });

  it("lit l'état, met en pause puis reprend", async () => {
    const { control, requests } = fake();
    await control.init();
    await control.togglePause();
    expect(calendarSummary(control)).toEqual({ text: "En pause", tone: "warn" });
    await control.togglePause();
    expect(requests).toEqual([undefined, { action: "pause" }, { action: "resume" }]);
    expect(calendarSummary(control).tone).toBeUndefined();
  });

  it("actualise une source à la fois et s'arrête à la première erreur, sans perdre l'état", async () => {
    const { control, requests } = fake(true, (r) => { if (r?.step === 2) throw new Error("TMDB"); return STATE; });
    await control.init();
    await control.refresh();
    expect(requests).toEqual([undefined, { action: "refresh", step: 1 }, { action: "refresh", step: 2 }, undefined]);
    expect(control.failure).toContain("TMDB");
    expect([control.state, control.busy]).toEqual([STATE, null]);
    expect(calendarSummary(control).tone).toBe("error");
  });

  it("montre l'état réel quand une action échoue à moitié", async () => {
    let paused = true;
    const { control } = fake(true, (r) => { if (r) { paused = false; throw new Error("Discord"); } return { ...STATE, paused }; });
    await control.init();
    await control.togglePause();
    expect([control.state?.paused, control.failure]).toEqual([false, "Error: Discord"]);
  });

  it("ignore un second clic pendant une demande", async () => {
    const { control, requests } = fake();
    await Promise.all([control.republish(), control.republish()]);
    expect(requests).toHaveLength(1);
  });
});
