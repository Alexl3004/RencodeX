<!--
  BotCalendar.svelte — onglet « Calendrier » : ce que le Worker publie sur Discord (salon, heure, sources), les alertes de « Ma liste », et l'aperçu du
  message du jour avec ses commandes. Les réglages partent à l'enregistrement de la page.
-->
<script lang="ts">
  import { Button, Field, Select, Switch } from "#components/base";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { channelIdFrom, isSnowflake } from "./botHelpers";
  import { shortTime } from "./botHistory";
  import { HOUR_OPTIONS, shownEntries, type CalendarControl, type CalendarSourceId } from "./calendarControl.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";

  import { releases } from "#lib/stores/app/releases.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";

  const LIST = [
    { id: "release", label: "Prévenir à chaque sortie de ma liste", detail: "Une seule fois par épisode ou film" },
    { id: "postpone", label: "Prévenir d'un report", detail: "Date ou heure modifiée" },
  ] as const;
  const openList = () => { releases.showList(); void windows.open({ id: "releases" }); };

  let { calendar, form, botName, now }: { calendar: CalendarControl; form: BotConfigForm; botName: string; now: number } = $props();

  const SOURCES: { id: CalendarSourceId; label: string; title: string }[] = [
    { id: "anime", label: "Animes", title: "AniList, envoyés par ce PC" },
    { id: "series", label: "Séries", title: "TMDB" },
    { id: "movies", label: "Films", title: "TMDB" },
  ];
  const s = $derived(calendar.state);
  const draft = $derived(calendar.draft);
  const off = $derived(!draft || calendar.busy !== null);
  const name = $derived(draft ? form.channelName(draft.channel) : undefined);
  const entries = $derived(shownEntries(s, draft?.sources));
  const LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const intro = $derived(entries.length === 0 ? "Aucune sortie annoncée aujourd'hui." : entries.length === 1 ? "1 sortie au programme aujourd'hui." : `${entries.length} sorties au programme aujourd'hui.`);
  const problem = $derived(calendar.failure ?? s?.error ?? null);
  const note = $derived(
    calendar.outdated ? "Le calendrier en ligne doit être mis à jour pour utiliser ces réglages."
    : problem ? problem
    : calendar.tested ? "Message d'essai envoyé."
    : draft && !isSnowflake(draft.channel) ? "Ce n'est pas un salon. Copiez son lien depuis Discord."
    : "Le bot doit pouvoir y écrire.");
</script>

