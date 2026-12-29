// Aperçu du calendrier dans le terminal, avec les vraies données. Ne publie rien sur Discord.
// Clé TMDB lue dans .dev.vars (facultative : sans elle, seuls les animes sont lus).
//   npm run apercu               → message du jour
//   npm run apercu 2027-01-05    → page de ce jour

import { existsSync } from "node:fs";
import { calendarDays, dayKey, renderDaily, renderPage } from "./calendar.js";
import { readAnime, readMovies, readSeasons, readShows, seriesEntries } from "./sources.js";

const vars = new URL(".dev.vars", import.meta.url);
if (existsSync(vars)) process.loadEnvFile(vars);
const key = process.env.TMDB_API_KEY?.trim();
const today = dayKey(Date.now());
const days = calendarDays(today);
const entries = [];

async function read(name, reader) {
  try {
    const found = await reader();
    console.log(`${name} : ${found.length} sorties sur 5 semaines`);
    entries.push(...found);
  } catch (e) {
    console.error(`${name} : ${e.message}`);
    process.exitCode = 1;
  }
}

await read("animes", () => readAnime(days));
if (key) {
  await read("films", () => readMovies(days, key));
  await read("séries", async () => {
    const shows = await readShows(days, key, await readShows(days, key, [], 0), 1);
    // Le Worker lit quelques saisons par passage ; ici, on les lit toutes à la suite.
    let seasons = {};
    for (let turn = 1; Object.keys(seasons).length < shows.length; turn++) seasons = await readSeasons(shows, seasons, key, turn);
    return seriesEntries(shows, seasons, days);
  });
} else console.warn("séries et films : ignorés (TMDB_API_KEY absent de .dev.vars)");

const day = process.argv[2];
const { embeds: [embed] } = day ? renderPage(entries, today, day, "all", {}) : renderDaily(entries, today, {});
console.log(`\n${embed.description}\n\n(${embed.footer.text})\n\n${embed.description.length} caractères sur 4096`);
console.log(`\nPar jour : ${days.map((d) => `${d.slice(5)}=${entries.filter((e) => e.day === d).length}`).join(" ")}`);
