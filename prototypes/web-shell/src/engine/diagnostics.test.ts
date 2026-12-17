import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeLook } from "./look.ts";
import { normalizeTaskbar } from "./taskbar.ts";
import { settingsSummary } from "./diagnostics.ts";

test("informe R3 · the settings of a report never carry paths, names or chosen colours", () => {
  const taskbar = normalizeTaskbar({
    mode: "companion",
    lyricsFolder: "C:\\Users\\Ana\\Música\\Letras",
    pinned: [{ path: "C:\\Users\\Ana\\AppData\\Local\\Juego\\juego.exe", name: "Juego secreto de Ana" }],
  });
  const look = normalizeLook({ v: 1, accent: "#ff00aa", taskbar });
  look.containers = { "10000000-0000-0000-0000-000000000001": { opacity: 60 } };
  const s = settingsSummary(look, { material: "native", motion: "system", tileSize: "comfortable" });
  const text = JSON.stringify(s);
  for (const secret of ["Ana", "Letras", "juego", "Juego", "ff00aa", "10000000-0000"]) assert.ok(!text.includes(secret), `${secret} leaked: ${text}`);
  assert.equal(s.nexdock.mode, "companion");
  assert.equal(s.nexdock.pinnedApps, 1);
  assert.equal(s.nexdock.lyricsFolderChosen, true);
  assert.equal(s.estilo.ownAccent, true);
  assert.equal(s.contenedores.count, 1);
  assert.equal(s.estilo.material, "native");
});
