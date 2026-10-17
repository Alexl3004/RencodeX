<script lang="ts">
  import Loader from "$components/Loader.svelte";
  import { CircleCheck, CircleAlert, TriangleAlert, Info, LoaderCircle, X } from "@lucide/svelte";
  import { flip } from "svelte/animate";
  import { toasts, type Toast, type ToastType } from "$lib/stores/app/toasts.svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import {
    positionInfo, calmToastAnim, TOAST_DURATION_FACTOR, TOAST_WIDTH_PX,
  } from "$lib/stores/appearance/toastPrefsModel";
  import { toastEnter, toastExit } from "$lib/stores/appearance/toastTransitions";

  const CONFIG: Record<ToastType, { Icon: typeof Info; accent: string; label: string; urgent: boolean }> = {
    success: { Icon: CircleCheck,   accent: "var(--color-success)", label: "Succès",         urgent: false },
    error:   { Icon: CircleAlert,   accent: "var(--color-danger)",  label: "Erreur",         urgent: true  },
    warn:    { Icon: TriangleAlert, accent: "var(--color-warning)", label: "Avertissement",  urgent: true  },
    info:    { Icon: Info,          accent: "var(--color-accent)",  label: "Information",    urgent: false },
    loading: { Icon: LoaderCircle,  accent: "var(--color-accent)",  label: "En cours",       urgent: false },
  };

  // ── Réglages utilisateur ──────────────────────────────────────────────────
  // Position, durée, largeur… : Paramètres › Notifications.
  // Animations d'entrée / sortie : Paramètres › Animations (niveau et vitesse globaux).
  const prefs  = $derived(appearance.toast);
  const motion = $derived(appearance.resolvedMotion);
  const geo    = $derived(positionInfo(prefs.position));
  // Les transitions Svelte sont en JS : la règle CSS globale prefers-reduced-motion ne les couvre pas.
  // Windows « Réduire les animations » coupe tout, sauf si l'utilisateur a choisi « Toujours animer ».
  const osReduced = () => appearance.motion.os !== "always" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const off     = () => osReduced() || motion.level === "none";
  const speed   = $derived(motion.scale);
  const flipMs  = () => (off() ? 0 : Math.round(180 * speed));
  // Niveau « Réduit » : fondu seulement, sans déplacement.
  const enterKind = $derived(motion.level === "reduced" ? calmToastAnim(prefs.enter) : prefs.enter);
  const exitKind  = $derived(motion.level === "reduced" ? calmToastAnim(prefs.exit)  : prefs.exit);
  const enterP = $derived({ kind: enterKind, pos: prefs.position, speed });
  const exitP  = $derived({ kind: exitKind,  pos: prefs.position, speed });
  const enterFn = (node: Element) => toastEnter(node, off() ? { ...enterP, kind: "none" } : enterP);
  const exitFn  = (node: Element) => toastExit(node,  off() ? { ...exitP,  kind: "none" } : exitP);

  // Le store ne connaît pas les réglages : on les lui pousse.
  $effect(() => {
    toasts.setMaxVisible(prefs.max);
    toasts.setDurationScale(TOAST_DURATION_FACTOR[prefs.duration]);
  });

  // En haut, le plus récent est tout en haut (au plus près du bord) ; en bas, tout en bas.
  const ordered = $derived(geo.top ? [...toasts.items].reverse() : toasts.items);

  // ── Focus : on mémorise d'où l'on vient pour le rendre après Échap ──────────
  let returnTo: HTMLElement | null = null;
  function onFocusIn(e: FocusEvent) {
    const from = e.relatedTarget as HTMLElement | null;
    if (from && !(e.currentTarget as HTMLElement).contains(from)) returnTo = from;
  }

  function dismiss(t: Toast, viaKeyboard = false) {
    toasts.remove(t.id);
    if (viaKeyboard) {
      const r = returnTo;
      returnTo = null;
      queueMicrotask(() => (r && r.isConnected ? r.focus() : (document.activeElement as HTMLElement | null)?.blur()));
    }
  }

  function runAction(t: Toast) {
    t.action!.onClick();
    if (!t.action!.keepOpen) dismiss(t);
  }

  function onKeydown(e: KeyboardEvent, t: Toast) {
    if (e.key === "Escape") { e.stopPropagation(); dismiss(t, true); }
  }
</script>

