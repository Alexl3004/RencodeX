<!-- OpenSubtitlesTab.svelte — Paramètres › OpenSubtitles : deux panneaux sur toute la fenêtre, compte et langues demandées.
     Enregistrement explicite (barre du pied, voir SettingsOpenSubtitlesWindow) : les champs sont un brouillon
     (`openSubtitlesSettings.draft`). Les secrets enregistrés ne sont jamais affichés ni relus ici : un champ vide =
     inchangé (le placeholder le rappelle). « Révéler » ne montre que ce qui vient d'être saisi. -->
<script lang="ts">
  import { ask } from "@tauri-apps/plugin-dialog";
  import { ChevronDown, ChevronUp } from "@lucide/svelte";
  import { Button, Field } from "#components/base";
  import OpenSubtitlesAttribution from "./OpenSubtitlesAttribution.svelte";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { OS_FIELD_IDS, SECRET_MASK, languageEntries, resetIn } from "#lib/stores/prefs/opensubtitlesModel";

  let showKey = $state(false);
  let showPass = $state(false);

  // Une langue hors liste reste affichée tant que son retrait n'est pas enregistré : la liste ne bouge pas.
  const entries = $derived(languageEntries([...new Set([...os.saved.languages, ...os.draft.languages])]));
  const ranked = $derived(os.draft.languages);
  const reset = $derived(resetIn(os.quota?.reset_at ?? null, Date.now()));

  async function clearCredentials() {
    const ok = await ask("Supprimer la clé API, l'identifiant et le mot de passe OpenSubtitles enregistrés ?", {
      title: "Supprimer les identifiants",
      kind: "warning",
      okLabel: "Supprimer",
      cancelLabel: "Annuler",
    });
    if (ok) await os.clearCredentials();
  }
</script>

