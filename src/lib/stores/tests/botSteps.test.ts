import { describe, expect, it } from "vitest";
import {
  accessStep, accessVerdict, botIdFromToken, channelIdFrom, channelsStep, inviteUrl, logSummary, messagesStep, missingToStart,
  stepFor, tidyResult, tokenStep,
} from "../../../ui/setting/bot/botSteps";
import { SETTINGS_INDEX } from "../prefs/settingsIndex";

const A = "111111111111111111", B = "222222222222222222", C = "333333333333333333";

describe("salon collé", () => {
  it("lit un lien de salon, un lien de message, une mention ou un identifiant", () => {
    expect(channelIdFrom(`https://discord.com/channels/${A}/${B}`)).toBe(B);
    expect(channelIdFrom(` https://ptb.discord.com/channels/${A}/${B}/${C} `)).toBe(B);
    expect(channelIdFrom(`<#${B}>`)).toBe(B);
    expect(channelIdFrom(` ${B} `)).toBe(B);
  });
  it("laisse le reste tel quel", () => {
    for (const v of ["", "12", "#general", `https://discord.com/channels/${A}`]) expect(channelIdFrom(v)).toBe(v);
  });
});

describe("invitation", () => {
  it("lit l'identifiant du bot dans un token, sinon rien", () => {
    expect(botIdFromToken(`${btoa(A).replace(/=+$/, "")}.abcdef.xyz`)).toBe(A);
    for (const v of ["", "abc", "a.b.c", "é.b.c", `${btoa("bonjour")}.b.c`]) expect(botIdFromToken(v)).toBeNull();
  });
  it("demande les trois droits et les commandes", () => {
    expect(inviteUrl(A)).toBe(`https://discord.com/oauth2/authorize?client_id=${A}&scope=bot%20applications.commands&permissions=19456`);
  });
});

describe("résultats de test", () => {
  it("retire identifiants et tirets longs", () => {
    expect(tidyResult(`Token valide — bot « Bob » (id ${A})`)).toBe("Token valide : bot « Bob »");
    expect(tidyResult("Panneau envoyé — cliquez sur un bouton pour tester les interactions")).toBe("Panneau envoyé, essayez un bouton");
    expect(tidyResult(`Salon de commandes : message de test envoyé (${A})`)).toBe("Message de test envoyé");
  });
  it("lit un refus d'accès malgré un test réussi", () => {
    expect(accessVerdict(true, `Accès : ${A} AUTORISÉ (accès ouvert)`)).toEqual({ allowed: true, text: "Accès autorisé" });
    expect(accessVerdict(true, `Accès : ${A} REFUSÉ (restriction active)`)).toEqual({ allowed: false, text: "Accès refusé" });
    expect(accessVerdict(false, "ID utilisateur invalide").allowed).toBe(false);
  });
});

describe("étapes", () => {
  const token = { token: "t", env: false, dirty: false, status: "disconnected" as const, botName: null };
  it("token", () => {
    expect(tokenStep({ ...token, token: "" }).done).toBe(false);
    expect(tokenStep({ ...token, token: "", env: true }).done).toBe(true);
    expect(tokenStep(token)).toEqual({ done: true, text: "Token enregistré" });
    expect(tokenStep({ ...token, dirty: true })).toEqual({ done: false, text: "Token à tester" });
    expect(tokenStep({ ...token, dirty: true, tested: true }).done).toBe(true);
    expect(tokenStep({ ...token, status: "connected", botName: "Bob" }).text).toBe("Bob, connecté");
    expect(tokenStep({ ...token, status: "connected", tested: false }).tone).toBe("error");
    expect(tokenStep({ ...token, status: "error" }).done).toBe(false);
  });
  it("salons", () => {
    const none = { id: "", env: false, name: undefined };
    expect(channelsStep(none, none).done).toBe(false);
    expect(channelsStep({ id: A, env: false, name: "encodage" }, { id: B, env: false, name: "journal" }))
      .toEqual({ done: true, text: "Commandes dans #encodage, messages dans #journal" });
    expect(channelsStep({ id: A, env: false, name: undefined }, none).text).toBe("Salon de commandes choisi, pas de salon pour les messages");
    expect(channelsStep({ id: A, env: false, name: null }, none).tone).toBe("warn");
    expect(channelsStep({ id: A, env: false, name: "x" }, { id: "12", env: false, name: undefined }).text).toBe("Salon des messages à corriger");
    expect(channelsStep(none, { id: B, env: false, name: "journal" }).done).toBe(false);
  });
  it("accès", () => {
    expect(accessStep(false, [A], {}).tone).toBe("warn");
    expect(accessStep(true, [], {}).done).toBe(false);
    expect(accessStep(true, [A, B], { [A]: "Camille" }).text).toBe(`Camille, ${B}`);
    expect(accessStep(true, [A, B, C, "4", "5"], { [A]: "a", [B]: "b", [C]: "c" }).text).toBe("a, b, c et 2 autres");
  });
  it("messages", () => {
    const on = { start: true, file_done: false, progress: false, summary: true, error: true };
    const base = { on, hasChannel: true, onError: false, onSummary: false, hasTarget: false };
    expect(messagesStep(base)).toEqual({ done: true, text: "Début du lot, fin du lot, erreur" });
    expect(messagesStep({ ...base, onError: true, onSummary: true, hasTarget: true }).text).toMatch(/Mention en cas d'erreur et à la fin du lot$/);
    expect(messagesStep({ ...base, onError: true }).tone).toBe("warn");
    expect(messagesStep({ ...base, hasChannel: false }).done).toBe(false);
    expect(messagesStep({ ...base, on: { start: false, file_done: false, progress: false, summary: false, error: false } }).text).toBe("Aucun message");
  });
  it("démarrage et journal", () => {
    expect(missingToStart("", "")).toBe("Il manque le token et le salon de commandes");
    expect(missingToStart("t", A)).toBeNull();
    const e = (type: "info" | "error", id: number) => ({ id, time: "", msg: "", type });
    expect(logSummary([])).toBe("Aucun événement");
    expect(logSummary([e("info", 1), e("error", 2)])).toBe("2 événements, 1 erreur");
  });
});

describe("recherche des paramètres", () => {
  it("chaque réglage du bot ouvre l'étape qui le contient", () => {
    const step = (label: string) => {
      const x = SETTINGS_INDEX.find((s) => s.window === "settings-discord" && s.label === label);
      expect(x, label).toBeDefined();
      return stepFor(x!.sub, x!.anchor ?? x!.label);
    };
    expect(step("Token du bot")).toBe("token");
    expect(step("Connecter le bot")).toBe("token");
    expect(step("Salon de commandes")).toBe("channels");
    expect(step("Salon des messages")).toBe("channels");
    expect(step("Choisir qui peut piloter le bot")).toBe("access");
    expect(step("Commandes à taper dans Discord")).toBe("commands");
    expect(step("Vérifier toute la configuration du bot")).toBe("check");
    expect(step("Journal du bot")).toBe("log");
    expect(step("Message : fin du lot")).toBe("messages");
    expect(step("Bot Discord")).toBeNull();
  });
});
