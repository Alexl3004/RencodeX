// crfScale.ts
// Échelle de qualité (CQ / CQ NVENC) propre à chaque codec. Pur → testable seul.
//
// L'échelle de référence est calibrée pour le HEVC. À qualité visuelle égale, le H.264 demande
// un CQ plus bas (de l'ordre de 3 points) : on décale donc les tranches et la borne basse du
// curseur, sans toucher à la valeur enregistrée dans les préréglages.
//
// Libellés alignés sur les préréglages intégrés (Archive 20, Haute qualité 24, Équilibré 28, Rapide 30 → Fichiers légers) :
// le curseur ne dit plus « Web / Mobile » pour la valeur du préréglage « Équilibré ».

import type { VideoCodec } from "../types";

/** Décalage approximatif du CQ H.264 par rapport au HEVC, à qualité égale. */
export const H264_CRF_OFFSET = 3;

export interface CrfBandDef {
  /** Bornes incluses. */
  from: number;
  to: number;
  label: string;
  /** Ce que ça donne, en clair : placé avant les valeurs techniques sur les premiers écrans. */
  effect: string;
}

export interface CrfScale {
  min: number;
  max: number;
  bands: CrfBandDef[];
}

const HEVC_SCALE: CrfScale = {
  min: 18,
  max: 35,
  bands: [
    { from: 18, to: 20, label: "Archive", effect: "qualité maximale" },
    { from: 21, to: 23, label: "Très haute qualité", effect: "très haute qualité" },
    { from: 24, to: 26, label: "Haute qualité", effect: "haute qualité" },
    { from: 27, to: 29, label: "Équilibré", effect: "bonne qualité" },
    { from: 30, to: 35, label: "Fichiers légers", effect: "fichiers légers" },
  ],
};

const H264_SCALE: CrfScale = {
  min: HEVC_SCALE.min - H264_CRF_OFFSET,
  max: HEVC_SCALE.max,
  bands: [
    { from: 15, to: 17, label: "Archive", effect: "qualité maximale" },
    { from: 18, to: 20, label: "Très haute qualité", effect: "très haute qualité" },
    { from: 21, to: 23, label: "Haute qualité", effect: "haute qualité" },
    { from: 24, to: 26, label: "Équilibré", effect: "bonne qualité" },
    { from: 27, to: 35, label: "Fichiers légers", effect: "fichiers légers" },
  ],
};

export function crfScale(codec: VideoCodec | undefined): CrfScale {
  return codec === "h264" ? H264_SCALE : HEVC_SCALE;
}

/** Index de la tranche de `crf` ; hors échelle, on retombe sur la tranche la plus proche. */
export function crfBandIndex(crf: number, codec?: VideoCodec): number {
  const { bands } = crfScale(codec);
  if (crf <= bands[0].to) return 0;
  const i = bands.findIndex((b) => crf >= b.from && crf <= b.to);
  return i === -1 ? bands.length - 1 : i;
}

/** Libellé de qualité associé à `crf` pour ce codec (HEVC par défaut). */
export function crfBandLabel(crf: number, codec?: VideoCodec): string {
  return crfScale(codec).bands[crfBandIndex(crf, codec)].label;
}

/** « Bonne qualité » : l'effet de `crf`, à écrire avant « H.265, CQ 28 ». */
export function crfEffect(crf: number, codec?: VideoCodec): string {
  const e = crfScale(codec).bands[crfBandIndex(crf, codec)].effect;
  return e.charAt(0).toUpperCase() + e.slice(1);
}
