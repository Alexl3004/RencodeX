// « Ma liste » sur Discord : prévenir des sorties, des reports et de la semaine des titres suivis dans l'application.
// Fonctions PURES, sans réseau. Les dates et les heures viennent du calendrier : ce sont celles qu'il affiche.
//
// Suivi (`state`), écrit par les passages planifiés seulement :
//   notified : sorties déjà annoncées ou volontairement passées [{ id, day, key }]
//   known    : dernière date connue de chaque sortie à venir { key: { day, ts? } }
//   weekly   : lundi du dernier récap

import { addDays, dayKey, parisHour } from "./calendar.js";

export const LIST_DEFAULTS = { release: true, postpone: true, weekly: false, mention: false, userId: "" };
const MAX_FOLLOWED = 1000;
/** Au-delà, une sortie ou un report n'intéresse plus : le suivi reste petit. */
const KEEP_DAYS = 60;
/** AniList ajuste parfois l'heure de quelques instants : ce n'est pas un report. */
const SAME_TIME = 5 * 60;

/** Titres suivis reçus de l'application. `at` : début du suivi, gardé pour un titre déjà connu. `null` si illisible. */
export function parseFollowed(raw, current, now) {
  if (!Array.isArray(raw) || raw.length > MAX_FOLLOWED) return null;
  if (!raw.every((id) => typeof id === "string" && /^(?:anime|series|movies):\d{1,10}$/.test(id))) return null;
  const since = new Map(current.map((t) => [t.id, t.at]));
  return [...new Set(raw)].map((id) => ({ id, at: since.get(id) ?? now }));
}

/** Un film ne sort qu'une fois, même si son libellé change (VOD puis plateforme). */
const keyOf = (e) => (e.source === "movies" ? e.id : `${e.id}|${e.detail}`);

/** Déjà sorti à cet instant ? Sans heure connue (séries, films), la sortie compte à partir de l'heure d'envoi. */
function isOut(e, instant, hour) {
  if (e.ts) return e.ts * 1000 <= instant;
  const today = dayKey(instant);
  return e.day < today || (e.day === today && parisHour(instant) >= hour);
}

const moved = (e, was) => e.day !== was.day || (!!e.ts && !!was.ts && Math.abs(e.ts - was.ts) >= SAME_TIME);

/**
 * Ce qu'il y a à annoncer maintenant. `state` n'est pas modifié : chaque annonce porte la fonction `done(state)`, à
 * appeler une fois le message envoyé, pour qu'un envoi raté soit retenté. Une option éteinte est notée sans message :
 * la rallumer n'annonce pas le passé.
 */
export function listNews(entries, followed, options, hour, state, now, silent = false) {
  const today = dayKey(now);
  const since = new Map(followed.map((t) => [t.id, t.at]));
  const mine = entries.filter((e) => since.has(e.id));
  const oldest = addDays(today, -KEEP_DAYS);
  const next = {
    notified: (state.notified ?? []).filter((n) => n.day >= oldest),
    known: Object.fromEntries(Object.entries(state.known ?? {}).filter(([key, k]) => since.has(key.split("|")[0]) && k.day >= oldest)),
    weekly: state.weekly ?? null,
  };
  const messages = [];
  const announce = (kind, list, on, done) => {
    if (list.length && on && !silent) messages.push({ kind, list, done });
    else done(next);
  };

  // Même épisode, ou même série le même jour quand un épisode s'ajoute au groupe : déjà annoncé.
  const told = (e) => next.notified.some((n) => n.key === keyOf(e) || (e.source === "series" && n.id === e.id && n.day === e.day));
  const mark = (list) => (s) => { s.notified.push(...list.map((e) => ({ id: e.id, day: e.day, key: keyOf(e) }))); };

  const out = mine.filter((e) => e.day >= addDays(today, -1) && isOut(e, now, hour) && !told(e));
  // Sorti avant d'être suivi : la personne le sait déjà.
  mark(out.filter((e) => isOut(e, since.get(e.id), hour)))(next);
  const fresh = out.filter((e) => !isOut(e, since.get(e.id), hour));
  announce("release", fresh, options.release, mark(fresh));

  // Une même clé à plusieurs dates n'a pas une date unique à comparer.
  const count = new Map();
  for (const e of mine) count.set(keyOf(e), (count.get(keyOf(e)) ?? 0) + 1);
  const coming = mine.filter((e) => !isOut(e, now, hour) && count.get(keyOf(e)) === 1 && !told(e));
  const late = [];
  for (const e of coming) {
    const was = next.known[keyOf(e)];
    if (was && moved(e, was)) late.push({ ...e, was });
    else if (!was || (e.ts && !was.ts)) next.known[keyOf(e)] = dateOf(e);
  }
  announce("postpone", late, options.postpone, (s) => { for (const e of late) s.known[keyOf(e)] = dateOf(e); });

  const monday = new Date(today).getUTCDay() === 1;
  if (monday && next.weekly !== today && parisHour(now) >= hour) {
    const week = mine.filter((e) => e.day >= today && e.day <= addDays(today, 6));
    announce("weekly", week, options.weekly, (s) => { s.weekly = today; });
  }
  return { next, messages };
}

const dateOf = (e) => ({ day: e.day, ...(e.ts && { ts: e.ts }) });
