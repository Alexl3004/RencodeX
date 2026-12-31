import { describe, expect, it } from "vitest";
import { CalendarControl, shownEntries, type CalendarEntry, type CalendarState } from "../../../ui/setting/bot/calendarControl.svelte";

const STATE: CalendarState = { paused: false, passAt: 1, error: null, publishedAt: 1, updatedAt: 1, relay: true, sameBot: true,
  settings: { channel: "222222222222222222", hour: 0, sources: { anime: true, series: true, movies: true }, list: { release: true, postpone: true, weekly: false, mention: false, userId: "" } },
};

function fake(linked = true, answer: (request: any) => unknown = (r) => ({ ...STATE, ...(r?.action === "settings" && { paused: r.paused, settings: r.settings }) })) {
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

  it("n'envoie les réglages et la pause qu'à l'enregistrement", async () => {
    const { control, requests } = fake();
    await control.init();
    expect(control.dirty).toBe(false);
    control.draft!.paused = true;
    control.draft!.hour = 18;
    expect([control.dirty, requests.length]).toEqual([true, 1]);
    expect(await control.save()).toBe(true);
    expect(requests[1]).toEqual({ action: "settings", paused: true, settings: { ...STATE.settings, hour: 18 } });
    expect([control.dirty, control.state?.paused]).toEqual([false, true]);
    control.draft!.sources.movies = false;
    control.discard();
    expect(control.draft!.sources.movies).toBe(true);
  });

  it("envoie la personne choisie dans Encodage, et la suit quand elle change", async () => {
    const { control, requests } = fake();
    await control.init();
    control.mentionUser = "555555555555555555";
    expect(control.dirty).toBe(false); // mention éteinte : rien à envoyer
    control.draft!.list.mention = true;
    await control.save();
    expect(requests[1]).toMatchObject({ settings: { list: { mention: true, userId: "555555555555555555" } } });
    expect(control.dirty).toBe(false);
    control.mentionUser = "666666666666666666";
    expect(control.dirty).toBe(true);
  });

  it("garde les modifications en cours pendant une actualisation ou un échec", async () => {
    const { control } = fake(true, (r) => { if (r?.action === "settings") throw new Error("droits"); return STATE; });
    await control.init();
    control.draft!.hour = 7;
    await control.refresh();
    expect(control.draft!.hour).toBe(7);
    expect(await control.save()).toBe(false);
    expect([control.draft!.hour, control.dirty, control.failure]).toEqual([7, true, "Error: droits"]);
  });

  it("teste le salon affiché, et reconnaît un Worker trop ancien", async () => {
    const { control, requests } = fake();
    await control.init();
    control.draft!.channel = "333333333333333333";
    await control.test();
    expect([requests[1], control.tested]).toEqual([{ action: "test", channel: "333333333333333333" }, true]);
    const old = fake(true, () => ({ ...STATE, settings: undefined })).control;
    await old.init();
    expect([old.outdated, old.draft, old.dirty]).toEqual([true, null, false]);
  });

  it("montre les sorties des sources choisies, dans l'ordre de Discord", () => {
    const e = (id: string, source: CalendarEntry["source"], pop: number, ts?: number): CalendarEntry => ({ id, source, title: id, detail: "", platforms: [], pop, ts });
    const state = { ...STATE, today: [e("f", "movies", 9), e("b", "anime", 9, 20), e("s", "series", 1), e("a", "anime", 1, 10)] };
    expect(shownEntries(state, { anime: true, series: false, movies: true }).map((x) => x.id)).toEqual(["a", "b", "f"]);
    expect(shownEntries(null, undefined)).toEqual([]);
  });

  it("actualise une source à la fois et s'arrête à la première erreur, sans perdre l'état", async () => {
    const { control, requests } = fake(true, (r) => { if (r?.step === 2) throw new Error("TMDB"); return STATE; });
    await control.init();
    await control.refresh();
    expect(requests).toEqual([undefined, { action: "refresh", step: 1 }, { action: "refresh", step: 2 }, undefined]);
    expect(control.failure).toContain("TMDB");
    expect([control.state, control.busy]).toEqual([STATE, null]);
  });

  it("montre l'état réel quand une action échoue à moitié", async () => {
    let publishedAt = 1;
    const { control } = fake(true, (r) => { if (r) { publishedAt = 2; throw new Error("Discord"); } return { ...STATE, publishedAt }; });
    await control.init();
    await control.republish();
    expect([control.state?.publishedAt, control.failure]).toEqual([2, "Error: Discord"]);
  });

  it("ignore un second clic pendant une demande", async () => {
    const { control, requests } = fake();
    await Promise.all([control.republish(), control.republish()]);
    expect(requests).toHaveLength(1);
  });
});
