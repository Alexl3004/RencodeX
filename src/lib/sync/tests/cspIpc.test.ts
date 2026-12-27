import { describe, expect, it } from "vitest";
import tauriConf from "../../../../src-tauri/tauri.conf.json";

// La CSP n'est appliquée que dans l'application compilée : un oubli ici ne se voit pas avec `tauri dev`.
describe("CSP de l'application compilée", () => {
  const directives = new Map(
    tauriConf.app.security.csp.split(";").map((d) => {
      const [name, ...sources] = d.trim().split(/\s+/);
      return [name, sources];
    }),
  );

  // Sans ces sources, Tauri se rabat sur `postMessage` : les octets du flux d'aperçu arrivent en tableaux de
  // nombres, que le lecteur ignore, et la vidéo du Studio reste noire.
  it("autorise le canal IPC de Tauri", () => {
    expect(directives.get("connect-src")).toEqual(expect.arrayContaining(["ipc:", "http://ipc.localhost"]));
  });
});
