// activeFilters.ts — human-readable list of the filters currently applied to the file table.
// Used by the "no results" empty state so it can say WHAT filters out every file.

import { FACET_ALL } from "./sortFilter";

export interface ActiveFilterInput {
  text: string;
  status: string;
  codec: string;
  resolution: string;
  preset: string;
}

export interface ActiveFilterLabelers {
  status: (s: string) => string;
  codec: (c: string) => string;
  resolution: (r: string) => string;
  preset: (p: string) => string;
}

/** Search text first (quoted), then status, codec, resolution, preset. Empty when nothing is active. */
export function describeActiveFilters(f: ActiveFilterInput, l: ActiveFilterLabelers): string[] {
  const out: string[] = [];
  const q = f.text.trim();
  if (q) out.push(`« ${q} »`);
  if (f.status !== "all") out.push(l.status(f.status));
  if (f.codec !== FACET_ALL) out.push(l.codec(f.codec));
  if (f.resolution !== FACET_ALL) out.push(l.resolution(f.resolution));
  if (f.preset !== FACET_ALL) out.push(l.preset(f.preset));
  return out;
}
