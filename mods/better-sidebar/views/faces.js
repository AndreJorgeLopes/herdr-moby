// A name the person did not write still gets a face, so a row is found by shape, not by word.
// A name that already opens with an emoji keeps it. The footer of the sidebar, the agents
// panel and the spaces rows share this, so one label never wears two faces.

const HAS_EMOJI = /^[\p{Extended_Pictographic}]/u;
const FACES = [
  [/(template|whatsapp|message|msg)/i, "💬"],
  [/(release|deploy|rollout|production|prod)/i, "🚀"],
  [/(monitor|alert|datadog|radar|watch)/i, "🛰️"],
  [/(diagnos|fix|debug|bug|error|fail|retention)/i, "🩺"],
  [/(terraform|infra|schema|migration)/i, "🧱"],
  [/(key|auth|token|secret|credential|sign)/i, "🔑"],
  [/(test|spec|canary|verify|qa)/i, "🧪"],
  [/(plan|spike|doc|write|draft)/i, "📄"],
  [/(review|thread|mr|pr)\b/i, "🧵"],
  [/(search|find|explore|research|index|atlas)/i, "🔎"],
  [/(standup|summary|recap|report|tldr)/i, "📋"],
  [/(herdr|omp|speech|voice|config|setup|bind)/i, "🛠️"],
  [/(contact|number|line|phone|bsuid|twilio)/i, "📞"],
  [/(trip|travel|flight|move|transfer)/i, "✈️"],
  [/(agent|session|tab|orchestr|spawn)/i, "🧩"],
  [/(screen|display|flicker|refresh)/i, "🖥️"],
];

export function face(name) {
  if (!name || HAS_EMOJI.test(name.trim())) return "";
  return (FACES.find(([re]) => re.test(name)) ?? [null, "🗂️"])[1];
}

export function faced(name) {
  const f = face(name);
  return f ? `${f} ${name}` : name;
}

// omp puts its own prompt glyph and a spinner in front of the session title: "π > 📋 STAND: …".
const SESSION_PREFIX = /^[\s\u03c0\u2300-\u23ff\u2800-\u28ff]*[>›»]?\s*/u;
export function sessionTitle(text) {
  const raw = (text ?? "").trim();
  return raw.replace(SESSION_PREFIX, "").trim() || raw;
}
