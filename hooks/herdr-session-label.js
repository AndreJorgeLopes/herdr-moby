// Label this terminal with its omp session id, so a Herdr mod can resume or fork that exact
// session instead of guessing the newest one in the folder. Guarded: a hook that throws can
// stop a session from starting, so every failure is swallowed but written to one log.
import { execFile } from "node:child_process";
import { existsSync, appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME = homedir();
const LOG_DIR = join(HOME, ".local/state/herdr-moby");
// A GUI app and the processes it starts do not inherit a login PATH, so `hc` is named by path.
const HC = [
  join(HOME, ".local/bin/hc"),
  "/opt/homebrew/bin/hc",
  "/usr/local/bin/hc",
].find((p) => existsSync(p));

function log(line) {
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(join(LOG_DIR, "hook.log"), `${new Date().toISOString()}\t${line}\n`);
  } catch {
    // A log is a convenience, never a reason to fail a session.
  }
}

export default function herdrSessionLabel(pi) {
  pi.on("session_start", (event, ctx) => {
    try {
      const terminal = process.env.HC_TERMINAL_ID;
      // The hook event carries only a type; the session id lives on the session manager.
      const id =
        ctx?.sessionManager?.getSessionId?.() ??
        process.env.PI_SESSION_ID ??
        event?.sessionId;
      if (!terminal) return log("skip: no HC_TERMINAL_ID (not started from Herdr)");
      if (!HC) return log(`fail: hc not found for terminal ${terminal}`);
      if (!id || /^[\s-]*$/.test(id)) return log(`fail: no session id for terminal ${terminal}`);
      execFile(HC, ["label", terminal, `herdr.session=${id}`], { timeout: 4000 }, (err) =>
        log(err ? `fail: hc label ${terminal}: ${err.message}` : `ok: ${terminal} -> ${id}`),
      );
    } catch (e) {
      log(`fail: ${String(e)}`);
    }
  });
}
