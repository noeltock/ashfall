// One revision chain per document. A slow response only advances its own draft.
export async function api(path, data, file) {
  const options = data === undefined ? {} : {
    method: "POST",
    headers: { "X-Studio": "1", "Content-Type": file ? "application/octet-stream" : "application/json" },
    body: file || JSON.stringify(data),
  };
  const response = await fetch("/api/field/" + path, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.error || "Could not reach the studio."), { status: response.status });
  return body;
}

export const uid = () => crypto.randomUUID();
export function drafts(initial, notify, request = api) {
  const docs = new Map(initial.map(d => [d.id, d]));
  const pending = new Map();
  function edit(doc, delay = 450) {
    docs.set(doc.id, doc);
    const entry = pending.get(doc.id) || {};
    pending.set(doc.id, entry);
    clearTimeout(entry.timer);
    entry.changed = true;
    doc.saved = Date.now() / 1000;
    if (!entry.error) entry.timer = setTimeout(() => flush(doc.id).catch(() => {}), delay);
    notify();
  }
  async function flush(id) {
    const entry = pending.get(id);
    if (!entry) return;
    if (entry.busy) return entry.busy;
    clearTimeout(entry.timer);
    entry.busy = (async () => {
      try {
        entry.error = null;
        do {
          const doc = docs.get(id);
          entry.changed = false;
          const saved = await request("save", structuredClone(doc));
          doc.rev = saved.rev;
          if (!entry.changed) doc.saved = saved.saved;
        } while (entry.changed);
        pending.delete(id);
      } catch (error) {
        entry.error = error;
        throw error;
      } finally {
        entry.busy = null;
        notify();
      }
    })();
    return entry.busy;
  }
  return {
    docs, pending, edit, flush,
    get: id => docs.get(id),
    list: kind => [...docs.values()].filter(d => d.kind === kind).sort((a, b) => b.saved - a.saved),
    create(kind, props = {}) {
      const doc = { kind, id: uid(), title: "", brief: "", scenes: [], ...props };
      edit(doc, 0);
      return doc;
    },
    async fork(id) {
      const doc = docs.get(id);
      const copy = { ...structuredClone(doc), id: uid(), rev: 0, title: (doc.title || "Untitled") + " · Copy" };
      await flushCopy(copy);
      pending.delete(id);
      // Reload the authoritative version before allowing further edits to the original.
      const refreshed = await request("workspace");
      const current = refreshed.docs.find(d => d.id === id);
      if (current) docs.set(id, current);
      notify();
      return copy;
    },
  };
  async function flushCopy(copy) {
    const saved = await request("save", copy);
    docs.set(copy.id, saved);
  }
}
