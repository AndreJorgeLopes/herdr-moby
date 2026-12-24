export function createIssueDialog({ openOverlay, closeOverlay }) {
  let active;
  function close() {
    if (active) closeOverlay(active);
    active = undefined;
  }
  return {
    close,
    open(project) {
      close();
      active = openOverlay({ mod: 'forge-issues', kind: 'dialog', width: 0.94, height: 0.9, props: project });
    },
  };
}