{#snippet secret(shown: boolean, empty: boolean, what: string, toggle: () => void)}
  <Button variant="ghost" class="ost-show" disabled={empty} aria-label="{shown ? 'Masquer' : 'Révéler'} {what}" onclick={toggle}>{shown ? "Masquer" : "Révéler"}</Button>
{/snippet}

<ServiceGrid>
  <ServicePanel title="Compte" note="Gratuit, sur opensubtitles.com. Un champ vide garde la valeur enregistrée, chiffrée sur ce PC">
    <ServiceRow label="Clé API" detail={os.hasApiKey ? "Enregistrée" : "À ajouter"} tone={os.loaded && os.draft.enabled && !os.hasApiKey ? "warn" : undefined}>
      <span class="ost-in"><Field id={OS_FIELD_IDS.key} type={showKey ? "text" : "password"} mono autocomplete="off" spellcheck={false} disabled={!os.loaded} aria-label="Clé API OpenSubtitles"
        placeholder={os.hasApiKey ? SECRET_MASK : "Collez votre clé"} value={os.draft.apiKey} oninput={(e: Event) => os.setApiKey((e.currentTarget as HTMLInputElement).value)} /></span>
      {@render secret(showKey, os.draft.apiKey === "", "la clé", () => (showKey = !showKey))}
    </ServiceRow>
    <ServiceRow label="Identifiant" detail="Celui de opensubtitles.com">
      <span class="ost-in"><Field id={OS_FIELD_IDS.user} autocomplete="off" spellcheck={false} disabled={!os.loaded} aria-label="Identifiant OpenSubtitles" placeholder="Identifiant" value={os.draft.username}
        oninput={(e: Event) => os.setUsername((e.currentTarget as HTMLInputElement).value)} /></span>
      <span class="ost-gap"></span>
    </ServiceRow>
    <ServiceRow label="Mot de passe" detail={os.hasPassword ? "Enregistré" : "À ajouter"} tone={os.loaded && os.draft.enabled && !os.hasPassword ? "warn" : undefined}>
      <span class="ost-in"><Field id={OS_FIELD_IDS.pass} type={showPass ? "text" : "password"} autocomplete="new-password" spellcheck={false} disabled={!os.loaded} aria-label="Mot de passe OpenSubtitles"
        placeholder={os.hasPassword ? SECRET_MASK : "Mot de passe"} value={os.draft.password} oninput={(e: Event) => os.setPassword((e.currentTarget as HTMLInputElement).value)} /></span>
      {@render secret(showPass, os.draft.password === "", "le mot de passe", () => (showPass = !showPass))}
    </ServiceRow>
    <ServiceRow label="Téléchargements restants" detail={os.quotaError ?? "Aujourd'hui. Chaque téléchargement compte, même en échec. Chercher ne compte pas"} tone={os.quotaError ? "error" : undefined} wrap>
      <b>{os.quota?.remaining ?? "—"}</b>
      <Button variant="ghost" busy={os.quotaLoading} disabled={!os.configured} onclick={() => os.refreshQuota()}>Actualiser</Button>
    </ServiceRow>
    <ServiceRow label="Remise à zéro"><span class="ost-side">{reset ?? (os.quota ? "Connue une fois épuisé" : "Pas encore connue")}</span></ServiceRow>
    <ServiceFoot><Button variant="danger" disabled={os.saving || (!os.hasApiKey && !os.hasPassword && os.saved.username === "")} onclick={clearCredentials}>Supprimer les identifiants…</Button></ServiceFoot>
  </ServicePanel>

  <ServicePanel title="Langues demandées" note="Seules ces langues sont demandées, dans l'ordre de préférence">
    {#snippet actions()}<span class="ost-side">{ranked.length === 0 ? "Toutes" : `${ranked.length} choisie${ranked.length > 1 ? "s" : ""}`}</span>{/snippet}
    <ul>
      {#each entries as l (l.code)}
        {@const rank = ranked.indexOf(l.code)}
        <li>
          <label><input type="checkbox" checked={rank >= 0} disabled={!os.loaded} onchange={() => os.toggleLanguage(l.code)} /><span>{l.label}</span></label>
          <span class="ost-rank">{rank < 0 ? "" : rank === 0 ? "1er choix" : `${rank + 1}e choix`}</span>
          <Button variant="ghost" size="sm" aria-label="Monter {l.label}" disabled={rank <= 0} onclick={() => os.moveLanguage(l.code, -1)}><ChevronUp class="ico" /></Button>
          <Button variant="ghost" size="sm" aria-label="Descendre {l.label}" disabled={rank < 0 || rank === ranked.length - 1} onclick={() => os.moveLanguage(l.code, 1)}><ChevronDown class="ico" /></Button>
        </li>
      {/each}
    </ul>
    <ServiceFoot><OpenSubtitlesAttribution inline /></ServiceFoot>
  </ServicePanel>
</ServiceGrid>

<style>
  b { font-weight: 600; font-variant-numeric: tabular-nums; }
  .ost-side { flex: none; font-size: var(--fs-sm); color: var(--color-subtext); }
  .ost-in { flex: 0 1 calc(var(--ctl-h-lg) * 6); min-width: 0; }
  .ost-in :global(.ctl-input) { width: 100%; }
  /* Même largeur que le bouton « Révéler » : les trois champs restent alignés. */
  :global(.btn.ost-show) { min-width: calc(var(--ctl-h-lg) * 2 + var(--sp-4)); }
  .ost-gap { flex: none; width: calc(var(--ctl-h-lg) * 2 + var(--sp-4)); }
  ul { flex: 1 0 auto; display: flex; flex-direction: column; margin: var(--sp-4) 0 var(--sp-5); padding: 0; list-style: none; }
  li { flex: 1 0 auto; display: flex; align-items: center; gap: var(--sp-2); min-width: 0; min-height: var(--ctl-h-md); max-height: calc(var(--ctl-h-lg) * 2); border-top: 1px solid var(--color-border); }
  li label { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-body-lg); color: var(--color-text); }
  /* Largeur réservée au rang : cocher une langue ne resserre pas son nom. */
  .ost-rank { flex: none; min-width: calc(var(--ctl-h-lg) + var(--sp-5)); text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  /* Fenêtre étroite : le champ se réduit, le libellé reste lisible. */
  @container win (max-width: 1000px) { .ost-in { flex-basis: calc(var(--ctl-h-lg) * 3.5); } }
</style>
