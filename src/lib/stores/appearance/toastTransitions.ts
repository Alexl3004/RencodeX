// toastTransitions.ts — transitions Svelte personnalisées des toasts.
// `css(t, u)` : t = progression eased (0→1 à l'entrée, 1→0 à la sortie), u = 1 − t.
// Seuls `opacity`, `transform` et `filter` sont animés (compositeur, pas de layout).

import type { TransitionConfig } from "svelte/transition";
import { cubicOut, cubicIn, backOut } from "svelte/easing";
import { positionInfo, type ToastEnterAnim, type ToastExitAnim, type ToastPosition } from "./toastPrefsModel";

export interface EnterParams { kind: ToastEnterAnim; pos: ToastPosition; speed: number }
export interface ExitParams  { kind: ToastExitAnim;  pos: ToastPosition; speed: number }

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Décalage « depuis le bord le plus proche » : horizontal sur les côtés, vertical au centre. */
function edgeOffset(pos: ToastPosition, dist: number) {
  const g = positionInfo(pos);
  return g.hx !== 0 ? { x: g.hx * dist, y: 0 } : { x: 0, y: g.vy * dist };
}

export function toastEnter(_node: Element, { kind, pos, speed }: EnterParams): TransitionConfig {
  const g = positionInfo(pos);
  const origin = `transform-origin:${g.originX} ${g.originY};`;
  const base = 240 * speed;

  switch (kind) {
    case "none":
      return { duration: 0 };

    case "fade":
      return { duration: base * 0.8, easing: cubicOut, css: (t) => `opacity:${t};` };

    case "slide": {
      const o = edgeOffset(pos, 32);
      return {
        duration: base, easing: cubicOut,
        css: (t, u) => `opacity:${clamp01(t * 1.6)};transform:translate(${o.x * u}px,${o.y * u}px);`,
      };
    }

    case "rise": // monte doucement depuis le bas (ou descend depuis le haut), sans quitter sa colonne
      return {
        duration: base * 1.1, easing: cubicOut,
        css: (t, u) => `opacity:${t};transform:translateY(${g.vy * 14 * u}px);`,
      };

    case "scale":
      return {
        duration: base, easing: cubicOut,
        css: (t) => `${origin}opacity:${t};transform:scale(${0.9 + 0.1 * t});`,
      };

    case "pop": // léger dépassement (back-out), le toast « claque » en place
      return {
        duration: base * 1.4, easing: backOut,
        css: (t) => `${origin}opacity:${clamp01(t * 3)};transform:scale(${0.82 + 0.18 * t});`,
      };

    case "blur":
      return {
        duration: base * 1.2, easing: cubicOut,
        css: (t, u) => `${origin}opacity:${t};filter:blur(${6 * u}px);transform:scale(${1 - 0.04 * u});`,
      };
  }
}

export function toastExit(_node: Element, { kind, pos, speed }: ExitParams): TransitionConfig {
  const g = positionInfo(pos);
  const origin = `transform-origin:${g.originX} ${g.originY};`;
  const base = 160 * speed;

  switch (kind) {
    case "none":
      return { duration: 0 };

    case "fade":
      return { duration: base, easing: cubicIn, css: (t) => `opacity:${t};` };

    case "slide": {
      const o = edgeOffset(pos, 32);
      return {
        duration: base, easing: cubicIn,
        css: (t, u) => `opacity:${t};transform:translate(${o.x * u}px,${o.y * u}px);`,
      };
    }

    case "scale": // rétrécit vers son coin d'ancrage
      return {
        duration: base, easing: cubicIn,
        css: (t) => `${origin}opacity:${t};transform:scale(${0.88 + 0.12 * t});`,
      };

    case "blur":
      return {
        duration: base * 1.2, easing: cubicIn,
        css: (t, u) => `${origin}opacity:${t};filter:blur(${6 * u}px);transform:scale(${1 - 0.04 * u});`,
      };

    case "swipe": { // balayé hors de l'écran, façon centre de notifications Windows
      const o = edgeOffset(pos, 1);
      return {
        duration: base * 1.1, easing: cubicIn,
        css: (t, u) => `opacity:${clamp01(t * 1.4)};transform:translate(${o.x * 112 * u}%,${o.y * 112 * u}%);`,
      };
    }
  }
}
