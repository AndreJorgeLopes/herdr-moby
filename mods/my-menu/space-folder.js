// Reads and writes a space's base folder in the machine's herdr-app document.
// The app has no command for a folder change, and the document is versioned,
// so a write that lost a race reads again and retries.
import { exec, home } from "herdr";

const DOC = "herdr-app";

async function rpc(method, params) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const r = await exec("sh", ["-c", 'printf %s "$1" | hc connect', "hc", body]);
  if (r.code !== 0) throw new Error(String(r.stderr || r.stdout || "hc connect failed").trim());
  const reply = JSON.parse(String(r.stdout || "").trim().split("\n").pop() || "{}");
  if (reply.error) throw new Error(reply.error.message || JSON.stringify(reply.error));
  return reply.result;
}

// The folder a space's new sessions start in: its saved base folder, else this
// machine's home. On another machine undefined lets space.new use that home.
export function baseFolder(space) {
  if (space?.folder) return space.folder;
  return space?.machine ? undefined : home();
}

// Remote space ids carry a machine prefix; the remote document's own ids do not.
const localId = (space, on) => (on && space.id.startsWith(`${on}/`) ? space.id.slice(on.length + 1) : space.id);

export async function setSpaceFolder(space, folder) {
  if (!space?.id) return false;
  const on = space.machine ?? null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const got = await rpc("doc.get", { name: DOC, ...(on ? { on } : {}) });
    const doc = got?.value;
    if (!doc || !Array.isArray(doc.spaces)) throw new Error("the Herdr document has no spaces");
    const target = doc.spaces.find((s) => s.id === localId(space, on));
    if (!target) throw new Error("space not found");
    target.folder = folder;
    try {
      await rpc("doc.set", { name: DOC, value: doc, version: got.version, ...(on ? { on } : {}) });
      return true;
    } catch (e) {
      if (!/conflict/i.test(String(e?.message ?? e))) throw e;
    }
  }
  throw new Error("the Herdr document changed while saving the folder");
}
