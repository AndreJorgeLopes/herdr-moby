// Registers the custom commands of ~/.config/shortcuts/commands in OMP: "/<id>" and,
// with "ompKey", a shortcut. Only files whose "apps" list holds "omp".
// install.sh puts commands.js (shared with the Herdr runner) beside this file.
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { planCommand, validId } from "./commands.js";

export default function shortcutsCommands(pi: ExtensionAPI): void {
	const folder = join(homedir(), ".config/shortcuts/commands");
	let files: string[];
	try {
		files = readdirSync(folder).filter((name) => name.endsWith(".json"));
	} catch {
		return;
	}
	for (const file of files) {
		const id = file.slice(0, -5);
		let definition;
		try {
			definition = JSON.parse(readFileSync(join(folder, file), "utf8"));
		} catch {
			continue;
		}
		if (!validId(id) || !definition?.apps?.includes("omp")) continue;
		const run = async (ctx: ExtensionContext) => {
			const plan = planCommand(definition, {
				session: ctx.sessionManager.getSessionId(),
				cwd: ctx.cwd,
				terminal: process.env.HC_TERMINAL_ID,
			});
			if (plan.error) return ctx.ui.notify(plan.error, "warning");
			const argv = plan.open ? ["herdr-app", "do", "terminal.open", JSON.stringify(plan.open)] : plan.exec;
			const result = await pi.exec(argv[0], argv.slice(1), { cwd: plan.cwd ?? ctx.cwd });
			const output = (result.code === 0 ? result.stdout : result.stderr).trim();
			ctx.ui.notify(output || `${definition.title}: exit code ${result.code}`, result.code === 0 ? "info" : "error");
		};
		pi.registerCommand(id, { description: definition.title, handler: (_args, ctx) => run(ctx) });
		if (definition.ompKey) pi.registerShortcut(definition.ompKey.toLowerCase(), { description: definition.title, handler: run });
	}
}
