<!--
  ClearSessionMenuItem — « Vider la session » dans un menu, confirmé DANS le menu (pas de fenêtre) : un premier clic
  arme l'entrée (« Confirmer : retirer N fichiers », le menu reste ouvert), un second vide la session et ferme le menu.
  Revient à l'état initial à la fermeture du menu (l'entrée est démontée avec lui).
-->
<script lang="ts">
  import { Trash2 } from "@lucide/svelte";
  import { MenuItem } from "#components/base";
  import ShortcutKbd from "#components/ShortcutKbd.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { clearSessionNow, sessionBusy } from "#lib/stores/app/sessionClear";
  import { plural } from "#lib/stores/encoding/startRecap";

  interface Props {
    /** Ferme le menu qui contient l'entrée. */
    onclose: () => void;
    /** Icône à gauche (menus qui en affichent). */
    icon?: boolean;
  }
  let { onclose, icon = false }: Props = $props();

  let armed = $state(false);
  const count = $derived(encoder.files.length);
  const busy = $derived(sessionBusy());

  function onclick() {
    if (busy || count === 0) return;
    if (!armed) { armed = true; return; }
    onclose();
    void clearSessionNow();
  }
</script>

<MenuItem
  danger={armed}
  disabled={busy || count === 0}
  note={busy ? "Indisponible pendant un encodage ou une extraction" : armed ? "Ctrl+Z pour restaurer la liste" : undefined}
  title={armed ? "Cliquez encore pour vider la session (vos fichiers sur le disque ne sont pas touchés)" : "Retirer tous les fichiers, le résumé et le journal"}
  {onclick}
>
  {#if icon}<Trash2 class="ico-sm shrink-0" />{/if}
  {armed ? `Confirmer : retirer ${count} ${plural(count, "fichier")}` : "Vider la session"}
  {#if !armed}<ShortcutKbd id="clear-session" />{/if}
</MenuItem>
