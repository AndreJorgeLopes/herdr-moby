import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { promisify } from "node:util";
import { forgeClient } from "./lib.js";
import { parseRemote as requestsRemote } from "../forge-requests/lib.js";
import { parseRemote as velocityRemote } from "../forge-velocity/lib.js";
import { parseRemote as windowRemote } from "../forge-window/lib.js";

const helper = fileURLToPath(new URL("forge.py", import.meta.url));
const exec = promisify(execFile);

for (const [name, parse] of Object.entries({ requests: requestsRemote, velocity: velocityRemote, window: windowRemote })) {
  test(`${name} accepts only representable web authorities`, () => {
    assert.deepEqual(parse("https://git.example.com:443/team/project.git"), { host: "git.example.com", path: "team/project" });
    assert.equal(parse("https://git.example.com:9443/team/project.git"), null);
    assert.equal(parse("http://git.example.com:80/team/project.git"), null);
    assert.equal(parse("ssh://git@ssh.github.com:65536/team/project.git"), null);
    assert.deepEqual(parse("ssh://git@ssh.github.com:443/team/project.git"), { host: "github.com", path: "team/project" });
  });
}

function backend(home) {
  const env = { ...process.env, HERDR_FORGE_HOME: home };
  return async (bin, args) => ({ code: 0, ...(await exec(bin, args, { env })) });
}

