// Saves a space's base folder in the local herdr-app document. The app has no
// command for it, and the document is versioned, so a write that lost a race
// reads again and retries.
import { exec } from "herdr";

const DOC = "herdr-app";

async function rpc(method, params) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const r = await exec("sh", ["-c", 'printf %s "$1" | hc connect', "hc", body]);
  if (r.code !== 0) throw new Error(String(r.stderr || r.stdout || "hc connect failed").trim());
  const reply = JSON.parse(String(r.stdout || "").trim().split("\n").pop() || "{}");
  if (reply.error) throw new Error(reply.error.message || JSON.stringify(reply.error));
  return reply.result;
}

export async function setSpaceFolder(space, folder) {
  if (!space?.id || space.machine) return false;
  for (let attempt = 0; attempt < 5; attempt++) {
    const got = await rpc("doc.get", { name: DOC });
    const doc = got?.value;
    if (!doc || !Array.isArray(doc.spaces)) throw new Error("the Herdr document has no spaces");
    const target = doc.spaces.find((s) => s.id === space.id);
    if (!target) throw new Error("space not found");
    target.folder = folder;
    try {
      await rpc("doc.set", { name: DOC, value: doc, version: got.version });
      return true;
    } catch (e) {
      if (!/conflict/i.test(String(e?.message ?? e))) throw e;
    }
  }
  throw new Error("the Herdr document changed while saving the folder");
}

// A session that moved into a linked worktree still belongs to the main
// checkout. A normal checkout or a subfolder stays as it started.
export async function sessionBaseFolder(cwd) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd }).catch(() => null);
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd }).catch(() => null);
  if (!top || !common || top.code !== 0 || common.code !== 0) return cwd;
  const main = common.stdout.trim();
  if (!main.endsWith("/.git")) return cwd;
  const repo = main.slice(0, -5);
  return repo === top.stdout.trim() ? cwd : repo;
}
