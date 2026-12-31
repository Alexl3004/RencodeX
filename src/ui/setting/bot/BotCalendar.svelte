<!--
  BotCalendar.svelte — outil « Calendrier des sorties » de la page Bot Discord : état du calendrier que le Worker publie sur
  Discord, et ses commandes (actualiser, republier, mettre en pause). Les lignes sont toujours là : rien ne bouge.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import type { CalendarControl } from "./calendarControl.svelte";

  let { calendar }: { calendar: CalendarControl } = $props();

  const s = $derived(calendar.state);
  const FORMAT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const when = (ms: number | null | undefined) => (ms ? FORMAT.format(ms) : "—");
  const problem = $derived(calendar.failure ?? s?.error ?? null);
  const off = $derived(!s || calendar.busy !== null);
</script>

<div class="cal-head">
  <p>Le message du jour est publié en ligne, même PC éteint. Les animes viennent de cette application.</p>
  <Button variant="secondary" onclick={calendar.refresh} busy={calendar.busy === "refresh"} disabled={off && calendar.busy !== "refresh"}
    title="Relit les séries et les films, puis met à jour le message du jour">Actualiser</Button>
  <Button variant="secondary" onclick={calendar.republish} busy={calendar.busy === "republish"} disabled={off && calendar.busy !== "republish"}
    title="Envoie un nouveau message du jour et supprime l'ancien">Republier</Button>
  <Button variant="ghost" onclick={calendar.togglePause} busy={calendar.busy === "pause" || calendar.busy === "resume"}
    disabled={off && calendar.busy !== "pause" && calendar.busy !== "resume"}
    title={s?.paused ? "Publie de nouveau le message du jour" : "Le dernier message reste sur Discord, sans être mis à jour"}>{s?.paused ? "Reprendre" : "Mettre en pause"}</Button>
</div>

<dl class="cal-rows">
  <dt>Publication</dt><dd class:warn={s?.paused}>{!s ? "—" : s.paused ? "En pause" : "Active"}</dd>
  <dt>Message du jour modifié</dt><dd>{when(s?.publishedAt)}</dd>
  <dt>Séries et films lus</dt><dd>{when(s?.updatedAt)}</dd>
  <dt>Bot utilisé</dt><dd>{!s ? "—" : s.sameBot ? "Celui de l'application" : "Un bot séparé"}</dd>
  <dt>Relais</dt><dd title="Transmet les commandes d'encodage à l'application quand un seul bot sert à tout">{!s ? "—" : s.relay ? "Connecté" : "Non connecté : démarrez le bot de l'application"}</dd>
  <dt>Dernier problème</dt><dd class:error={!!problem} role="status">{problem ?? "Aucun"}</dd>
</dl>
{#if calendar.failure && !s}<div><Button variant="secondary" onclick={calendar.load} busy={calendar.busy === "load"}>Réessayer</Button></div>{/if}

<style>
  .cal-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .cal-head p { flex: 1 1 260px; min-width: 0; margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .cal-rows { display: grid; grid-template-columns: max-content minmax(0, 1fr); margin: 0; font-size: var(--fs-body); }
  .cal-rows dt, .cal-rows dd { margin: 0; padding: var(--sp-4) 0; border-top: 1px solid var(--color-border); }
  .cal-rows dt { padding-right: var(--sp-7); color: var(--color-subtext); }
  .cal-rows dd { color: var(--color-text); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .cal-rows .warn { color: var(--color-warning); }
  .cal-rows .error { color: var(--color-danger); }
</style>
