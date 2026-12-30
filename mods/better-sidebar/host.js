// Herdr interrupts a render after 50 ms, and every host read copies its whole answer
// into JS, which takes milliseconds. Inside framed() each read happens once; outside
// it (clicks, timers) the reads stay live.
import {
  spaces as readSpaces,
  panes as readPanes,
  agents as readAgentList,
  terminals as readTerminals,
  shared as readShared,
  theme as readTheme,
} from "herdr";

let frame = null;

function once(key, read) {
  if (!frame) return read();
  if (!frame.has(key)) frame.set(key, read());
  return frame.get(key);
}

export const spaces = () => once("spaces", readSpaces);
export const panes = () => once("panes", readPanes);
export const agents = () => once("agents", readAgentList);
export const terminals = () => once("terminals", readTerminals);
export const theme = () => once("theme", readTheme);
export const shared = (key) => once(`shared:${key}`, () => readShared(key));

export function framed(draw) {
  frame = new Map();
  try {
    return draw();
  } finally {
    frame = null;
  }
}
