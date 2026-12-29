import { describe, expect, it } from "vitest";
import { FILTERS, PAGES, calendarDays, cleanTitle, dayKey, emojiName, entryBlock, mergeEntries, renderDaily, renderPage } from "./calendar.js";

const TODAY = "2026-12-29";
const DAYS = calendarDays(TODAY);
const entry = (over = {}) => ({
  id: "series:1", source: "series", day: TODAY, title: "Titre", detail: "Saison 1 · Épisode 2", platforms: ["Netflix"], pop: 10, ...over,
});
const crowd = (day) => ["anime", "series", "movies"].flatMap((source) =>
  Array.from({ length: 30 }, (_, i) => entry({ id: `${source}:${i}`, source, day, title: `${source} n${i} ${"x".repeat(70)}`, pop: 100 - i })));
const buttons = (msg) => msg.components.flatMap((row) => row.components);

describe("dates", () => {
  it("compte les jours à l'heure de Paris, été comme hiver", () => {
    expect(dayKey(Date.parse("2026-12-28T22:59:00Z"))).toBe("2026-12-28");
    expect(dayKey(Date.parse("2026-12-28T23:05:00Z"))).toBe("2026-12-29");
    expect(dayKey(Date.parse("2026-07-01T22:05:00Z"))).toBe("2026-07-02");
  });

  it("couvre 35 jours du lundi au dimanche, le dimanche comptant dans sa semaine", () => {
    expect(DAYS).toHaveLength(35);
    expect([DAYS[0], DAYS.at(-1)]).toEqual(["2026-12-14", "2027-01-17"]);
    expect(calendarDays("2027-01-03")).toEqual(DAYS);
    expect(calendarDays("2027-01-04")[0]).toBe("2026-12-21");
  });
});

describe("mergeEntries", () => {
  it("garde les jours passés, remplace la suite, ignore les autres sources et oublie l'ancien", () => {
    const past = entry({ day: "2026-12-28" });
    const old = entry({ day: "2026-12-01" });
    const cancelled = entry({ id: "series:2", day: "2026-12-31" });
    const anime = entry({ id: "anime:1", source: "anime", day: "2026-12-31" });
    const fresh = entry({ id: "series:3", day: "2027-01-01" });
    expect(mergeEntries([past, old, cancelled, anime], [fresh], "series", TODAY, DAYS)).toEqual([past, anime, fresh]);
    const again = entry({ day: "2026-12-28", title: "Nouveau" });
    expect(mergeEntries([past], [again], "series", TODAY, DAYS)).toEqual([again]);
  });
});

describe("fiches", () => {
  it("neutralise la mise en forme et tronque les titres longs", () => {
    expect(cleanTitle("*Re*:\n_Zero_ [x]")).toBe("\\*Re\\*: \\_Zero\\_ \\[x\\]");
    expect([...cleanTitle("é".repeat(120))]).toHaveLength(80);
  });

  it("donne à chaque plateforme un nom d'emoji accepté par Discord", () => {
    expect(["Disney+", "Prime Video", "ADN", "Canal+", "HBO Max"].map(emojiName)).toEqual(["disney_plus", "prime_video", "adn", "canal_plus", "hbo_max"]);
  });

  it("montre le logo, ou le nom de la plateforme sans logo", () => {
    const e = entry({ id: "anime:7", source: "anime", detail: "Épisode 12", ts: 1798552800, platforms: ["Crunchyroll", "ADN"] });
    expect(entryBlock(e, { crunchyroll: "55" })).toBe(
      "<:crunchyroll:55> **Titre**\nÉpisode 12 à <t:1798552800:t> · ADN\n📎 [En voir plus](https://www.themoviedb.org/tv/7?language=fr-FR)");
    expect(entryBlock(e)).toContain("🌸 **Titre**\nÉpisode 12 à <t:1798552800:t> · Crunchyroll, ADN");
  });
});

describe("message du jour", () => {
  it("annonce les sorties du jour, avec un bouton et sans mention", () => {
    const msg = renderDaily([entry(), entry({ id: "series:2", day: "2026-12-30", title: "Demain" })], TODAY, {});
    expect(msg.embeds[0].description).toMatch(/^> 🗓️ \*\*mardi 29 décembre 2026\*\*\n> .*\*\*1 sortie\*\*/);
    expect(msg.embeds[0].description).not.toContain("Demain");
    expect(msg.embeds[0].footer.text).toContain("JustWatch");
    expect(buttons(msg).map((b) => b.custom_id)).toEqual(["open"]);
    expect(msg.allowed_mentions).toEqual({ parse: [] });
  });

  it("cite TVmaze, avec un lien, quand une heure est affichée", () => {
    const text = (over) => renderDaily([entry({ id: "anime:7", source: "anime", ...over })], TODAY, {}).embeds[0].description;
    expect(text({ ts: 1798552800 })).toContain("(https://www.tvmaze.com)");
    expect(text({})).not.toContain("tvmaze");
  });

  it("reste affiché un jour sans sortie, et court un jour chargé", () => {
    expect(renderDaily([], "2027-01-01", {}).embeds[0].description).toMatch(/1er janvier 2027[\s\S]*Aucune sortie/);
    const text = renderDaily(crowd(TODAY), TODAY, {}).embeds[0].description;
    expect(text.match(/En voir plus/g)).toHaveLength(10);
    expect(text).toContain("-# + 80 autres");
    for (const source of ["anime", "series", "movies"]) expect(text).toContain(`${source} n0 `);
  });
});

describe("calendrier", () => {
  it("respecte les limites de Discord sur chaque page et chaque filtre", () => {
    for (const day of DAYS) for (const filter of FILTERS) {
      const msg = renderPage(crowd(day), TODAY, day, filter, {});
      expect(msg.embeds[0].description.length).toBeLessThanOrEqual(4096);
      const ids = buttons(msg).map((b) => b.custom_id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(Math.max(...ids.map((id) => id.length))).toBeLessThanOrEqual(100);
      expect(msg.components.every((row) => row.components.length <= 5)).toBe(true);
    }
  });

  it("navigue par jour et par semaine en gardant le filtre", () => {
    const msg = renderPage([entry()], TODAY, TODAY, "series", {});
    expect(msg.embeds[0].footer.text).toMatch(/Du 14 déc\. au 17 janv\. • Page 16\/35$/);
    expect(msg.components[0].components.map((b) => b.custom_id)).toEqual([
      "week-:2026-12-22:series", "day-:2026-12-28:series", "day+:2026-12-30:series", "week+:2027-01-05:series",
    ]);
    expect(renderPage([entry()], TODAY, TODAY, "movies", {}).embeds[0].description).toContain("Cette journée ne compte aucune sortie.");
  });

  it("s'arrête aux bords et ramène un jour périmé dans le calendrier", () => {
    const disabled = (day) => renderPage([], TODAY, day, "all", {}).components[0].components.map((b) => b.disabled);
    expect(disabled(DAYS[0])).toEqual([true, true, false, false]);
    expect(disabled(DAYS[PAGES - 1])).toEqual([false, false, true, true]);
    expect(renderPage([], TODAY, "2020-01-01", "all", {}).embeds[0].footer.text).toContain("Page 1/35");
    expect(renderPage([], TODAY, "2030-01-01", "all", {}).embeds[0].footer.text).toContain("Page 35/35");
  });
});
