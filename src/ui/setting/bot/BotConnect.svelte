<!-- BotConnect.svelte — panneau « Connexion » : token du bot, serveur et invitation, salon des commandes, aide pour obtenir un token. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Field } from "#components/base";
  import { openDiscordPage } from "#lib/actions/openDiscordPage";
  import BotChannel from "./BotChannel.svelte";
  import BotField from "./BotField.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { botIdFromToken, DISCORD_PORTAL, inviteUrl } from "./botHelpers";

  let { form, diag, env, envCmd, shared }: {
    form: BotConfigForm; diag: BotDiagnostic; env: boolean;
    /** Le salon des commandes vient d'une variable d'environnement. */
    envCmd: boolean;
    /** Le calendrier en ligne utilise le même token. */
    shared: boolean;
  } = $props();

  const uid = $props.id();
  let shown = $state(false);
  // Aide ouverte d'office s'il n'y a pas de token en arrivant ; ensuite, elle ne bouge que sur un clic.
  let helpOpen = $state(untrack(() => !env && (!form.token || form.tokenDirty)));
  const botId = $derived(botIdFromToken(form.token));
  const go = (url: string) => (e: MouseEvent) => { e.preventDefault(); void openDiscordPage(url); };

  let servers = $state<string[] | null>(null);
  onMount(() => { void invoke<string[]>("get_discord_guild_names").then((n) => { servers = n; }).catch(() => {}); });
  const serverText = $derived(servers === null ? "Pas encore connu" : servers.length ? servers.join(", ") : "Le bot n'est sur aucun serveur");
</script>

<ServicePanel title="Connexion">
  <BotField id="bot-token" label="Token du bot"
    hint={env ? "Champ vide : le token vient de la variable RENCODEX_DISCORD_TOKEN." : shared ? "S'il change, relancez aussi « npm run fusionner » pour le calendrier." : "Enregistré sur ce PC."}
    testKey="token" {diag} canTest={!!form.token.trim() || env} ontest={() => void diag.token()}>
    <Field id="bot-token" mono type={shown ? "text" : "password"} bind:value={form.token} oninput={() => diag.forget()}
      placeholder="Collez le token du bot" autocomplete="off" spellcheck={false} />
    <Button variant="ghost" class="bt-show" onclick={() => (shown = !shown)} aria-pressed={shown} aria-label={shown ? "Masquer le token" : "Afficher le token"}>{shown ? "Masquer" : "Afficher"}</Button>
  </BotField>
  <div class="bt-fixed">
    <ServiceRow label="Serveur" detail={serverText}>
      <Button variant="secondary" disabled={!botId} title={botId ? undefined : "Collez d'abord le token"} onclick={() => { if (botId) void openDiscordPage(inviteUrl(botId)); }}>Inviter le bot</Button>
    </ServiceRow>
  </div>
  <BotChannel kind="cmd" {form} {diag} envToken={env} env={envCmd} />
  <div class="bt-fixed">
    <ServiceRow label="Obtenir un token" detail="Les étapes sur le portail Discord">
      <Button variant="secondary" onclick={() => (helpOpen = !helpOpen)} aria-expanded={helpOpen} aria-controls="{uid}-help">{helpOpen ? "Masquer l'aide" : "Afficher l'aide"}</Button>
    </ServiceRow>
  </div>
  {#if helpOpen}
    <ol class="bt-help" id="{uid}-help">
      <li>Ouvrez le <a href={DISCORD_PORTAL} onclick={go(DISCORD_PORTAL)}>portail développeur Discord</a> et créez une application.</li>
      <li>Dans « Bot », choisissez « Réinitialiser le token », puis copiez-le ici.</li>
      <li>Testez-le, puis invitez le bot sur votre serveur.</li>
    </ol>
  {/if}
</ServicePanel>

<style>
  :global(.btn.bt-show) { min-width: calc(var(--ctl-h-lg) * 2 + var(--sp-4)); }
  .bt-fixed { flex: none; }
  .bt-help {
    margin: 0 0 var(--sp-5); padding: var(--sp-4) var(--sp-5) var(--sp-4) calc(var(--sp-5) + var(--sp-6)); list-style: decimal;
    border-radius: var(--r-ctl); background: var(--color-layer-0); font-size: var(--fs-xs); line-height: 1.6; color: var(--color-text);
  }
  .bt-help a { color: var(--color-accent); text-decoration: underline; text-underline-offset: 2px; }
</style>
