import { describe, expect, it } from "vitest";
import { accessVerdict, botIdFromToken, channelIdFrom, inviteUrl, missingToStart, tidyResult } from "../../../ui/setting/bot/botHelpers";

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

describe("démarrage", () => {
  it("dit ce qui manque", () => {
    expect(missingToStart("", "")).toBe("Il manque le token et le salon de commandes");
    expect(missingToStart("t", " ")).toBe("Il manque le salon de commandes");
    expect(missingToStart("t", "1")).toBeNull();
  });
});
