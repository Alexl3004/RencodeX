<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { Wifi, WifiOff, Bot, Clock, RefreshCw, Square, Play, AlertTriangle, Copy } from "@lucide/svelte";
  import { statusLabel, statusColor, canStartBot, formatAgo } from "./botModel";
  import { Button } from "#components/base";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn, token, cmdChannel }: {
    conn: BotConnection;
    token: string;
    cmdChannel: string;
  } = $props();

  const status = $derived(conn.status);
</script>

<div class="status-card" style="--status-color: {statusColor(status)}">
  <div class="status-icon">
    {#if status === "connected"}
      <Wifi class="w-5 h-5" />
    {:else if status === "connecting"}
      <Loader variant="dots" size={28} speed={1.3} color="var(--color-accent)" />
    {:else if status === "error"}
      <AlertTriangle class="w-5 h-5" />
    {:else}
      <WifiOff class="w-5 h-5" />
    {/if}
  </div>

  <div class="status-body" aria-live="polite">
    <div class="status-label">
      {statusLabel(status)}
      {#if conn.botStopped && status !== "connected"}
        <span class="stopped-badge">Arrêté</span>
      {/if}
    </div>
    {#if conn.botName}
      <div class="status-name">
        <Bot class="ico-sm" aria-hidden="true" />
        {conn.botName}
      </div>
    {/if}
    <!-- Dernier évènement, sauf la connexion elle-même quand le bot est connecté : la durée de connexion (à droite) le dit déjà. -->
    {#if conn.lastEvent && !(status === "connected" && conn.connectedSince && conn.lastEvent.kind === "success")}
      <div class="status-event" title={new Date(conn.lastEvent.at).toLocaleString("fr-FR")}>
        {conn.lastEvent.msg} {formatAgo(conn.lastEvent.at, conn.now)}
      </div>
    {/if}
    {#if conn.lastError}
      <div class="status-error-row">
        <div class="status-error" title={conn.lastError}>{conn.lastError}</div>
        <Button variant="ghost" size="sm" onclick={() => conn.copyError()} title="Copier le message d'erreur">
          <Copy class="ico" aria-hidden="true" /> Copier l'erreur
        </Button>
      </div>
    {/if}
    {#if conn.reconnectCount > 0}
      <div class="reconnect-count">
        <RefreshCw class="w-2.5 h-2.5" />
        {conn.reconnectCount} reconnexion{conn.reconnectCount > 1 ? "s" : ""}
      </div>
    {/if}
  </div>

  {#if status === "connected" && conn.connectedSince}
    <div class="uptime-badge">
      <Clock class="ico-sm" />
      <span>{conn.uptimeStr}</span>
    </div>
  {/if}

  <div class="bot-actions">
    {#if status === "connected" || status === "connecting"}
      <Button
        variant="danger"
        size="sm"
        onclick={() => conn.stop()}
        disabled={conn.stopping}
        aria-label="Arrêter le bot"
        title="Arrêter le bot (supervision + connexion)"
      >
        <Square class="ico" aria-hidden="true" />
        {#if conn.stopping}
          <Loader size={10} stroke={1.5} color="currentColor" />
        {:else}
          Arrêter
        {/if}
      </Button>
      <Button
        size="sm"
        onclick={() => conn.restart()}
        disabled={conn.restarting || !token}
        aria-label="Redémarrer le bot"
        title="Redémarrer le bot"
      >
        <RefreshCw class="ico" aria-hidden="true" />
        {#if conn.restarting}
          <Loader size={10} stroke={1.5} color="currentColor" />
        {:else}
          Redémarrer
        {/if}
      </Button>
    {:else}
      <Button
        variant="primary"
        size="sm"
        onclick={() => conn.start()}
        disabled={conn.starting || !canStartBot(token, cmdChannel)}
        aria-label="Démarrer le bot"
        title={!canStartBot(token, cmdChannel) ? "Token ou salon manquant" : "Démarrer le bot"}
      >
        <Play class="ico" aria-hidden="true" />
        {#if conn.starting}
          <Loader size={10} stroke={1.5} color="currentColor" />
        {:else}
          Démarrer
        {/if}
      </Button>
    {/if}
  </div>
</div>

<style>
  /* Bande d'état en tête de la page Bot Discord (sous la barre de titre) : pas de carte, un filet sous la bande. */
  .status-card {
    display: flex; align-items: center; gap: var(--sp-5);
    padding: var(--sp-4) var(--sp-6);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .status-icon { flex-shrink: 0; display: flex; align-items: center; color: var(--status-color); }
  .status-body { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--sp-4); row-gap: var(--sp-1); }
  .status-label { font-size: var(--fs-sm); font-weight: 600; color: var(--status-color); }
  .status-name { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--color-text); }
  .status-event { font-size: var(--fs-xs); color: var(--color-subtext); }
  .status-error-row { flex-basis: 100%; display: flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .status-error { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-danger); }
  .stopped-badge { margin-left: var(--sp-4); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .reconnect-count { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .uptime-badge { flex-shrink: 0; display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .bot-actions { flex-shrink: 0; display: flex; gap: var(--sp-3); }
</style>
