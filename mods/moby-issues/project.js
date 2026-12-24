const DEFAULT_HOSTS = { github: 'github.com', gitlab: 'gitlab.com' };
const LABEL = /^(?!-)[a-z\d](?:[a-z\d-]*[a-z\d])?$/i;
const SEGMENT = /^[a-z\d_][a-z\d_.-]*$/i;

function remoteParts(input) {
  const url = /^(https?|ssh|git):\/\/([^/\s]+)\/([^\s]+)$/i.exec(input);
  const scp = url ? null : /^[\w.-]+@([^:/\s]+):([^\s]+)$/.exec(input);
  if (!url && !scp) return null;
  const authority = url ? url[2].slice(url[2].lastIndexOf('@') + 1) : scp[1];
  const [name, port, extra] = authority.toLowerCase().split(':');
  if ((extra != null) || (port != null && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535))
    || !name.split('.').every((part) => LABEL.test(part))) return null;
  const scheme = url?.[1].toLowerCase() ?? 'ssh';
  if (port != null && (scheme === 'http' || (scheme === 'https' && Number(port) !== 443))) return null;
  const host = scheme === 'ssh' && name === 'ssh.github.com' ? 'github.com' : name;
  return { host, path: url ? url[3] : scp[2] };
}

function trustedProvider(host, forges) {
  if (host === 'github.com') return 'github';
  if (host === 'gitlab.com') return 'gitlab';
  const configured = forges && Object.hasOwn(forges, host) ? forges[host] : null;
  return configured === 'github' || configured === 'gitlab' ? configured : null;
}

function projectFor(parts, provider) {
  if (!Object.hasOwn(DEFAULT_HOSTS, provider)) return null;
  const repo = parts.path.replace(/\/$/, '').replace(/\.git$/, '');
  const path = repo.split('/');
  if (path.length < 2 || (provider === 'github' && path.length !== 2) || !path.every((part) => SEGMENT.test(part))) return null;
  return { provider, host: parts.host, repo };
}

export function projectFromOrigin(origin, forges) {
  const parts = remoteParts(origin.trim());
  if (!parts) return null;
  return projectFor(parts, trustedProvider(parts.host, forges));
}

export function manualProject(input, provider, on, forges) {
  if (!Object.hasOwn(DEFAULT_HOSTS, provider)) return null;
  const value = input.trim();
  const remote = remoteParts(value);
  if (remote && trustedProvider(remote.host, forges) !== provider) return null;
  const parts = remote ?? { path: value, host: DEFAULT_HOSTS[provider] };
  const project = projectFor(parts, provider);
  return project ? { ...project, on } : null;
}

function location(terminal, cwd) {
  const separator = terminal.indexOf('/');
  return { cwd, on: separator < 0 ? null : terminal.slice(0, separator) };
}

export function focusedFolder(focus, spaces, panes, terminals = []) {
  if (focus?.shown) {
    const shown = terminals.find((terminal) => terminal.address === focus.shown);
    const cwd = shown?.foreground?.cwd ?? panes.find((pane) => pane.terminal === focus.shown)?.cwd ?? shown?.cwd ?? null;
    return location(focus.shown, cwd);
  }
  const space = spaces.find((space) => space.id === focus?.space) ?? spaces.find((space) => space.active);
  const tab = focus?.tab ?? space?.tabs.find((tab) => tab.active)?.id;
  const usable = (pane) => pane.tab === tab && pane.terminal && pane.cwd;
  const source = focus?.terminal && focus.cwd ? focus
    : panes.find((pane) => pane.focused && usable(pane)) ?? panes.find(usable);
  return source ? location(source.terminal, source.cwd) : null;
}

export async function detectProject(where, exec, forges) {
  if (!where?.cwd) return null;
  const { cwd, on } = where;
  const options = { cwd, on, timeout: 5000 };
  const origin = await exec('git', ['remote', 'get-url', 'origin'], options);
  const project = origin.code === 0 ? projectFromOrigin(origin.stdout, forges) : null;
  if (!project) return null;
  const root = await exec('git', ['rev-parse', '--show-toplevel'], options);
  const folder = root.code === 0 ? root.stdout.trimEnd() : '';
  return { ...project, on, ...(folder ? { folder } : {}) };
}
