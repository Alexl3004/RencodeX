<!-- BotOverview.svelte — onglet « Vue d'ensemble » : les deux fonctions et leur interrupteur, les derniers messages, l'état des services. -->
<script lang="ts">
  import { Button, Switch } from "#components/base";
  import { DISCORD_NOTIF_IDS, discordNotifKey } from "#lib/stores/app/discordMenuModel";
  import { settingsConfig as cfg, type SavedConfig } from "#lib/stores/app/settingsConfig.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { kindLabel, recentFailures, shortTime, type SentMessage } from "./botHistory";
  import { hourLabel, shownEntries, type CalendarControl } from "./calendarControl.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn, form, calendar, history, onopen }: {
    conn: BotConnection; form: BotConfigForm; calendar: CalendarControl; history: readonly SentMessage[];
    onopen: (tab: "encoding" | "calendar" | "settings") => void;
  } = $props();

  const SHOWN = 5;
  const s = $derived(calendar.state);
  const channel = (id: string) => { const n = form.channelName(id); return n ? `#${n}` : id.trim() ? "Choisi" : "À choisir"; };
  const active = $derived(DISCORD_NOTIF_IDS.filter((id) => cfg.form[discordNotifKey(id) as keyof SavedConfig]).length);
  const limited = $derived(form.restrict && form.ids.length > 0);
  const releases = $derived(shownEntries(s, calendar.draft?.sources).length);
  const at = (ms: number | null | undefined) => (ms ? `À ${shortTime(ms, conn.now)}` : "Pas encore");
  const failures = $derived(recentFailures(history, conn.now) + (conn.lastError ? 1 : 0) + (s?.error || calendar.failure ? 1 : 0));
  const link = $derived(
    conn.status === "connected" ? { text: "Connecté", tone: "ok" }
    : conn.status === "connecting" ? { text: "Connexion…", tone: "" }
    : conn.status === "error" ? { text: "Refusée", tone: "ko" } : { text: "Arrêté", tone: "" });
</script>

<div class="ov">
  <ServicePanel title="Encodage" note="Annonce vos lots et répond à vos commandes">
    {#snippet actions()}
      <Button variant="ghost" onclick={() => onopen("encoding")} aria-label="Régler l'encodage">Régler</Button>
      <Switch checked={!cfg.form.discord_encoding_off} onchange={(on) => { cfg.form.discord_encoding_off = !on; }} label="Encodage sur Discord" />
    {/snippet}
    <dl class="ov-figures">
      <div><dt>messages activés</dt><dd>{active} sur {DISCORD_NOTIF_IDS.length}</dd></div>
      <div><dt>salon</dt><dd title={channel(form.logCh)}>{channel(form.logCh)}</dd></div>
      <div><dt>{limited && form.ids.length === 1 ? "personne autorisée" : limited ? "personnes autorisées" : "peut piloter"}</dt><dd>{limited ? form.ids.length : "Tout le salon"}</dd></div>
    </dl>
  </ServicePanel>

  {#if calendar.linked}
    <ServicePanel title="Calendrier des sorties" note="Publie les sorties du jour, même PC éteint">
      {#snippet actions()}
        <Button variant="ghost" onclick={() => onopen("calendar")} aria-label="Régler le calendrier">Régler</Button>
        <Switch checked={!!calendar.draft && !calendar.draft.paused} disabled={!calendar.draft} onchange={(on) => { if (calendar.draft) calendar.draft.paused = !on; }} label="Calendrier sur Discord" />
      {/snippet}
      <dl class="ov-figures">
        <div><dt>sortie{releases > 1 ? "s" : ""} aujourd'hui</dt><dd>{s?.today ? releases : "—"}</dd></div>
        <div><dt>salon</dt><dd title={channel(calendar.draft?.channel ?? "")}>{calendar.draft ? channel(calendar.draft.channel) : "—"}</dd></div>
        <div><dt>prochain envoi</dt><dd>{!calendar.draft ? "—" : calendar.draft.paused ? "En pause" : hourLabel(calendar.draft.hour)}</dd></div>
      </dl>
    </ServicePanel>
  {/if}

  <ServicePanel title="Derniers messages envoyés">
    {#each history.slice(0, SHOWN) as m, i (`${m.at}-${m.kind}-${i}`)}
      <ServiceRow time={shortTime(m.at, conn.now)} label={kindLabel(m.kind)} detail={m.error ? `Non envoyé : ${m.error}` : m.text} tone={m.error ? "error" : undefined}>
        <span class="ov-side">{form.channelName(m.channel) ? `#${form.channelName(m.channel)}` : ""}</span>
      </ServiceRow>
    {:else}
      <p class="ov-empty">Aucun message pour l'instant. Les prochains envois apparaîtront ici.</p>
    {/each}
  </ServicePanel>

  <ServicePanel title="État des services">
    {#snippet actions()}<Button variant="ghost" onclick={() => onopen("settings")}>Voir le journal</Button>{/snippet}
    <ServiceRow label="Connexion à Discord" detail={conn.status === "connected" && conn.uptimeStr !== "—" ? `Depuis ${conn.uptimeStr}` : "Aucune connexion"}>
      <span class={["ov-side", link.tone]}>{link.text}</span>
    </ServiceRow>
    {#if calendar.linked}
      <ServiceRow label="Relais des commandes" detail="Transmet les commandes Discord à ce PC">
        <span class={["ov-side", s && (s.relay ? "ok" : "warn")]}>{!s ? "—" : s.relay ? "Connecté" : "Non connecté"}</span>
      </ServiceRow>
      <ServiceRow label="Lecture des séries et films" detail={s?.error ?? at(s?.updatedAt)} tone={s?.error ? "error" : undefined}>
        <span class={["ov-side", s?.error ? "ko" : s?.updatedAt && "ok"]}>{!s ? "—" : s.error ? "Erreur" : s.updatedAt ? "Réussie" : "En attente"}</span>
      </ServiceRow>
      <ServiceRow label="Envoi des animes" detail={s?.animeAt ? `${at(s.animeAt)}, par ce PC` : "Par ce PC, application ouverte"}>
        <span class={["ov-side", s?.animeAt && "ok"]}>{!s ? "—" : s.animeAt ? "Réussi" : "En attente"}</span>
      </ServiceRow>
    {/if}
    <ServiceRow label="Erreurs récentes" detail="Sur les 7 derniers jours">
      <span class={["ov-side", failures > 0 && "ko"]}>{failures === 0 ? "Aucune" : `${failures} erreur${failures > 1 ? "s" : ""}`}</span>
    </ServiceRow>
  </ServicePanel>
</div>

<style>
  .ov { flex: 1 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto 1fr; gap: var(--sp-6); }
  /* PC non relié : pas de calendrier, l'encodage prend toute la première rangée. */
  .ov:not(:has(> :global(:nth-child(4)))) > :global(:first-child) { grid-column: 1 / -1; }
  .ov-figures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-6); margin: var(--sp-4) 0 0; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .ov-figures div { display: flex; flex-direction: column-reverse; min-width: 0; }
  .ov-figures dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ov-figures dd { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.35; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .ov-side { flex: none; font-size: var(--fs-sm); color: var(--color-subtext); }
  .ov-side.ok { color: var(--color-success); }
  .ov-side.warn { color: var(--color-warning); }
  .ov-side.ko { color: var(--color-danger); }
  .ov-empty { margin: 0; padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-subtext); }
  @container win (max-width: 660px) {
    .ov { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; }
  }
</style>
