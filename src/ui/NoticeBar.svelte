<!--
  NoticeBar — retour d'action transitoire (« 3 fichiers retirés · Annuler »), voir #lib/stores/app/notice.
  FLOTTANT : posé en bas à GAUCHE, juste au-dessus de la barre d'état (sur le tableau, dont le contenu défile — à
  droite il masquerait la barre d'actions de l'inspecteur), sur une surface élevée (layer-3 + ombre de
  popover). La région `status` garde une hauteur nulle dans le flux : un message qui apparaît ou disparaît ne
  déplace jamais le tableau (comme les notifications de VS Code).
  La région reste toujours dans le DOM : les lecteurs d'écran annoncent le texte quand il apparaît.
  Minuteur suspendu tant que le pointeur est dessus, que le focus clavier y est, ou que la fenêtre est inactive :
  on a toujours le temps de lire et d'annuler.
  Entrée : fondu + 4 px vers le haut (120 ms × --motion-scale) ; mouvement réduit : fondu seul.
  Sortie (fermé, annulé, expiré) : le même chemin à l'envers, plus court (100 ms). Transition `|global` : le {#key}
  change aussi quand le message passe à vide. Un message REMPLACÉ par un autre part en 0 ms (pas de superposition).
-->
<script lang="ts">
  import { Check, TriangleAlert, X } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { tips } from "#lib/stores/app/tips.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { cubicIn } from "svelte/easing";
  import { motionMs, motionReduced } from "#lib/motion";

  // Réglages utilisateur (Paramètres › Notifications › Application) : catégories, durées, position, apparence.
  notice.configure(() => appearance.notice);
  const p = $derived(appearance.notice);
  /** Un message qui reste affiché garde toujours sa croix : sinon rien ne le fermerait. */
  const showClose = $derived(p.showClose || p.sticky);

  let n = $derived(notice.current);

  // Le message peut disparaître sous le pointeur ou avec le focus (Fermer, Annuler, remplacé) : pointerleave /
  // focusout ne partent alors pas. On lève donc ces deux pauses au démontage, sinon le message suivant resterait figé.
  function releasePauses(_node: HTMLElement) {
    return { destroy() { notice.resume("hover"); notice.resume("focus"); } };
  }

  /** Sortie : inverse de `notice-in` (fondu + 4 px vers le bas) ; mouvement réduit : fondu seul ; « Aucun » : 0 ms.
   *  Lue au début de la sortie : si un autre message est déjà là, c'est un remplacement → instantané. */
  function noticeOut(_node: HTMLElement) {
    const move = !motionReduced();
    return {
      duration: notice.current ? 0 : motionMs(100),
      easing: cubicIn,
      css: (t: number) => `opacity: ${t};${move ? ` translate: 0 ${(1 - t) * 4}px;` : ""}`,
    };
  }

  function onFocusOut(e: FocusEvent) {
    const el = e.currentTarget as HTMLElement;
    if (!el.contains(e.relatedTarget as Node | null)) notice.resume("focus");
  }
</script>

<svelte:window onblur={() => notice.pause("window")} onfocus={() => notice.resume("window")} />

<div class="notice-region" style:--tip-h="{tips.height}px" role="status" aria-live="polite">
  {#key n?.id}
    {#if n}
      <div
        class="notice notice--{p.position} notice--{p.width}"
        use:releasePauses
        out:noticeOut|global
        role="group"
        aria-label="Message"
        onpointerenter={() => notice.pause("hover")}
        onpointerleave={() => notice.resume("hover")}
        onfocusin={() => notice.pause("focus")}
        onfocusout={onFocusOut}
      >
        <!-- Maquette L1-15 : coche (action réussie et annulable seulement : le même bandeau dit aussi les échecs), message, « Annuler » en lien de texte, fermer. -->
        {#if n.tone === "warn" && p.showIcon}<TriangleAlert class="ico-sm notice-ico notice-ico--warn" aria-hidden="true" />{:else if n.action && p.showIcon}<Check class="ico-sm notice-ico" aria-hidden="true" />{/if}
        <span class="notice-text" class:notice-text--full={n.tone === "warn"}>{n.text}</span>
        {#if n.action}
          <Button size="sm" variant="ghost" class="notice-action" onclick={() => notice.runAction()}>{n.action.label}</Button>
        {/if}
        {#if showClose}
          <Button variant="ghost" size="sm" aria-label="Fermer le message" title="Fermer" onclick={() => notice.dismiss()}>
            <X class="ico-sm" aria-hidden="true" />
          </Button>
        {/if}
      </div>
    {/if}
  {/key}
</div>

<style>
  /* Hauteur nulle dans le flux : le message flotte au-dessus, sans rien pousser. Région posée au bas de la page :
     les positions « en haut » remontent de la hauteur de la zone de contenu (la région reste l'ancre). */
  .notice-region { position: relative; flex-shrink: 0; height: 0; }
  .notice {
    position: absolute;
    left: var(--sp-6);
    bottom: calc(var(--sp-4) + var(--tip-h, 0px));
    z-index: calc(var(--z-window) + 1); /* au-dessus d'une fenêtre d'outil, sous les menus et les modales */
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    box-sizing: border-box;
    max-width: min(var(--notice-w), calc(100vw - 2 * var(--sp-6)));
    min-height: var(--ctl-h-lg);
    padding: var(--sp-2) var(--sp-2) var(--sp-2) var(--sp-5);
    min-width: min(calc(var(--notice-w) - var(--ctl-h-lg)), calc(100vw - 2 * var(--sp-6)));
    --notice-w: var(--notice-w-md);
    background: var(--color-layer-3);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-card);
    box-shadow: var(--sh-popover);
    font-size: var(--fs-sm);
    color: var(--color-text);
    animation: notice-in calc(0.12s * var(--motion-scale, 1)) var(--ease) both;
  }
  /* Largeur choisie (Paramètres › Notifications › Application). */
  .notice--compact { --notice-w: var(--notice-w-sm); }
  .notice--wide { --notice-w: var(--notice-w-lg); }
  /* Position : bas = au-dessus de la barre d'état ; haut = sous la barre de titre (position fixe dans la fenêtre). */
  .notice--bottom-center { left: 50%; transform: translateX(-50%); }
  .notice--bottom-right { left: auto; right: var(--sp-6); }
  .notice--top-center, .notice--top-right { position: fixed; bottom: auto; top: calc(var(--titlebar-h) + var(--ctl-h-md) + var(--sp-4)); }
  .notice--top-center { left: 50%; transform: translateX(-50%); }
  .notice--top-right { left: auto; right: var(--sp-6); }
  .notice :global(.notice-ico.notice-ico--warn) { color: var(--color-warning); }
  .notice :global(.notice-ico) { flex: none; color: var(--color-text); }
  .notice :global(.btn.notice-action) { font-weight: 600; color: var(--color-text); }
  .notice-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .notice-text--full { padding-block: var(--sp-3); white-space: normal; line-height: 1.5; }
  @keyframes notice-in {
    from { opacity: 0; translate: 0 4px; }
    to   { opacity: 1; translate: 0 0; }
  }
  :global(html[data-motion="reduced"]) .notice { animation-name: motion-fade; }
</style>
