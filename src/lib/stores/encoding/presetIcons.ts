// presetIcons.ts — icônes que l'on peut attribuer à un préréglage d'encodage
// (affichées dans la colonne « Préréglage » du tableau, et dans l'éditeur).
// Une icône est mémorisée par sa clé (string) dans `EncodePreset.icon` ; une clé
// inconnue (import d'une version plus récente…) est simplement ignorée.

import {
  Zap, Rocket, Gauge, Scale, Archive, Gem, Film, Clapperboard, Tv,
  Smartphone, Feather, Leaf, Flame, Star, Heart, Shield, Sparkles,
  Cloud, HardDrive, Copy,
} from "@lucide/svelte";

export interface PresetIconDef {
  key: string;
  label: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: any;
}

export const PRESET_ICONS: readonly PresetIconDef[] = [
  { key: "zap",          label: "Rapide",       component: Zap },
  { key: "rocket",       label: "Turbo",        component: Rocket },
  { key: "gauge",        label: "Performance",  component: Gauge },
  { key: "scale",        label: "Équilibré",    component: Scale },
  { key: "archive",      label: "Archivage",    component: Archive },
  { key: "gem",          label: "Qualité max",  component: Gem },
  { key: "film",         label: "Film",         component: Film },
  { key: "clapperboard", label: "Cinéma",       component: Clapperboard },
  { key: "tv",           label: "Série / TV",   component: Tv },
  { key: "smartphone",   label: "Mobile",       component: Smartphone },
  { key: "feather",      label: "Léger",        component: Feather },
  { key: "leaf",         label: "Économe",      component: Leaf },
  { key: "flame",        label: "Intense",      component: Flame },
  { key: "star",         label: "Favori",       component: Star },
  { key: "heart",        label: "Coup de cœur", component: Heart },
  { key: "shield",       label: "Sûr",          component: Shield },
  { key: "sparkles",     label: "Anime",        component: Sparkles },
  { key: "cloud",        label: "Web",          component: Cloud },
  { key: "hard-drive",   label: "Stockage",     component: HardDrive },
  { key: "copy",         label: "Copie",        component: Copy },
];

export function presetIconByKey(key: string | null | undefined): PresetIconDef | null {
  if (!key) return null;
  return PRESET_ICONS.find((i) => i.key === key) ?? null;
}

/** Icône d'une tuile de préréglage : la sienne, sinon une icône neutre selon le mode (pas de pastille vide). */
export function presetTileIcon(key: string | null | undefined, videoMode?: string): PresetIconDef {
  return presetIconByKey(key) ?? presetIconByKey(videoMode === "copy" ? "copy" : "film")!;
}
