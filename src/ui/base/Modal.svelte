<script module lang="ts">
  // Pile des modales ouvertes : seule la plus haute réagit à Échap et garde le focus
  // (sans ça, un Échap fermerait toutes les modales empilées d'un coup).
  let nextId = 0;
  const stack: number[] = [];
  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import type { Component, Snippet } from "svelte";
  import { X } from "@lucide/svelte";
  import { draggable, type ResizableOptions } from "#lib/actions/draggable";

  type Size = "sm" | "md" | "lg";
  type Tone = "default" | "success" | "danger" | "warn";

  interface Props {
    /** Titre affiché dans la barre de titre (et nom accessible de la fenêtre). */
    title: string;
    /** Complément discret après le titre (ex. nom du fichier). Tronqué, complet en infobulle. */
    subtitle?: string;
    /** Fil d'Ariane : le segment `head` du titre devient un bouton (ex. « Paramètres » ouvre le menu Paramètres). */
    crumb?: { head: string; rest: string; label: string; onclick: () => void };
    /** Icône lucide affichée dans la barre de titre. */
    icon?: Component<any>;
    /** Teinte de la pastille d'icône. */
    tone?: Tone;
    onclose: () => void;
    /**
     * Gabarit de largeur (px, plafonnée à la fenêtre) : sm 440 (formulaire court) · md 520 (confirmation, détail) ·
     * lg 720 (tableau, liste). Exceptions assumées, en `width` explicite : contenu redimensionnable à mémoriser
     * (BatchSummary), grande fenêtre de travail (`lead`, 1000 × 620), panneau compact (FileInfo 380).
     */
    size?: Size;
    /** Largeur / hauteur explicites en px (priment sur `size`). */
    width?: number;
    height?: number;
    /** Redimensionnement par les bords (voir `draggable`). */
    resizable?: boolean | ResizableOptions;
    /** Faux : la barre de titre ne déplace pas la fenêtre (panneau ancré, ex. console Logs). */
    movable?: boolean;
    /** Échap et clic en dehors ferment la fenêtre (défaut : oui). */
    dismissible?: boolean;
    /** Clic en dehors ferme la fenêtre (défaut : oui ; non pour un assistant ou une installation). */
    closeOnBackdrop?: boolean;
    /**
     * Fenêtre non modale (fenêtre d'outil) : pas de fond qui capte le clic, pas d'`aria-modal`, pas de piège
     * de focus ; Échap ne ferme que si le focus est dans la fenêtre et qu'aucune vraie modale n'est ouverte.
     * Placée sous les menus contextuels et les vraies modales (--z-window).
     */
    modeless?: boolean;
    /** Fenêtre non modale : un clic en dehors la ferme (sauf sur un contrôle, un menu ou une vraie modale). */
    closeOnOutside?: boolean;
    /** Opération en cours : bloque toute fermeture (Échap, clic en dehors, bouton ×). */
    busy?: boolean;
    /** Ancrage (ex. position du clic) : la fenêtre s'y place en restant visible. Sans ça : centrée. */
    position?: { x: number; y: number };
    /** Écart (px) sous le point d'ancrage ; avec `flip`, la fenêtre passe au-dessus du point si elle ne tient pas dessous. */
    gap?: number;
    flip?: boolean;
    /** Voile sombre derrière la fenêtre (action à fort impact) au lieu d'un fond transparent. */
    dim?: boolean;
    /** Grande fenêtre de travail : titre plus grand, complément dessous (même hiérarchie que l'en-tête des pages). */
    lead?: boolean;
    /** Corps sans marge interne (tableaux, listes pleine largeur). */
    flush?: boolean;
    /** Sélecteur CSS de l'élément à focaliser à l'ouverture (défaut : premier champ du corps). */
    initialFocus?: string;
    /** Début d'un redimensionnement manuel. */
    onresizestart?: () => void;
    /** Fin d'un redimensionnement manuel (taille finale en px). */
    onresized?: (size: { width: number; height: number }) => void;
    /** Boutons d'action à droite de la barre de titre, avant le ×. */
    headerActions?: Snippet;
    /** Pied de fenêtre (boutons d'action). Absent : pas de pied. */
    footer?: Snippet;
    children: Snippet;
    class?: string;
    bodyClass?: string;
  }

  let {
    title,
    subtitle,
    crumb,
    icon: Icon,
    tone = "default",
    onclose,
    size = "sm",
    width,
    height,
    resizable = false,
    movable = true,
    dismissible = true,
    closeOnBackdrop = true,
    busy = false,
    modeless = false,
    closeOnOutside = false,
    position,
    gap = 0,
    flip = false,
    dim = false,
    lead = false,
    flush = false,
    initialFocus,
    onresizestart,
    onresized,
    headerActions,
    footer,
    children,
    class: cls = "",
    bodyClass = "",
  }: Props = $props();

  // Monté sur <body> : un ancêtre à `container-type` / `transform` / `overflow` (panneau d'inspecteur) transforme sinon
  // `position: fixed` en positionnement local et rogne la fenêtre (même principe que `Menu`).
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy() { node.remove(); } };
  }

  const id = ++nextId;
  const WIDTH: Record<Size, number> = { sm: 440, md: 520, lg: 720 };

  let dialogEl = $state<HTMLDivElement | null>(null);
  let bodyEl = $state<HTMLDivElement | null>(null);
  let canClose = $derived(dismissible && !busy);

  function requestClose() {
    if (!busy) onclose();
  }

  // ── Ancrage : même règle que les anciennes modales (12 px de marge, jamais hors fenêtre) ──
  let anchored = $derived.by(() => {
    if (!position) return null;
    if (!dialogEl) return { left: position.x, top: position.y + gap };
    const r = dialogEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = position.x;
    let top = position.y + gap;
    if (left + r.width > vw - 12) left = vw - r.width - 12;
    if (left < 12) left = 12;
    if (top + r.height > vh - 12) {
      const above = position.y - r.height - gap;
      top = flip && above >= 12 ? above : vh - r.height - 12;
    }
    if (top < 12) top = 12;
    return { left, top };
  });

  const resizeOpts = $derived(
    resizable === true ? { minWidth: 320, minHeight: 160 } : resizable,
  );

  // ── Focus : prise à l'ouverture, piège pendant, restitution à la fermeture ──
  function focusables(): HTMLElement[] {
    if (!dialogEl) return [];
    // `checkVisibility` (Chromium/WebView2) écarte les éléments masqués (display:none, visibility:hidden, parent masqué).
    return [...dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => typeof el.checkVisibility !== "function" || el.checkVisibility({ visibilityProperty: true }),
    );
  }

  onMount(() => {
    if (!modeless) stack.push(id); // une fenêtre non modale ne masque pas Échap des vraies modales
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const target =
      (initialFocus ? dialogEl?.querySelector<HTMLElement>(initialFocus) : null) ??
      bodyEl?.querySelector<HTMLElement>(FOCUSABLE) ??
      dialogEl;
    target?.focus({ preventScroll: true });

    return () => {
      const i = stack.lastIndexOf(id);
      if (i >= 0) stack.splice(i, 1);
      // Rend le focus à l'élément qui avait ouvert la fenêtre (s'il existe encore).
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  });

  // Clic en dehors (fenêtres non modales). On ignore tout contrôle (bouton, champ, lien…), les menus/palette/tooltips et la
  // barre de menus : leur propre action s'exécute, sans que la fenêtre se ferme puis se rouvre (bouton « Logs », menus).
  const OUTSIDE_IGNORE =
    '.menubar, button, a, input, select, textarea, label, summary, [role="button"], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], [role="dialog"], [aria-modal="true"], [data-surface="palette"], [data-surface="menu"], [data-surface="modal"], [data-surface="modal-backdrop"], [data-surface="tooltip"]';
  $effect(() => {
    if (!modeless || !closeOnOutside) return;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.defaultPrevented || !canClose || stack.length > 0) return;
      const t = e.target as Element | null;
      if (!t || !t.isConnected || dialogEl?.contains(t) || t.closest(OUTSIDE_IGNORE)) return;
      onclose();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  });

  function onWindowKeydown(e: KeyboardEvent) {
    if (modeless) {
      // Échap : seulement depuis la fenêtre elle-même, et jamais par-dessus une vraie modale ouverte.
      if (e.key === "Escape" && canClose && !e.defaultPrevented && stack.length === 0 && dialogEl?.contains(document.activeElement)) {
        e.preventDefault();
        onclose();
      }
      return;
    }
    if (stack[stack.length - 1] !== id) return; // une modale plus haute est ouverte
    if (e.key === "Escape") {
      if (canClose && !e.defaultPrevented) {
        e.preventDefault();
        onclose();
      }
      return;
    }
    if (e.key !== "Tab") return;
    const items = focusables();
    if (items.length === 0) {
      e.preventDefault();
      dialogEl?.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialogEl)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    } else if (!dialogEl?.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

<!-- Hôte resté en place : fond et fenêtre partent sur <body> (portal). Sans lui, ce sont eux les bornes du bloc, et au
     démontage Svelte retire les nœuds de proche en proche jusqu'à la borne de fin… déplacée : il efface alors le contenu
     voisin (en production, la liste de fichiers entière disparaissait à la fermeture de « Renommer »). -->
<div class="modal-host">
<!-- Fond transparent : un clic (ou clic droit) en dehors ferme, comme un menu Windows. Absent en mode non modal. -->
{#if !modeless}
  <div
    class="modal-backdrop"
    use:portal
    class:modal-backdrop--dim={dim}
    role="presentation"
    data-surface="modal-backdrop"
    onclick={() => canClose && closeOnBackdrop && onclose()}
    oncontextmenu={(e) => {
      e.preventDefault();
      if (canClose && closeOnBackdrop) onclose();
    }}
  ></div>
{/if}

<div
  bind:this={dialogEl}
  use:portal
  class="modal {cls}"
  class:modal--lead={lead}
  class:modal--centered={!anchored}
  class:modal--modeless={modeless}
  style:--modal-w="{width ?? WIDTH[size]}px"
  style:--modal-h={height ? `${height}px` : undefined}
  style:left={anchored ? `${anchored.left}px` : undefined}
  style:top={anchored ? `${anchored.top}px` : undefined}
  role="dialog"
  aria-modal={modeless ? undefined : "true"}
  aria-labelledby="modal-title-{id}"
  tabindex="-1"
  data-surface="modal"
  use:draggable={{
    handle: ".modal-titlebar",
    ignoreFrom: movable ? "button, input, select, textarea, a, summary" : "*",
    resizable: resizeOpts || undefined,
    onResizeStart: onresizestart,
    onResizeEnd: onresized,
  }}
>
  <div class={["modal-titlebar", lead && "modal-titlebar--lead"]}>
    <div class="modal-titlebar-left">
      <!-- Icône seulement pour un ton d'alerte : sur une fenêtre ordinaire, le titre suffit. -->
      {#if Icon && tone !== "default"}
        <span
          class="modal-icon"
          class:modal-icon--success={tone === "success"}
          class:modal-icon--danger={tone === "danger"}
          class:modal-icon--warn={tone === "warn"}
          aria-hidden="true"><Icon class="ico" /></span>
      {/if}
      <span id="modal-title-{id}" class="modal-title">
        {#if crumb}<!-- style-allow : segment de titre cliquable, pas un bouton de commande --><button type="button" class="modal-crumb" title={crumb.label} onclick={crumb.onclick}>{crumb.head}</button><span class="modal-crumb-sep" aria-hidden="true">›</span>{crumb.rest}{:else}{title}{/if}
      </span>
      {#if subtitle}<span class="modal-subtitle" title={subtitle}>{subtitle}</span>{/if}
    </div>
    {@render headerActions?.()}
    <button type="button" class="modal-close" onclick={requestClose} disabled={busy} aria-label="Fermer"><!-- style-allow : × Windows 11 propre à la barre de titre (rouge au survol) -->
      <X class="ico-sm" />
    </button>
  </div>

  <div bind:this={bodyEl} class="modal-body {bodyClass}" class:modal-body--flush={flush}>
    {@render children()}
  </div>

  {#if footer}
    <div class="modal-footer">{@render footer()}</div>
  {/if}
</div>
</div>

<style>
  .modal-host { display: contents; }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal-backdrop);
    background: transparent;
  }

  .modal-backdrop--dim { background: var(--scrim); }

  .modal {
    position: fixed;
    z-index: var(--z-modal);
    width: var(--modal-w);
    height: var(--modal-h, auto);
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 48px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--win-bg);
    border: 1px solid var(--color-border2);  /* surface élevée : même cadre que les menus */
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-modal);
    /* Entrée : fondu seul, sans rebond (l'animation globale de app.css la remplace selon le réglage). */
    animation: modal-in calc(0.12s * var(--motion-scale, 1)) ease-out backwards;
  }
  /* Grande fenêtre de travail : mêmes couches que les pages (fond layer-1, panneaux layer-2), filets et groupes lisibles. */
  .modal--lead { --win-bg: var(--color-layer-1); --win-footer-bg: var(--color-layer-1); }
  .modal--modeless { z-index: var(--z-window); }
  .modal:focus { outline: none; }
  /* Centrage via `translate` (propriété individuelle) : `draggable` écrit `transform`, les deux se cumulent. */
  .modal--centered {
    left: 50%;
    top: 50%;
    translate: -50% -50%;
  }
  @keyframes modal-in {
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  .modal-titlebar {
    display: flex;
    align-items: center;
    gap: var(--sp-4);
    height: var(--modal-titlebar-h);
    padding: 0 var(--sp-2) 0 var(--sp-5);
    flex-shrink: 0;
    background: var(--win-bg);  /* même plan que le corps, sans filet : le titre ouvre la fenêtre (boîte de dialogue Windows 11) */
    user-select: none;
    cursor: grab;
  }
  .modal-titlebar--lead { align-items: flex-start; height: auto; padding: var(--sp-6) var(--sp-5) var(--sp-5) var(--sp-7); }
  .modal-titlebar--lead .modal-titlebar-left { flex-direction: column; align-items: stretch; gap: var(--sp-1); }
  .modal-titlebar--lead .modal-title { font-size: var(--fs-display); line-height: 1.3; }
  .modal-titlebar--lead .modal-subtitle { font-size: var(--fs-body); }
  .modal-titlebar:active { cursor: grabbing; }
  .modal-titlebar-left {
    display: flex;
    align-items: center;
    gap: var(--sp-4);
    min-width: 0;
    flex: 1;
  }
  /* Icône de la barre de titre : le glyphe seul, sans tuile ; le ton (succès, danger, alerte) ne colore que lui. */
  .modal-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--color-subtext);
  }
  .modal-icon--success { color: var(--color-success); }
  .modal-icon--danger { color: var(--color-danger); }
  .modal-icon--warn { color: var(--color-warning); }
  .modal-title {
    flex-shrink: 0;
    font-size: var(--fs-body-lg);  /* 14 px dans la barre de 40 px (échelle typo, audit design §3.2) */
    font-weight: 600;
    color: var(--color-text);
    white-space: nowrap;
  }
  /* Premier segment du fil d'Ariane : même police que le titre, soulignement au survol / focus seulement. */
  .modal-crumb {
    font: inherit;
    color: var(--color-subtext);
    padding: 0 2px;
    margin: 0 -2px;
    border-radius: var(--r-ctl);
    cursor: default;
  }
  .modal-crumb:hover { color: var(--color-text); text-decoration: underline; text-underline-offset: 3px; }
  .modal-crumb:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  /* Svelte supprime les espaces en bord de balise : l'écart vient de la marge, pas d'espaces dans le texte. */
  .modal-crumb-sep { color: var(--color-subtext2); font-weight: 400; margin: 0 6px; }
  .modal-subtitle {
    min-width: 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .modal-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--modal-close-size);
    height: var(--modal-close-size);
    flex-shrink: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-subtext);
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .modal-close:hover:not(:disabled) { background: var(--color-close); color: var(--color-on-danger); }
  .modal-close:active:not(:disabled) { background: var(--color-close-active); }
  .modal-close:disabled { color: var(--color-text-disabled); }

  .modal-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
    padding: var(--sp-5);
  }
  /* Corps sans marge (tableau, liste) : le filet sous le titre revient, le contenu touche le bord. */
  .modal-body--flush { padding: 0; gap: 0; border-top: 1px solid var(--color-border); }
  .modal-body:not(.modal-body--flush) { padding-top: var(--sp-2); }

  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-4);
    flex-shrink: 0;
    padding: var(--sp-5);
    background: var(--win-footer-bg);
    border-top: 1px solid var(--color-border);
  }
  .modal--lead .modal-footer { padding-left: var(--sp-7); }
</style>
