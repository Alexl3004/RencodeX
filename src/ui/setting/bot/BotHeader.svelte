<!-- BotHeader.svelte — tête de la page Bot Discord : le bot tourne-t-il, sinon pourquoi et que faire ; démarrer, arrêter, redémarrer. -->
<script lang="ts">
  import { Button } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import { statusColor, formatAgo } from "./botModel";
  import { explainBotError, kindLabel, type SentMessage } from "./botHistory";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn, missing, last, calendarOn, onfixtoken }: {
    conn: BotConnection;
    /** Ce qui manque pour démarrer (« Il manque le token ») ; `null` = rien. */
    missing: string | null;
    /** Dernier message envoyé. */
    last: SentMessage | undefined;
    /** Le calendrier est publié en ligne : il continue bot arrêté. */
    calendarOn: boolean;
    onfixtoken: () => void;
  } = $props();

  const status = $derived(conn.status);
  const live = $derived(status === "connected" || status === "connecting");
  const name = $derived(conn.botName ?? "Le bot");
  const title = $derived(
    status === "connected" ? `${name} est en ligne`
    : status === "connecting" ? "Connexion à Discord…"
    : status === "error" ? "Le bot n'arrive pas à se connecter"
    : "Le bot est arrêté",
  );
  const activity = $derived(
    last ? `Dernière activité : ${kindLabel(last.kind).toLowerCase()}, ${formatAgo(last.at, conn.now)}`
    : conn.lastEvent ? `${conn.lastEvent.msg} ${formatAgo(conn.lastEvent.at, conn.now)}` : "",
  );
  const detail = $derived.by(() => {
    const n = conn.reconnectCount;
    if (status === "connected") {
      const since = conn.uptimeStr && conn.uptimeStr !== "—" ? `Depuis ${conn.uptimeStr}` : "À l'instant";
      return [n > 0 ? `${since}, ${n} reconnexion${n > 1 ? "s" : ""}` : since, activity].filter(Boolean).join(". ");
    }
    if (status !== "disconnected") return activity;
    if (missing) return `${missing} pour démarrer.`;
    return calendarOn ? "Le calendrier reste publié. Les commandes d'encodage ne répondent pas." : "Les commandes d'encodage ne répondent pas.";
  });
  const problem = $derived(conn.lastError ? explainBotError(conn.lastError) : null);
</script>

<ServiceHeader {title} {detail} color={statusColor(status)} alert={problem && { title: problem.title, text: problem.advice, tone: "danger" }}>
  {#snippet mark()}{(conn.botName ?? "R").charAt(0).toUpperCase()}{/snippet}
  {#snippet actions()}
    {#if live}
      <Button variant="secondary" onclick={() => conn.restart()} busy={conn.restarting} disabled={!conn.hasToken}>Redémarrer</Button>
      <Button variant="danger" onclick={() => conn.stop()} busy={conn.stopping}>Arrêter</Button>
    {:else}
      <Button variant="primary" onclick={() => conn.start()} busy={conn.starting} disabled={!conn.canStart} title={missing ?? undefined}>Démarrer</Button>
    {/if}
  {/snippet}
  {#snippet alertActions()}
    {#if problem?.token}<Button variant="secondary" size="sm" onclick={onfixtoken}>Changer le token</Button>{/if}
    <Button variant="ghost" size="sm" onclick={() => conn.copyError()}>Copier l'erreur</Button>
  {/snippet}
</ServiceHeader>
