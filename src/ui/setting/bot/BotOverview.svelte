<!-- BotOverview.svelte — onglet « Vue d'ensemble » : ce que le bot publie (encodages, sorties, commandes), les derniers messages, l'état des services. -->
<script lang="ts">
  import { Button, Switch } from "#components/base";
  import { DISCORD_NOTIF_IDS, discordNotifKey } from "#lib/stores/app/discordMenuModel";
  import { settingsConfig as cfg, type SavedConfig } from "#lib/stores/app/settingsConfig.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { kindLabel, recentFailures, shortTime, type SentMessage } from "./botHistory";
  import { hourLabel, shownEntries, type CalendarControl } from "./calendarControl.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn, form, calendar, history, onopen }: {
    conn: BotConnection; form: BotConfigForm; calendar: CalendarControl; history: readonly SentMessage[];
    onopen: (tab: "encoding" | "calendar" | "settings" | "journal") => void;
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

{#snippet fact(title: string, lines: string[], tab: "encoding" | "calendar" | "settings", what: string, on: boolean | null, disabled: boolean, set?: (on: boolean) => void)}
  <div class="ov-fact">
    <span class="ov-text"><b>{title}</b>{#each lines as line, i (i)}<small>{line}</small>{/each}</span>
    <Button variant="ghost" onclick={() => onopen(tab)} aria-label="Régler {what}">Régler</Button>
    {#if set}<Switch checked={!!on} {disabled} onchange={set} label="{title} sur Discord" />{/if}
  </div>
{/snippet}

<ServiceGrid cols="stack">
  <ServicePanel title="Ce que le bot publie">
    <div class={["ov-facts", !calendar.linked && "ov-facts--two"]}>
      {@render fact("Vos encodages", [`${active} messages sur ${DISCORD_NOTIF_IDS.length}`, `Salon : ${channel(form.logCh)}`], "encoding", "les encodages",
        !cfg.form.discord_encoding_off, false, (on) => { cfg.form.discord_encoding_off = !on; })}
      {#if calendar.linked}
        {@render fact("Les sorties du jour", [
          !calendar.draft ? "Lecture du calendrier…" : calendar.draft.paused ? "En pause" : `À ${hourLabel(calendar.draft.hour)}, même PC éteint${s?.today ? `. ${releases} aujourd'hui` : ""}`,
          `Salon : ${calendar.draft ? channel(calendar.draft.channel) : "—"}`,
        ], "calendar", "le calendrier", !!calendar.draft && !calendar.draft.paused, !calendar.draft, (on) => { if (calendar.draft) calendar.draft.paused = !on; })}
      {/if}
      {@render fact("Vos commandes", [limited ? `Pour ${form.ids.length} personne${form.ids.length > 1 ? "s" : ""}` : "Pour tout le salon", `Salon : ${channel(form.cmd)}`], "settings", "les commandes", null, false)}
    </div>
  </ServicePanel>

  <ServiceGrid>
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
    {#snippet actions()}<Button variant="ghost" onclick={() => onopen("journal")}>Voir le journal</Button>{/snippet}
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
  </ServiceGrid>
</ServiceGrid>

<style>
  .ov-facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-6); margin-top: var(--sp-4); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .ov-facts--two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ov-fact { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .ov-fact + .ov-fact { padding-left: var(--sp-6); border-left: 1px solid var(--color-border); }
  .ov-text { flex: 1 1 0; min-width: 0; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .ov-text b { display: block; font-weight: 600; }
  .ov-text small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ov-side { flex: none; font-size: var(--fs-sm); color: var(--color-subtext); }
  .ov-side.ok { color: var(--color-success); }
  .ov-side.warn { color: var(--color-warning); }
  .ov-side.ko { color: var(--color-danger); }
  .ov-empty { margin: 0; padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-subtext); }
  @container win (max-width: 980px) {
    .ov-facts { grid-template-columns: minmax(0, 1fr); }
    .ov-fact + .ov-fact { padding-left: 0; border-left: 0; }
  }
</style>
