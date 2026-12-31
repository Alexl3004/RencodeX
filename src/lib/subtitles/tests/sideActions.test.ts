import { beforeEach, describe, expect, it, vi } from "vitest";

// Rust simulé : ce qui est à côté de chaque vidéo.
const beside: Record<string, { path: string; name: string; link: "name" }[]> = {};
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: { videos: string[] }) =>
    Promise.resolve(cmd === "find_side_subtitles" ? args.videos.filter((v) => beside[v]).map((video) => ({ video, subs: beside[video] })) : undefined)),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

import { sideSubRows, type SubFileRow } from "#lib/inspector/subtitleFilesModel";
import { notice } from "#lib/stores/app/notice.svelte";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import type { AppFile } from "#lib/stores/types";
import { announceSideSubs, patchSubs, setSubsAdded } from "../sideActions";
import { sideSubs } from "../sideSubs.svelte";

const A = "C:\\v\\a.mkv";
const B = "C:\\v\\b.mkv";
const file = (path: string, status: AppFile["status"] = "ready") =>
  ({ path, filename: path.slice(5), status, cleaned: { title: "Film", year: "", season_episode: "", edition: "", resolution: "", source: "", hdr: "", provider: "", audio_tags: "", suggested: "" }, media_kind: "movie", streams: [], external_subs: [], sub_langs: [], audio_langs: [] }) as unknown as AppFile;
const subs = (path: string) => filesStore.files.find((f) => f.path === path)!.external_subs;
const rows = (...paths: string[]): SubFileRow[] =>
  sideSubRows(paths.map((p) => ({ file: filesStore.files.find((f) => f.path === p)!, side: sideSubs.of(p), after: [], defaults: subs(p).map((s) => s.default === true) })), () => null);
const near = (v: string, tail: string) => ({ path: v.replace(".mkv", tail), name: v.slice(5).replace(".mkv", tail), link: "name" as const });

beforeEach(async () => {
  for (const k of Object.keys(beside)) delete beside[k];
  beside[A] = [near(A, ".fr.srt"), near(A, ".fr.forced.srt")];
  beside[B] = [near(B, ".fr.srt")];
  filesStore.files = [file(A), file(B)];
  await sideSubs.refresh([A, B]);
});

describe("sous-titres à côté", () => {
  it("rien n'est ajouté d'office ; une case ajoute à chaque vidéo le sien", () => {
    expect([subs(A), subs(B)]).toEqual([[], []]);
    setSubsAdded([rows(A, B)[0]], true);
    expect([subs(A), subs(B)].map((l) => l.map((s) => s.path))).toEqual([[near(A, ".fr.srt").path], [near(B, ".fr.srt").path]]);
  });
  it("décocher retire, et garde les réglages pour la prochaine fois", () => {
    setSubsAdded(rows(A), true);
    expect(subs(A).map((s) => s.forced)).toEqual([undefined, true]);
    patchSubs(rows(A)[0], { language: "eng" });
    setSubsAdded(rows(A), false);
    expect(subs(A)).toEqual([]);
    expect(rows(A)[0]).toMatchObject({ added: false, lang: "eng", autoTitle: "Anglais" });
  });
  it("une seule étoile par fichier, même posée avant l'ajout", () => {
    setSubsAdded([rows(A)[0]], true);
    patchSubs(rows(A)[0], { default: true });
    patchSubs(rows(A)[1], { default: true });
    expect(subs(A).map((s) => s.default)).toEqual([true]);
    setSubsAdded([rows(A)[1]], true);
    expect(subs(A).map((s) => s.default)).toEqual([undefined, true]);
  });
  it("un fichier verrouillé n'est pas modifié", () => {
    filesStore.files = [file(A, "done")];
    setSubsAdded(rows(A), true);
    expect(subs(A)).toEqual([]);
  });
  it("relire le dossier garde les réglages et oublie un fichier disparu", async () => {
    patchSubs(rows(A)[0], { language: "eng" });
    beside[A] = [near(A, ".fr.srt")];
    await sideSubs.refresh([A]);
    expect(rows(A)).toMatchObject([{ lang: "eng" }]);
    expect(sideSubs.of(B)).toHaveLength(1);
  });
  it("annonce ce qui a été trouvé pour les vidéos ajoutées", async () => {
    notice.dismiss();
    await announceSideSubs([A, B, "C:\\v\\refusé.txt"]);
    expect(notice.current).toMatchObject({ text: "Sous-titres trouvés à côté de 2 fichiers", action: { label: "Voir" } });
    notice.dismiss();
    delete beside[A];
    delete beside[B];
    await announceSideSubs([A, B]);
    expect(notice.current).toBeNull();
  });
});