async function cache(t) {
  const home = await mkdtemp(join(tmpdir(), "forge-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

test("the bridge installs the exact helper and opens an empty cache without a provider request", async (t) => {
  const home = await cache(t);
  const forge = forgeClient({ exec: backend(home), readTextFile: (p) => readFile(p, "utf8") }, helper);
  const cold = await forge(["bootstrap", "gitlab", "git.example.com", "team/project", "{}"]);
  assert.deepEqual(cold.list.rows, []);
  const warm = await forge(["bootstrap", "gitlab", "git.example.com", "team/project", "{}"]);
  assert.deepEqual(warm.list.rows, []);
  assert.deepEqual(await readFile(join(home, "forge.py")), await readFile(helper));
  if (process.platform !== "win32") assert.equal((await stat(join(home, "forge.py"))).mode & 0o077, 0);
});

test("the chunked transfer installs and executes the same bundled helper", async (t) => {
  const home = await cache(t);
  const run = backend(home);
  let first = true;
  const forge = forgeClient({ readTextFile: (p) => readFile(p, "utf8"), exec: (bin, args) => {
    if (!first) return run(bin, args);
    first = false;
    return { code: 0, stdout: '{"install":true,"win":true}' };
  } }, helper);
  const result = await forge(["bootstrap", "gitlab", "git.example.com", "team/project", "{}"]);
  assert.deepEqual(result.list.rows, []);
  assert.deepEqual(await readFile(join(home, "forge.py")), await readFile(helper));
  assert.equal((await readdir(home)).some((p) => p.endsWith(".packed")), false);
});

test("the bridge requires a private Forge directory", { skip: process.platform === "win32" }, async (t) => {
  const home = join(await cache(t), "shared");
  await mkdir(home);
  await chmod(home, 0o755);
  const forge = forgeClient({ exec: backend(home), readTextFile: (p) => readFile(p, "utf8") }, helper);
  await assert.rejects(forge(["version"]), /private/i);
});

test("one cache identity includes provider, host, and the entire repository path", async (t) => {
  const home = await cache(t);
  const run = backend(home);
  const projects = [
    ["gitlab", "git.example.com", "team/project"],
    ["gitlab", "git.example.org", "team/project"],
    ["github", "git.example.com", "team/project"],
    ["gitlab", "git.example.com", "team/subgroup/project"],
  ];
  for (const project of projects) {
    const r = await run("python3", ["-I", helper, "bootstrap", ...project, "{}"]);
    assert.deepEqual(JSON.parse(r.stdout).list.rows, []);
  }
  const dbs = (await readdir(home, { recursive: true })).filter((p) => p.endsWith(".db"));
  assert.equal(dbs.length, projects.length);
});

test("opening a checked project leaves unverified legacy triage data in place", async (t) => {
  const home = await cache(t);
  const host = "git.example.com";
  const legacy = join(home, host, "team__project.db");
  await mkdir(join(home, host));
  const run = backend(home);
  await run("python3", ["-I", "-c", `import sqlite3,sys
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("CREATE TABLE triage(iid INTEGER PRIMARY KEY, status TEXT, at REAL, locked INTEGER)")
    db.execute("INSERT INTO triage VALUES(12, 'dismissed', 123, 1)")`, legacy]);
  const before = await readFile(legacy);
  const result = await run("python3", ["-I", helper, "bootstrap", "gitlab", host, "team/project", "{}"]);
  assert.equal(JSON.parse(result.stdout).triage_at, 0);
  assert.deepEqual(await readFile(legacy), before);
});

test("the bridge does not use an unverified preview dashboard pin", async () => {
  const shared = (key) => key === "layout" ? "forge" : { project: { host: "git.example.com" } };
  const forge = forgeClient({ shared, props: () => ({ repo: "team/project" }) }, helper);
  await assert.rejects(forge(["version"]), /Reopen Forge/);
});

test("a saved terminal pane without a checked project must be reopened", async (t) => {
  const home = await cache(t);
  const forge = forgeClient({ exec: backend(home), readTextFile: (p) => readFile(p, "utf8"),
    shared: () => "main", props: () => ({ asPane: true, repo: "team/project" }) }, helper);
  await assert.rejects(forge(["version"]), /Reopen Forge/);
});

test("the pinned helper does not downgrade a newer triage entry point", async (t) => {
  const home = await cache(t);
  const source = await readFile(helper, "utf8");
  const newer = source.replace(/^VERSION = "[^"]+"/m, 'VERSION = "99.1.0"');
  const exec = backend(home);
  const install = (text) => forgeClient({ exec, readTextFile: () => text }, helper)(["version"]);
  assert.equal((await install(newer)).version, "99.1.0");
  assert.notEqual((await install(source)).version, "99.1.0");
  assert.equal(await readFile(join(home, "forge.py"), "utf8"), newer);
});

test("issue details and active filters stay in the view, not in shared preferences", async (t) => {
  const key = 'forge-issues.view:[null,"gitlab","git.example.com","team/project"]';
  const commands = [];
  const state = new Map([
    [key, { state: "closed", sort: "created", person: "all", q: "Old search", picked: { label: ["Old label"] } }],
    ["forge-issues.selected", { iid: 1, title: "Old issue" }],
  ]);
  globalThis.forgeTest = { commands, state, props: {
    provider: "gitlab", host: "git.example.com", repo: "team/project", view: { q: "Panel search" },
  } };
  const exports = {
    "gpui-kit": "export class View {} export const div=undefined, svg=undefined;",
    "gpui-base": `const field = { new: () => ({ set_value() {}, on() {} }) };
      export const InputState=field, TextareaState=field, VirtualListScrollHandle=field, v_flex=undefined, h_flex=undefined,
        Input=undefined, Textarea=undefined, TextView=undefined, Scrollbar=undefined, Popover=undefined,
        v_virtual_list=undefined, h_resizable=undefined, resizable_panel=undefined;`,
    herdr: `export const props=()=>forgeTest.props, shared=(k)=>forgeTest.state.get(k),
        setShared=(k,v)=>forgeTest.state.set(k,v), appHome=()=>"/unused", exec=undefined, theme=undefined,
        run=(...args)=>forgeTest.commands.push(args), spaces=undefined, knownAgents=undefined, layout=undefined, panes=undefined, window=undefined,
        readTextFile=undefined, openOverlay=undefined, closeOverlay=undefined, notify=undefined;`,
  };
  const hooks = registerHooks({ resolve(id, context, next) {
    return Object.hasOwn(exports, id) ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(exports[id])}` } : next(id, context);
  } });
  t.after(() => { hooks.deregister(); delete globalThis.forgeTest; });
  const { default: Issues } = await import("./main.js");
  const pending = [];
  const cx = { spawn: (fn) => pending.push(fn), notify() {}, focus_handle() {}, timer: { every() {} } };
  const view = new Issues();
  view.init(undefined, cx);
  view.chrome.openAsPane();
  assert.deepEqual(commands, [["pane.split", { direction: "right", mod: "forge-issues", props: {
    provider: "gitlab", host: "git.example.com", repo: "team/project", view: { q: "Panel search" },
    asPane: true, forgeRoute: true,
  } }]]);
  assert.equal(view.query, "Panel search");
  assert.equal(view.state, "closed");
  assert.equal(state.get("forge-issues.selected"), null);
  pending.length = 0; // Do not run the startup sync.
  const detail = { issue: { iid: 27, title: "Release checklist", author: { login: "sam" }, labels: ["release"] } };
  view.py = async () => detail;
  view.open(27, cx);
  await pending.shift()(cx);
  assert.deepEqual(view.detail, detail);
  view.query = "Release checklist";
  view.picked = { label: ["release"] };
  await view.close();
  assert.deepEqual(state.get(key), { state: "closed", sort: "created", person: "all" });
  assert.equal(state.get("forge-issues.selected"), null);
});
