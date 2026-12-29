import { describe, expect, it } from "vitest";
import { deletedLine, filterKept, foundDetail, keptStatus, keyRange, namesLine, queryLabel, searchedDay, shortDay, tmdbPage, type KeptSearch } from "../keptSearches";

const row = (key: string, p: Partial<KeptSearch> = {}): KeptSearch => ({
  key, query_title: key, query_year: null, kind: "movie", found: true, title: key, work_id: 7, year: 2020, others: 0, fetched_at: 0, expires_at: 0, ...p,
});
const rows = [
  row("Monster", { others: 7, year: 2004, query_year: 2004 }),
  row("Spirited Away", { title: "Le Voyage de Chihiro" }),
  row("Vacances ete", { found: false, title: null, year: null }),
  row("Pokemon", { title: "Pokémon" }),
];
const keys = (r: readonly KeptSearch[]) => r.map((x) => x.key);
const ttl = { ttl_found_days: 90, ttl_miss_days: 7 };

describe("recherches gardées", () => {
  it("filtre par résultat et par texte, titre envoyé ou œuvre trouvée", () => {
    expect(filterKept(rows, "all", " ")).toBe(rows);
    expect(keys(filterKept(rows, "none", ""))).toEqual(["Vacances ete"]);
    expect(keys(filterKept(rows, "found", "mon"))).toEqual(["Monster", "Pokemon"]);
    expect(keys(filterKept(rows, "all", "chihiro"))).toEqual(["Spirited Away"]);
    expect(keys(filterKept(rows, "all", "POKÉMON"))).toEqual(["Pokemon"]);
    expect(keys(filterKept(rows, "all", "été"))).toEqual(["Vacances ete"]);
  });

  it("Maj+clic prend la plage dans les deux sens, ou la ligne seule sans ancre visible", () => {
    expect(keyRange(rows, "Monster", "Vacances ete")).toEqual(["Monster", "Spirited Away", "Vacances ete"]);
    expect(keyRange(rows, "Pokemon", "Vacances ete")).toEqual(["Vacances ete", "Pokemon"]);
    expect(keyRange(rows, null, "Pokemon")).toEqual(["Pokemon"]);
    expect(keyRange(rows, "masquée", "Pokemon")).toEqual(["Pokemon"]);
  });

  it("décrit la recherche et ce qui a été trouvé", () => {
    expect(queryLabel(rows[0])).toBe("Monster (2004)");
    expect(queryLabel(rows[1])).toBe("Spirited Away");
    expect(foundDetail(rows[0])).toBe("(2004), et 7 autres");
    expect(foundDetail(row("a", { others: 1, year: null }))).toBe("et 1 autre");
    expect(foundDetail(row("a"))).toBe("(2020)");
  });

  it("ouvre la page de l'œuvre, ou la recherche quand rien n'a été trouvé", () => {
    expect(tmdbPage(row("Soul"))).toEqual({ url: "https://www.themoviedb.org/movie/7", label: "Ouvrir sur TMDB" });
    expect(tmdbPage(row("Monster", { kind: "anime" })).url).toBe("https://www.themoviedb.org/tv/7");
    expect(tmdbPage(row("Été & co", { kind: "any", found: false, title: null, work_id: null }))).toEqual({
      url: "https://www.themoviedb.org/search?query=%C3%89t%C3%A9%20%26%20co", label: "Chercher sur TMDB",
    });
  });

  it("écrit les dates en clair", () => {
    const now = new Date(2026, 11, 29, 0, 30);
    const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime() / 1000;
    expect(searchedDay(at(2026, 11, 29, 0), now)).toBe("aujourd'hui");
    expect(searchedDay(at(2026, 11, 28, 23), now)).toBe("hier");
    expect(searchedDay(at(2026, 11, 27), now)).toBe("27 déc.");
    expect(shortDay(at(2027, 2, 29), now)).toBe("29 mars");
    expect(shortDay(at(2027, 11, 29), now)).toBe("29 déc. 2027");
  });

  it("résume la sélection, le filtre, puis les durées", () => {
    const s = { total: 40, shown: 40, selected: 0, hidden: 0 };
    expect(keptStatus(s, ttl)).toBe("Trouvées : 90 jours. Rien trouvé : 7 jours. Les fichiers déjà reconnus gardent leur type.");
    expect(keptStatus({ ...s, shown: 1 }, ttl)).toBe("1 recherche sur 40");
    expect(keptStatus({ ...s, selected: 1, shown: 2 }, ttl)).toBe("1 recherche sélectionnée");
    expect(keptStatus({ ...s, selected: 3, hidden: 2 }, ttl)).toBe("3 recherches sélectionnées, dont 2 masquées par le filtre");
    expect(namesLine(rows.slice(0, 1))).toBe("« Monster (2004) »");
    expect(namesLine(rows)).toBe("« Monster (2004) », « Spirited Away », « Vacances ete » et 1 autre");
    expect(deletedLine(1)).toBe("1 recherche supprimée. TMDB sera interrogé de nouveau pour ce titre.");
    expect(deletedLine(3)).toBe("3 recherches supprimées. TMDB sera interrogé de nouveau pour ces titres.");
  });
});
