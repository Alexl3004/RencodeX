<!--
  ConfigSection — LA section des onglets de l'inspecteur (gabarit unique, même grammaire que SettingGroup, en plus dense) :
  titre 12 px semi-gras couleur subtext (hiérarchie : le nom du fichier reste seul en texte plein), sans bandeau ; `aside` = compteur / résumé discret juste après le titre ;
  `actions` = boutons discrets alignés à droite du titre. Les sections sont séparées par un filet fin.
  Sans contenu : le titre seul (pas de corps vide avec ses marges). Sans `title` : simple bloc. `labelFor` : le titre devient un <label> du champ. `flush` : corps sans marge latérale
  (suite de ConfigRow / KvRow à filets propres).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  type Props = {
    title?: string;
    labelFor?: string;
    aside?: string;
    actions?: Snippet;
    flush?: boolean;
    gap?: "sm" | "md";
    children?: Snippet;
  };
  let { title, labelFor, aside, actions, flush = false, gap = "sm", children }: Props = $props();
</script>

<section class="csec">
  {#if title}
    <header class="chead">
      {#if labelFor}<label for={labelFor} {title}>{title}</label>{:else}<h3 {title}>{title}</h3>{/if}
      {#if aside}<span class="caside">{aside}</span>{/if}
      {#if actions}<div class="cact">{@render actions()}</div>{/if}
    </header>
  {/if}
  {#if children}<div class={["cbody", flush && "cbody--flush", gap === "md" && "cbody--md", !title && "cbody--bare"]}>{@render children()}</div>{/if}
</section>

<style>
  .csec { border-bottom: 1px solid var(--color-border); }
  /* Maquettes du lot 2 : titre à 16 px du filet et des bords, 6 px avant la première rangée. */
  .chead {
    display: flex; align-items: center; gap: var(--sp-4); min-width: 0;
    padding: var(--sp-6) var(--sp-6) var(--sp-3);
    font-size: var(--fs-caption); font-weight: 600; color: var(--color-subtext);
  }
  .chead h3, .chead label { margin: 0; font: inherit; color: inherit; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Avec un résumé : le titre (court) garde sa largeur, c'est le résumé qui s'abrège. */
  .chead:has(.caside) :is(h3, label) { flex: none; max-width: 60%; }
  .caside {
    flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); font-weight: 400; font-variant-numeric: tabular-nums; color: var(--color-subtext);
  }
  .cact { display: flex; align-items: center; gap: var(--sp-2); margin-left: auto; flex: none; font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  /* Titre seul (section sans contenu) : marge basse pour ne pas coller au filet. */
  .csec:not(:has(.cbody)) .chead { padding-bottom: var(--sp-6); }
  .cbody { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-2) var(--sp-6) var(--sp-6); min-width: 0; }
  .cbody--bare { padding-top: var(--sp-6); }
  .cbody--md { gap: var(--sp-5); }
  .cbody--flush { gap: 0; padding: 0 0 var(--sp-5); }
  /* Section sans titre (suite de rangées) : même marge haute qu'après un titre. */
  .cbody--flush.cbody--bare { padding-top: var(--sp-5); }
</style>