<ServiceGrid>
  <ServicePanel title="Envoi" note="Publié même quand ce PC est éteint">
    {#snippet actions()}
      <Switch checked={!!draft && !draft.paused} disabled={!draft} onchange={(on) => { if (calendar.draft) calendar.draft.paused = !on; }} label="Calendrier sur Discord" />
    {/snippet}
    <div class="cal-field">
      <label for="cal-channel">Salon{#if name}<span>#{name}</span>{/if}</label>
      <div class="cal-line">
        <Field id="cal-channel" mono disabled={!draft} placeholder="Lien ou identifiant du salon" autocomplete="off"
          bind:value={() => draft?.channel ?? "", (v) => { if (calendar.draft) { calendar.draft.channel = channelIdFrom(String(v)); calendar.tested = false; } }} />
        <Button variant="secondary" onclick={calendar.test} busy={calendar.busy === "test"} disabled={(off && calendar.busy !== "test") || !isSnowflake(draft?.channel ?? "")}
          aria-label="Tester le salon du calendrier">Tester</Button>
      </div>
      <small class={[problem || (draft && !isSnowflake(draft.channel)) ? "ko" : calendar.outdated ? "warn" : calendar.tested && "ok"]} role="status">{note}</small>
    </div>
    <ServiceRow label="Heure d'envoi" detail="Puis tenu à jour toute la journée">
      <span class="cal-hour"><Select options={HOUR_OPTIONS} value={draft?.hour ?? 0} disabled={!draft} onchange={(hour) => { if (calendar.draft) calendar.draft.hour = hour; }} aria-label="Heure d'envoi du message du jour" /></span>
    </ServiceRow>
    <ServiceRow label="Contenu">
      <span class="cal-src">{#each SOURCES as source (source.id)}<label title={source.title}><input type="checkbox" checked={draft?.sources[source.id] ?? true} disabled={!draft}
        onchange={(e) => { if (calendar.draft) calendar.draft.sources[source.id] = e.currentTarget.checked; }} />{source.label}</label>{/each}</span>
    </ServiceRow>
    <ServiceRow label="Récap de la semaine" detail="Le lundi, à l'heure d'envoi">
      <Switch checked={draft?.list.weekly ?? false} disabled={!draft || draft.paused} onchange={(on) => { if (calendar.draft) calendar.draft.list.weekly = on; }} label="Récap de la semaine" />
    </ServiceRow>
    <ServiceRow label="Ma liste" detail="{releases.followed.length} titre{releases.followed.length > 1 ? 's' : ''} suivi{releases.followed.length > 1 ? 's' : ''}">
      <Button variant="secondary" onclick={openList} aria-label="Ouvrir Ma liste dans le calendrier">Ouvrir</Button>
    </ServiceRow>
    {#each LIST as option (option.id)}
      <ServiceRow label={option.label} detail={option.detail}>
        <Switch checked={draft?.list[option.id] ?? false} disabled={!draft || draft.paused} onchange={(on) => { if (calendar.draft) calendar.draft.list[option.id] = on; }} label={option.label} />
      </ServiceRow>
    {/each}
    <ServiceRow label="Me mentionner" detail={calendar.mentionUser ? "La personne choisie dans Encodage" : "Choisissez d'abord la personne dans Encodage"}>
      <Switch checked={(draft?.list.mention ?? false) && !!calendar.mentionUser} disabled={!draft || draft.paused || !calendar.mentionUser}
        onchange={(on) => { if (calendar.draft) calendar.draft.list.mention = on; }} label="Me mentionner" />
    </ServiceRow>
  </ServicePanel>

  <ServicePanel title="Aperçu" note="Le message d'aujourd'hui">
    {#snippet actions()}<small>{s?.publishedAt ? `Mis à jour à ${shortTime(s.publishedAt, now)}` : ""}</small>{/snippet}
    <div class="cal-msg">
      {#if s?.today && s.day}
        <b>{botName}</b>
        <div class="cal-embed">
          <p><b>{LONG.format(Date.parse(s.day))}</b></p>
          <p>{intro}</p>
          {#each entries as e (`${e.id}-${e.detail}`)}
            <p><b>{e.title}</b><br /><small>{[e.detail + (e.ts ? ` à ${TIME.format(e.ts * 1000)}` : ""), e.platforms.join(", ")].filter(Boolean).join(", ")}</small></p>
          {/each}
        </div>
        <span class="cal-more" aria-hidden="true">Voir 5 semaines</span>
      {:else}
        <small>{calendar.busy === "load" ? "Lecture du calendrier…" : "Aperçu indisponible."}</small>
      {/if}
    </div>
    <ServiceFoot>
      <Button variant="secondary" onclick={calendar.refresh} busy={calendar.busy === "refresh"} disabled={!s || (calendar.busy !== null && calendar.busy !== "refresh")}
        title="Relit les séries et les films, puis met à jour le message du jour">Actualiser</Button>
      <Button variant="secondary" onclick={calendar.republish} busy={calendar.busy === "republish"} disabled={!s || (calendar.busy !== null && calendar.busy !== "republish")}
        title="Envoie un nouveau message du jour et supprime l'ancien">Republier</Button>
      <Button variant="secondary" onclick={calendar.test} busy={calendar.busy === "test"} disabled={(off && calendar.busy !== "test") || !isSnowflake(draft?.channel ?? "")}
        title="Envoie un court message d'essai dans le salon">Envoyer un test</Button>
      {#if calendar.failure && !s}<Button variant="secondary" onclick={calendar.load} busy={calendar.busy === "load"}>Réessayer</Button>{/if}
    </ServiceFoot>
  </ServicePanel>
</ServiceGrid>

<style>
  .cal-field { padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); display: grid; gap: var(--sp-3); }
  .cal-field label { font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .cal-field label span { margin-left: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .cal-hour { flex: none; width: calc(var(--ctl-h-lg) * 2.5); }
  .cal-src { flex: none; display: flex; gap: var(--sp-6); }
  .cal-src label { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); }
  .cal-line { display: flex; gap: var(--sp-4); }
  .cal-line :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
  small { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
  small.ok { color: var(--color-success); }
  small.warn { color: var(--color-warning); }
  small.ko { color: var(--color-danger); }
  .cal-msg {
    flex: 1 1 calc(var(--ctl-h-lg) * 5); min-height: calc(var(--ctl-h-lg) * 5); overflow-y: auto; margin: var(--sp-4) 0 var(--sp-5); padding: var(--sp-6);
    border-radius: var(--r-card); background: var(--color-layer-0); font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text);
  }
  .cal-embed { margin-top: var(--sp-4); padding: var(--sp-5) var(--sp-6); border: 1px solid var(--color-border); border-left: 3px solid var(--color-control-stroke); border-radius: var(--r-ctl); background: var(--color-layer-3); }
  .cal-embed p { margin: 0 0 var(--sp-4); }
  .cal-embed p:last-child { margin: 0; }
  .cal-more { display: inline-block; margin-top: var(--sp-4); padding: var(--sp-3) var(--sp-5); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); font-weight: 500; }
</style>
