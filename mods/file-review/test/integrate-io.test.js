import { test } from "node:test";
import assert from "node:assert/strict";
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture } from "./helpers/better-files.js";
import { BRIDGE_FILES, EDITED, MARK } from "../lib/integrate.js";
import { makeIO } from "../integrate-io.js";

// Herdr's fs/promises, on node's.
const fs = {
  readFile: (p, enc) => fsp.readFile(p, enc),
  writeFile: (p, text) => fsp.writeFile(p, text),
  exists: (p) => fsp.access(p).then(() => true, () => false),
  mkdir: (p, opts) => fsp.mkdir(p, opts),
  unlink: (p) => fsp.unlink(p),
  rmdir: (p) => fsp.rmdir(p),
  readdir: (p) => fsp.readdir(p),
};

const NOW = () => new Date(2026, 10, 30, 15, 12, 7);

// A Herdr home with a Better Files 1.7.0 (the fixture) and file-review's bridge sources.
async function home({ betterFiles = true } = {}) {
  const dir = await fsp.mkdtemp(join(tmpdir(), "fr-io-"));
  const write = async (path, text) => {
    await fsp.mkdir(join(dir, path, ".."), { recursive: true });
    await fsp.writeFile(join(dir, path), text);
  };
  if (betterFiles) {
    await write("mods/better-files/mod.json", '{"version": "1.7.0", "title": "Better Files"}');
    for (const [path, text] of Object.entries(fixture())) await write(`mods/better-files/${path}`, text);
  }
  for (const f of BRIDGE_FILES) await write(`mods/file-review/${f}`, `// ${f}\n`);
  await write("mods/file-review/mod.json", '{"version": "0.1.0"}');
  return dir;
}

const read = (dir, path) => fsp.readFile(join(dir, path), "utf8");
const exists = (dir, path) => fs.exists(join(dir, path));

function execOk(calls = []) {
  return async (cmd, args, opts) => {
    calls.push([cmd, args, opts]);
    return { code: 0, stdout: "check passed", stderr: "" };
  };
}

test("integrate: edits, bridge and backup, then herdr-app check", async () => {
  const dir = await home();
  const calls = [];
  const io = makeIO({ fs, exec: execOk(calls), home: dir, now: NOW });
  const st = await io.read();
  assert.equal(st.installed, true);
  assert.equal(st.version, "1.7.0");
  assert.equal(st.ownVersion, "0.1.0");
  const r = await io.integrate(st);
  assert.equal(r.ok, true);
  assert.equal(r.checked, true);
  assert.match(await read(dir, "mods/better-files/views/tree.js"), new RegExp(MARK));
  for (const f of BRIDGE_FILES) assert.equal(await read(dir, `mods/better-files/file-review/${f}`), `// ${f}\n`);
  assert.ok(await exists(dir, "mods/better-files/file-review/manifest.json"));
  for (const f of EDITED) {
    assert.equal(await read(dir, `mods/better-files/.file-review-backup/20261130-151207/${f}`), fixture()[f], f);
  }
  assert.deepEqual(calls, [["herdr-app", ["check", `${dir}/mods/better-files`], { timeout: 60000 }]]);
  const after = await io.read();
  assert.equal(after.manifest.stamp, st.stamp);
});

test("integrate: a failing check puts everything back", async () => {
  const dir = await home();
  const exec = async () => ({ code: 1, stdout: "", stderr: "boom" });
  const io = makeIO({ fs, exec, home: dir, now: NOW });
  const r = await io.integrate(await io.read());
  assert.equal(r.ok, false);
  assert.match(r.message, /boom/);
  for (const f of EDITED) assert.equal(await read(dir, `mods/better-files/${f}`), fixture()[f], f);
  assert.equal(await exists(dir, "mods/better-files/file-review"), false);
});

test("integrate: no herdr-app to run still integrates, unchecked", async () => {
  const dir = await home();
  const exec = async () => {
    throw new Error("not found");
  };
  const io = makeIO({ fs, exec, home: dir, now: NOW });
  const r = await io.integrate(await io.read());
  assert.equal(r.ok, true);
  assert.equal(r.checked, false);
  assert.match(await read(dir, "mods/better-files/main.js"), new RegExp(MARK));
});

test("remove after integrate: Better Files is back and the bridge is gone", async () => {
  const dir = await home();
  const io = makeIO({ fs, exec: execOk(), home: dir, now: NOW });
  await io.integrate(await io.read());
  const r = await io.remove(await io.read());
  assert.equal(r.ok, true);
  for (const f of EDITED) assert.equal(await read(dir, `mods/better-files/${f}`), fixture()[f], f);
  assert.equal(await exists(dir, "mods/better-files/file-review"), false);
});

test("read: no Better Files", async () => {
  const dir = await home({ betterFiles: false });
  const st = await makeIO({ fs, exec: execOk(), home: dir, now: NOW }).read();
  assert.equal(st.installed, false);
});

test("integrate: file-review's own source missing leaves Better Files untouched", async () => {
  const dir = await home();
  await fsp.unlink(join(dir, "mods/file-review/bridge.js"));
  const io = makeIO({ fs, exec: execOk(), home: dir, now: NOW });
  const r = await io.integrate();
  assert.equal(r.ok, false);
  for (const f of EDITED) assert.equal(await read(dir, `mods/better-files/${f}`), fixture()[f], f);
  assert.equal(await exists(dir, "mods/better-files/file-review"), false);
});

test("integrate plans from what is on disk now, not from an older read", async () => {
  const dir = await home();
  const io = makeIO({ fs, exec: execOk(), home: dir, now: NOW });
  await io.read(); // the window opened
  const tree = join(dir, "mods/better-files/views/tree.js");
  await fsp.writeFile(tree, "// updated Better Files\n" + (await fsp.readFile(tree, "utf8")));
  const r = await io.integrate();
  assert.equal(r.ok, true);
  const text = await fsp.readFile(tree, "utf8");
  assert.match(text, /^\/\/ updated Better Files$/m);
  assert.match(text, new RegExp(MARK));
});

test("remove: a failing check with a recursive rmdir still puts the bridge back", async () => {
  const dir = await home();
  const recursive = { ...fs, rmdir: (p) => fsp.rm(p, { recursive: true, force: true }), readdir: (p) => fsp.readdir(p) };
  const io = makeIO({ fs: recursive, exec: execOk(), home: dir, now: NOW });
  assert.equal((await io.integrate()).ok, true);
  const failing = makeIO({ fs: recursive, exec: async () => ({ code: 1, stdout: "", stderr: "boom" }), home: dir, now: NOW });
  const r = await failing.remove();
  assert.equal(r.ok, false);
  for (const f of BRIDGE_FILES) assert.equal(await read(dir, `mods/better-files/file-review/${f}`), `// ${f}\n`, f);
  assert.match(await read(dir, "mods/better-files/main.js"), new RegExp(MARK));
});
