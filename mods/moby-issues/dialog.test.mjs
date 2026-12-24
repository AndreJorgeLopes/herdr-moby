import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createIssueDialog } from './dialog.js';

test('replaces the prior Forge Issues dialog with the selected project', () => {
  const visible = new Map();
  let nextId = 0;
  const dialog = createIssueDialog({
    openOverlay(spec) { const id = `overlay-${++nextId}`; visible.set(id, spec); return id; },
    closeOverlay(id) { visible.delete(id); },
  });
  dialog.open({ provider: 'github', host: 'github.com', repo: 'owner/repo', on: null });
  dialog.open({ provider: 'gitlab', host: 'gitlab.com', repo: 'group/project', on: 'work' });
  assert.deepEqual([...visible], [['overlay-2', {
    mod: 'forge-issues', kind: 'dialog', width: 0.94, height: 0.9,
    props: { provider: 'gitlab', host: 'gitlab.com', repo: 'group/project', on: 'work' },
  }]]);
  dialog.close();
  assert.equal(visible.size, 0);
});
