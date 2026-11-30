// The disk side of the Better Files integration (lib/integrate.js decides, this reads and
// writes). It gets Herdr's fs/promises, exec and home as arguments, never from "herdr", so the
// tests run it on node against a made-up home.
//
// fs: { readFile(path, "utf8"), writeFile, exists, mkdir(path, { recursive }), unlink, rmdir,
// readdir }. integrate() and remove() read the disk again first, so a window left open while
// Better Files changed never writes back an older Better Files.
import { BRIDGE_DIR, BRIDGE_FILES, EDITED, planIntegrate, planRemove, stampOf } from "./lib/integrate.js";

const BACKUP_DIR = ".file-review-backup";
const MANIFEST = "manifest.json";
const REASON = { missing: "não existe", changed: "mudou" };

const pad = (n) => String(n).padStart(2, "0");
const timeName = (d) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const parentOf = (path) => path.slice(0, path.lastIndexOf("/"));
const describe = (problems) => problems.map((p) => `${p.file} (${REASON[p.reason] ?? p.reason})`).join(", ");

export function makeIO({ fs, exec, home, now = () => new Date() }) {
  const base = `${home}/mods/better-files`;
  const own = `${home}/mods/file-review`;
  const at = (path) => `${base}/${path}`;

  const readOr = async (path, fallback = null) => ((await fs.exists(path)) ? fs.readFile(path, "utf8") : fallback);
  const json = async (path) => {
    try {
      const text = await readOr(path);
      return text === null ? null : JSON.parse(text);
    } catch {
      return null;
    }
  };

  // What's on disk for these paths (relative to Better Files), null for absent: what a
  // rollback puts back.
  async function snapshot(paths) {
    const out = {};
    for (const p of paths) out[p] = await readOr(at(p));
    return out;
  }

  async function writeAll(writes) {
    for (const w of writes) {
      await fs.mkdir(parentOf(at(w.path)), { recursive: true });
      await fs.writeFile(at(w.path), w.text);
    }
  }

  async function unlinkIf(path) {
    if (await fs.exists(path)) await fs.unlink(path);
  }

  // Folders the bridge made, deepest first; one that isn't empty stays (checked here, since
  // Herdr doesn't say whether its rmdir would take the files with it).
  async function dropBridgeDirs() {
    for (const dir of [`${BRIDGE_DIR}/lib`, BRIDGE_DIR]) {
      try {
        if ((await fs.exists(at(dir))) && (await fs.readdir(at(dir))).length === 0) await fs.rmdir(at(dir));
      } catch {}
    }
  }

  // Puts every path back as the snapshot had it. What comes back is written bridge first and
  // main.js last, then what wasn't there is deleted: either way, nothing ever imports a bridge
  // file that isn't on disk.
  async function restore(before) {
    const rank = (p) => (p.startsWith(`${BRIDGE_DIR}/`) ? 0 : p === "main.js" ? 2 : 1);
    const paths = Object.keys(before).sort((a, b) => rank(a) - rank(b));
    for (const p of paths.filter((p) => before[p] !== null)) {
      await fs.mkdir(parentOf(at(p)), { recursive: true });
      await fs.writeFile(at(p), before[p]);
    }
    for (const p of paths.filter((p) => before[p] === null)) await unlinkIf(at(p));
    await dropBridgeDirs();
  }

  // -> true (passed), false (couldn't run it) or the failure's text.
  async function check() {
    let r;
    try {
      r = await exec("herdr-app", ["check", base], { timeout: 60000 });
    } catch {
      return false;
    }
    if (r.code === 0) return true;
    return (r.stderr || r.stdout || `código ${r.code}`).trim().slice(0, 400);
  }

  // Writes, checks, and rolls back on a failed check or a failed write.
  async function apply(writes, deletes, before) {
    try {
      await writeAll(writes);
      for (const p of deletes) await unlinkIf(at(p));
      if (deletes.length) await dropBridgeDirs();
    } catch (e) {
      await restore(before);
      return { ok: false, checked: null, message: `Não deu para gravar (${e?.message ?? e}); tudo voltou como estava.` };
    }
    const checked = await check();
    if (typeof checked === "string") {
      await restore(before);
      return { ok: false, checked: true, message: `O herdr-app check reprovou o Better Files, e tudo voltou como estava: ${checked}` };
    }
    return { ok: true, checked };
  }

  async function read() {
    const installed = await fs.exists(at("mod.json"));
    const sources = {};
    for (const f of BRIDGE_FILES) sources[f] = await readOr(`${own}/${f}`);
    const ownVersion = (await json(`${own}/mod.json`))?.version ?? "0.0.0";
    const st = { installed, version: null, files: {}, manifest: null, sources, ownVersion, stamp: stampOf(sources, ownVersion) };
    if (!installed) return st;
    st.version = (await json(at("mod.json")))?.version ?? null;
    for (const f of EDITED) st.files[f] = await readOr(at(f));
    st.manifest = await json(at(`${BRIDGE_DIR}/${MANIFEST}`));
    return st;
  }

  return {
    read,

    async integrate() {
      const st = await read();
      if (!st.installed) return { ok: false, checked: null, message: "O Better Files não está instalado." };
      const plan = planIntegrate({ files: st.files, manifest: st.manifest, stamp: st.stamp, sources: st.sources, version: st.ownVersion });
      if (!plan.ok) return { ok: false, checked: null, message: `Nada foi alterado: ${describe(plan.problems)}.` };
      if (!plan.writes.length) return { ok: true, checked: null, message: "Já estava integrado." };
      const edited = plan.writes.filter((w) => EDITED.includes(w.path));
      const backup = `${BACKUP_DIR}/${timeName(now())}`;
      for (const w of edited) {
        await fs.mkdir(parentOf(at(`${backup}/${w.path}`)), { recursive: true });
        await fs.writeFile(at(`${backup}/${w.path}`), st.files[w.path]);
      }
      const before = await snapshot(plan.writes.map((w) => w.path));
      const r = await apply(plan.writes, [], before);
      if (!r.ok) return r;
      return { ...r, message: `Integrado. Os originais estão em mods/better-files/${backup}/.` };
    },

    async remove() {
      const st = await read();
      if (!st.installed) return { ok: false, checked: null, message: "O Better Files não está instalado." };
      const plan = planRemove({ files: st.files, manifest: st.manifest });
      if (!plan.ok) {
        return { ok: false, checked: null, message: `Nada foi alterado: ${describe(plan.problems)}. Os originais estão em mods/better-files/${BACKUP_DIR}/.` };
      }
      const bridge = [...BRIDGE_FILES, MANIFEST].map((f) => `${BRIDGE_DIR}/${f}`);
      const before = await snapshot([...plan.writes.map((w) => w.path), ...bridge]);
      const r = await apply(plan.writes, bridge, before);
      if (!r.ok) return r;
      return { ...r, message: "Removido. O clique no Files voltou a abrir o arquivo numa tab." };
    },
  };
}
