// One visual direction per layout. A layout sets it on the node it places this mod in
// (`props: { style: "B2" }`); `orca` has none and follows the switcher in the footer menu.
import { props } from "herdr";
import { shared } from "../host.js";

export const STYLE_ORDER = ["A", "B1", "B2", "B3", "C"];
export const STYLE_LABEL = {
  A: "Dense ledger",
  B1: "Framed card",
  B2: "Liquid glass",
  B3: "Quiet rule",
  C: "Color rail",
};

export function styleName() {
  const s = props()?.style ?? shared("ui.style") ?? "A";
  return STYLE_ORDER.includes(s) ? s : "A";
}

// Rows and tabs follow the family, panes follow the variant: B1, B2 and B3 all keep B's
// soft row shape and pill tab, and differ in the frame around a pane and in the palette.
export function family(st) {
  return String(st)[0];
}

export function rowShape(st) {
  const fam = family(st);
  return fam === "A"
    ? { h: 24, r: 0, px: 6, gap: 6 }
    : fam === "B"
      ? { h: 30, r: 10, px: 8, gap: 9 }
      : { h: 26, r: 4, px: 8, gap: 7 };
}

export function tint(t) {
  // The layout theme owns colour. A second palette here masked every theme change,
  // which is why a recolour used to look like two changed borders.
  return t;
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

// A search box that knows nothing about word breaks: "tripwide" finds "trip wide".
export function matches(query, fields) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  const flat = q.replace(/[^a-z0-9]/g, "");
  return fields.some((f) => {
    const v = String(f ?? "").toLowerCase();
    return v.includes(q) || (flat && v.replace(/[^a-z0-9]/g, "").includes(flat));
  });
}
