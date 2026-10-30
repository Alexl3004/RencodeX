<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { Wifi, WifiOff, Bot, Clock, RefreshCw, Square, Play, AlertTriangle, Copy } from "@lucide/svelte";
  import { statusLabel, statusColor, canStartBot, formatAgo } from "./botModel";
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
        <Bot class="w-3 h-3" aria-hidden="true" />
        {conn.botName}
      </div>
    {/if}
    {#if conn.lastEvent}
      <div class="status-event" title={new Date(conn.lastEvent.at).toLocaleString("fr-FR")}>
        {conn.lastEvent.msg} {formatAgo(conn.lastEvent.at, conn.now)}
      </div>
    {/if}
    {#if conn.lastError}
      <div class="status-error-row">
        <div class="status-error" title={conn.lastError}>{conn.lastError}</div>
        <button type="button" class="status-copy" onclick={() => conn.copyError()} title="Copier le message d'erreur">
          <Copy class="w-3 h-3" /> Copier l'erreur
        </button>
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
      <Clock class="w-3 h-3" />
      <span>{conn.uptimeStr}</span>
    </div>
  {/if}

  <div class="bot-actions">
    {#if status === "connected" || status === "connecting"}
      <button
        onclick={() => conn.stop()}
        disabled={conn.stopping}
        class="restart-btn restart-btn--danger"
        aria-label="Arrêter le bot"
        title="Arrêter le bot (supervision + connexion)"
      >
        <Square class="w-3.5 h-3.5" />
        {#if conn.stopping}
          <Loader size={10} stroke={1.5} color="currentColor" />
        {:else}
          Arrêter
        {/if}
      </button>
      <button
        onclick={() => conn.restart()}
        disabled={conn.restarting || !token}
        class="restart-btn"
        aria-label="Redémarrer le bot"
        title="Redémarrer le bot"
      >
        <RefreshCw class="w-3.5 h-3.5 {conn.restarting ? 'animate-spin' : ''}" />
        {#if conn.restarting}
          <Loader size={10} stroke={1.5} color="currentColor" />
        {:else}
          Redémarrer
        {/if}
      </button>
    {:else}
      <button
        onclick={() => conn.start()}
        disabled={conn.starting || !canStartBot(token, cmdChannel)}
        class="restart-btn restart-btn--start"
        aria-label="Démarrer le bot"
        title={!canStartBot(token, cmdChannel) ? "Token ou salon manquant" : "Démarrer le bot"}
      >
        <Play class="w-3.5 h-3.5 {conn.starting ? 'animate-pulse' : ''}" />
        {#if conn.starting}
          <Loader size={10} stroke={1.5} color="currentColor" />
        {:else}
          Démarrer
        {/if}
      </button>
    {/if}
  </div>
</div>
