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
-->
<script lang="ts">
  import { Check, X } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";

  let n = $derived(notice.current);

  // Le message peut disparaître sous le pointeur ou avec le focus (Fermer, Annuler, remplacé) : pointerleave /
  // focusout ne partent alors pas. On lève donc ces deux pauses au démontage, sinon le message suivant resterait figé.
  function releasePauses(_node: HTMLElement) {
    return { destroy() { notice.resume("hover"); notice.resume("focus"); } };
  }

  function onFocusOut(e: FocusEvent) {
    const el = e.currentTarget as HTMLElement;
    if (!el.contains(e.relatedTarget as Node | null)) notice.resume("focus");
  }
</script>

<svelte:window onblur={() => notice.pause("window")} onfocus={() => notice.resume("window")} />

<div class="notice-region" role="status" aria-live="polite">
  {#key n?.id}
    {#if n}
      <div
        class="notice"
        use:releasePauses
        role="group"
        aria-label="Message"
        onpointerenter={() => notice.pause("hover")}
        onpointerleave={() => notice.resume("hover")}
        onfocusin={() => notice.pause("focus")}
        onfocusout={onFocusOut}
      >
        <!-- Maquette L1-15 : coche (action réussie et annulable seulement : le même bandeau dit aussi les échecs), message, « Annuler » en lien de texte, fermer. -->
        {#if n.action}<Check class="ico-sm notice-ico" aria-hidden="true" />{/if}
        <span class="notice-text">{n.text}</span>
        {#if n.action}
          <Button size="sm" variant="ghost" class="notice-action" onclick={() => notice.runAction()}>{n.action.label}</Button>
        {/if}
        <Button variant="ghost" size="sm" aria-label="Fermer le message" title="Fermer" onclick={() => notice.dismiss()}>
          <X class="ico-sm" aria-hidden="true" />
        </Button>
      </div>
    {/if}
  {/key}
</div>

<style>
  /* Hauteur nulle dans le flux : le message flotte au-dessus, sans rien pousser. */
  .notice-region { position: relative; flex-shrink: 0; height: 0; }
  .notice {
    position: absolute;
    left: var(--sp-6);
    bottom: var(--sp-4);
    z-index: calc(var(--z-window) + 1); /* au-dessus d'une fenêtre d'outil, sous les menus et les modales */
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    box-sizing: border-box;
    max-width: min(480px, calc(100vw - 2 * var(--sp-6)));
    min-height: var(--ctl-h-lg);
    padding: var(--sp-2) var(--sp-2) var(--sp-2) var(--sp-5);
    min-width: min(440px, calc(100vw - 2 * var(--sp-6)));
    background: var(--color-layer-3);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-card);
    box-shadow: var(--sh-popover);
    font-size: var(--fs-sm);
    color: var(--color-text);
    animation: notice-in calc(0.12s * var(--motion-scale, 1)) var(--ease) both;
  }
  .notice :global(.notice-ico) { flex: none; color: var(--color-text); }
  .notice :global(.btn.notice-action) { font-weight: 600; color: var(--color-text); }
  .notice-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @keyframes notice-in {
    from { opacity: 0; translate: 0 4px; }
    to   { opacity: 1; translate: 0 0; }
  }
  :global(html[data-motion="reduced"]) .notice { animation-name: motion-fade; }
</style>
