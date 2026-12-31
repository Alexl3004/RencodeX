<!-- BotTokenStep.svelte — étape 1 : le token du bot, son test, et comment obtenir un bot puis l'inviter. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { ChevronRight } from "@lucide/svelte";
  import { Button, Field } from "#components/base";
  import { openDiscordPage } from "#lib/actions/openDiscordPage";
  import BotField from "./BotField.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { botIdFromToken, DISCORD_PORTAL, inviteUrl } from "./botSteps";

  let { form, diag, env }: { form: BotConfigForm; diag: BotDiagnostic; env: boolean } = $props();

  const uid = $props.id();
  let shown = $state(false);
  // Aide ouverte d'office s'il n'y a pas de token en arrivant ; ensuite, elle ne bouge que sur un clic.
  let helpOpen = $state(untrack(() => !env && (!form.token || form.tokenDirty)));
  const botId = $derived(botIdFromToken(form.token));

  const go = (url: string) => (e: MouseEvent) => { e.preventDefault(); void openDiscordPage(url); };
</script>

<BotField id="bot-token" label="Token du bot" hint={env ? "Champ vide : le token vient de la variable RENCODEX_DISCORD_TOKEN." : "Enregistré sur ce PC."} testKey="token" {diag} canTest={!!form.token.trim() || env} ontest={() => void diag.token()}>
  <Field id="bot-token" mono type={shown ? "text" : "password"} bind:value={form.token} oninput={() => diag.forget()}
    placeholder="Collez le token du bot" autocomplete="off" spellcheck={false} />
  <Button variant="ghost" class="bt-show" onclick={() => (shown = !shown)} aria-pressed={shown} aria-label={shown ? "Masquer le token" : "Afficher le token"}>{shown ? "Masquer" : "Afficher"}</Button>
</BotField>

<div class="bt">
  <Button variant="ghost" size="sm" class="bt-more" onclick={() => (helpOpen = !helpOpen)} aria-expanded={helpOpen} aria-controls="{uid}-help">
    <ChevronRight class={["ico-sm bt-chev", helpOpen && "bt-chev--open"]} aria-hidden="true" />Comment obtenir un token ?
  </Button>
  {#if helpOpen}
    <ol class="bt-help" id="{uid}-help">
      <li>Ouvrez le <a href={DISCORD_PORTAL} onclick={go(DISCORD_PORTAL)}>portail développeur Discord</a> et créez une application.</li>
      <li>Dans « Bot », choisissez « Réinitialiser le token », puis copiez-le ici.</li>
      <li>
        {#if botId}Testez-le, puis <a href={inviteUrl(botId)} onclick={go(inviteUrl(botId))}>invitez le bot sur votre serveur</a>.
        {:else}Testez-le, puis invitez le bot sur votre serveur : le lien apparaît ici une fois le token collé.{/if}
      </li>
    </ol>
  {/if}
</div>

<style>
  :global(.btn.bt-show) { min-width: calc(var(--ctl-h-lg) * 2 + var(--sp-4)); }
  .bt { display: grid; justify-items: start; gap: var(--sp-2); }
  .bt :global(.btn.bt-more) { margin-left: calc(-1 * var(--sp-4)); font-weight: 400; }
  .bt :global(.bt-chev) { color: var(--color-subtext); transition: transform calc(120ms * var(--motion-scale, 1)) var(--ease); }
  .bt :global(.bt-chev--open) { transform: rotate(90deg); }
  .bt-help {
    box-sizing: border-box; width: 100%; margin: 0; padding: var(--sp-4) var(--sp-5) var(--sp-4) calc(var(--sp-5) + var(--sp-6));
    list-style: decimal; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-0);
    font-size: var(--fs-xs); line-height: 1.6; color: var(--color-text);
  }
  .bt-help a { color: var(--color-accent); text-decoration: underline; text-underline-offset: 2px; }
</style>
