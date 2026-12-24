// One visual direction per layout. A layout sets it on the node it places this mod in
// (`props: { style: "B" }`); `orca` has none and follows the switcher in the footer menu.
import { props, shared } from "herdr";

export const STYLE_ORDER = ["A", "B", "C"];
export const STYLE_LABEL = { A: "Dense ledger", B: "Soft plates", C: "Color rail" };

export function styleName() {
  const s = (props()?.style ?? shared("ui.style") ?? "A");
  return STYLE_ORDER.includes(s) ? s : "A";
}

// Row height, corner and padding per direction, so one row builder serves all three.
export function rowShape(st) {
  return st === "A"
    ? { h: 24, r: 0, px: 6, gap: 6 }
    : st === "B"
      ? { h: 30, r: 10, px: 8, gap: 9 }
      : { h: 26, r: 4, px: 8, gap: 7 };
}

export function statusHue(t, status) {
  return status === "blocked" ? t.blocked : status === "done" ? t.success : status === "working" ? t.working : t.dim;
}

// A stable hue per space, so a row's colour says which space it lives in.
const HUES = ["accent", "success", "warning", "blocked", "working"];
export function spaceHue(t, name) {
  let h = 0;
  for (const c of String(name ?? "")) h = (h * 31 + c.codePointAt(0)) | 0;
  return t[HUES[Math.abs(h) % HUES.length]];
}