<div
  class="toast-stack"
  role="region"
  aria-label="Notifications"
  data-pos={prefs.position}
  style="--toast-w: {TOAST_WIDTH_PX[prefs.width]}px;"
>
  {#each ordered as toast (toast.id)}
    {@const cfg = CONFIG[toast.type]}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="toast"
      class:toast--pausable={prefs.pauseOnHover}
      data-type={toast.type}
      data-accent={prefs.accentBar ? "on" : "off"}
      role={cfg.urgent ? "alert" : "status"}
      style="--accent: {cfg.accent};"
      onmouseenter={() => { if (prefs.pauseOnHover) toasts.pause(toast.id); }}
      onmouseleave={(e) => { if (prefs.pauseOnHover && !e.currentTarget.matches(":focus-within")) toasts.resume(toast.id); }}
      onfocusin={(e) => { onFocusIn(e); toasts.pause(toast.id); }}
      onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) toasts.resume(toast.id); }}
      onkeydown={(e) => onKeydown(e, toast)}
      in:enterFn
      out:exitFn
      animate:flip={{ duration: flipMs() }}
    >
      <div class="toast-body">
        <span class="toast-icon" aria-hidden="true">
          {#if toast.type === 'loading'}
            <Loader size={16} stroke={2} />
          {:else}
            <cfg.Icon class="size-4" />
          {/if}
        </span>

        <div class="toast-text">
          <span class="sr-only">{cfg.label} : </span>
          {#if toast.title}
            <div class="toast-title-row">
              <span class="toast-title">{toast.title}</span>
              {#if toast.count > 1}
                <span class="toast-count" title="{toast.count} occurrences">×{toast.count}</span>
              {/if}
            </div>
            <span class="toast-msg toast-msg--sub">{toast.message}</span>
          {:else}
            <span class="toast-msg">
              {toast.message}
              {#if toast.count > 1}<span class="toast-count" title="{toast.count} occurrences">×{toast.count}</span>{/if}
            </span>
          {/if}

          {#if toast.action}
            <div class="toast-actions">
              <button
                type="button"
                class="toast-btn"
                class:toast-btn--primary={toast.action.emphasis === "primary"}
                onclick={() => runAction(toast)}
              >
                {toast.action.label}
              </button>
            </div>
          {/if}
        </div>

        <button type="button" class="toast-close" onclick={() => dismiss(toast)} aria-label="Fermer la notification">
          <X class="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {#if toast.duration > 0 && prefs.showProgress}
        {#key toast.addedAt}
          <div class="toast-countdown" aria-hidden="true" style="--dur: {toast.duration}ms; animation-duration: {toast.duration}ms !important;"></div>
        {/key}
      {/if}
    </div>
  {/each}
</div>

<style>
  /* ── Conteneur ─────────────────────────────────────────────────────────────
     Position réglable (data-pos). En bas : au-dessus du bandeau de progression.
     En haut : sous la TopBar. Le plus récent est toujours au plus près du bord. */
  .toast-stack {
    --toast-w: 380px;               /* écrasé inline selon le réglage de largeur */
    --toast-inset: 16px;
    --toast-dock-h: 30px;           /* = .progress-dock dans +page.svelte */
    --toast-top: 56px;              /* TopBar (≈ 40 px) + marge */

    position: fixed;
    z-index: 9999;
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
    width: min(var(--toast-w), calc(100vw - 2 * var(--toast-inset)));
    max-height: calc(100vh - var(--toast-top) - var(--toast-dock-h) - 2 * var(--toast-inset));
    pointer-events: none;
  }
  .toast-stack[data-pos^="top"]    { top: var(--toast-top); }
  .toast-stack[data-pos^="bottom"] { bottom: calc(var(--toast-dock-h) + var(--toast-inset)); }
  .toast-stack[data-pos$="left"]   { left: var(--toast-inset); }
  .toast-stack[data-pos$="right"]  { right: var(--toast-inset); }
  .toast-stack[data-pos$="center"] { left: 0; right: 0; margin-inline: auto; }

  /* ── Carte ───────────────────────────────────────────────────────────────── */
  .toast {
    position: relative;
    pointer-events: auto;
    overflow: hidden;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text);
    font-family: var(--font-ui), sans-serif;
    box-shadow:
      0 8px 24px rgb(0 0 0 / 0.36),
      0 1px 3px  rgb(0 0 0 / 0.24);
  }
  :global(.light) .toast {
    box-shadow:
      0 8px 20px rgb(0 0 0 / 0.14),
      0 1px 3px  rgb(0 0 0 / 0.12);
  }

  .toast[data-accent="off"]::before { display: none; }
  .toast[data-accent="off"] .toast-body { padding-left: var(--sp-5); }

  /* Filet d'état : renfort visuel, jamais seul porteur de l'info (icône + libellé SR). */
  .toast::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    background: var(--accent);
  }

  .toast-body {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-5);
    padding: var(--sp-5) var(--sp-4) var(--sp-5) calc(var(--sp-5) + 3px + var(--sp-2));
  }

  /* Icône nue (pas de pastille teintée : une teinte sur fond fait tomber le contraste < 3:1). */
  .toast-icon {
    flex-shrink: 0;
    display: inline-flex;
    height: 20px;            /* = hauteur de ligne du texte → alignement optique */
    align-items: center;
    color: var(--accent);
  }

  .toast-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .toast-title-row { display: flex; align-items: center; gap: var(--sp-3); }
  .toast-title {
    font-size: var(--fs-sm);       /* 12 px */
    font-weight: 600;
    line-height: 20px;
    color: var(--color-text);
  }
  .toast-msg {
    font-size: var(--fs-sm);       /* 12 px, plancher de lisibilité pour les toasts */
    line-height: 20px;
    color: var(--color-text);
    white-space: pre-line;         /* conserve les \n (diskSpace, errorExplain) */
    overflow-wrap: anywhere;       /* chemins / noms de fichiers longs */
    max-height: 10em;
    overflow-y: auto;
  }
  .toast-msg--sub { color: var(--color-subtext); }   /* ≥ 5,6:1 sur --color-panel */

  /* Compteur de doublons : neutre, plus de texte blanc sur accent (≈ 2,2:1 en thème Default). */
  .toast-count {
    display: inline-block;
    min-width: 20px;
    padding: 0 var(--sp-3);
    border: 1px solid var(--color-border2);
    border-radius: var(--radius-full);
    background: var(--color-panel2);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    line-height: 16px;
    text-align: center;
    vertical-align: 1px;
    margin-left: var(--sp-2);
  }
  .toast-title-row .toast-count { margin-left: 0; }

  /* ── Actions ─────────────────────────────────────────────────────────────── */
  .toast-actions { display: flex; gap: var(--sp-4); margin-top: var(--sp-4); }
  .toast-btn {
    height: var(--ctl-h-md);       /* 28 px */
    padding: 0 var(--sp-6);
    border: 1px solid var(--color-border2);
    border-radius: var(--radius-sm);
    background: var(--color-panel2);
    color: var(--color-text);      /* texte neutre : l'accent d'état n'a pas 4,5:1 */
    font-family: inherit;
    font-size: var(--fs-sm);
    font-weight: 500;
    cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
  }
  .toast-btn:hover { background: var(--color-muted); border-color: var(--color-subtext2); }
  .toast-btn:active { background: var(--color-panel); }
  /* Même paire que .btn-primary dans app.css (couleurs déjà validées par le thème). */
  .toast-btn--primary { background: var(--color-accent); border-color: var(--color-accent); color: var(--color-on-accent); }
  .toast-btn--primary:hover { background: color-mix(in srgb, var(--color-accent) 82%, white); border-color: transparent; }

  /* ── Fermer : 24 × 24, toujours visible (pas de bouton révélé au survol) ─── */
  .toast-close {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--ctl-h-sm);        /* 24 px — minimum WCAG 2.2 (2.5.8) */
    height: var(--ctl-h-sm);
    margin-top: -2px;
    border: 0;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: color calc(0.1s * var(--motion-scale, 1)), background calc(0.1s * var(--motion-scale, 1));
  }
  .toast-close:hover { color: var(--color-text); background: var(--color-muted); }

  /* ── Compte à rebours : transform (GPU), 0 JS, pause native au survol/focus ─ */
  .toast-countdown {
    position: absolute;
    inset: auto 0 0 0;
    height: 2px;
    background: var(--accent);
    opacity: 0.55;
    transform-origin: left center;
    animation: toast-countdown var(--dur) linear forwards;
  }
  .toast--pausable:hover .toast-countdown,
  .toast:focus-within .toast-countdown { animation-play-state: paused; }
  @keyframes toast-countdown { from { transform: scaleX(1); } to { transform: scaleX(0); } }
</style>
