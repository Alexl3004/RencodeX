<!--
  LangChip — chip d'une langue (code ISO 639-2 : fre, eng, jpn… ou « und »), cliquable.
  Actif = langue conservée (classe existante `btn-lang-active`, comme les sélecteurs de langues du tableau),
  inactif = langue exclue. Infobulle (GlobalTooltip, via `title`) : nom complet si `label` est fourni.
-->
<script lang="ts">
  import { Button } from "$components/base";

  interface Props {
    code: string;
    /** Nom complet (« Français »), affiché en infobulle. */
    label?: string;
    active: boolean;
    onClick: () => void;
  }

  let { code, label, active, onClick }: Props = $props();
</script>

<Button
  size="sm"
  variant="secondary"
  class={active ? "btn-lang-active" : ""}
  aria-pressed={active}
  title={label ? `${label} (${code.toUpperCase()})` : code.toUpperCase()}
  onclick={onClick}
>
  {code.toUpperCase()}
</Button>
