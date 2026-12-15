// Compile once. Bare terms match partial words, quotes require whole words in one field.
export function queryTerms(query, whole = false) {
  const terms = [];
  for (const match of query.toLowerCase().matchAll(/"([^"]+)"|[^\s"]+/g)) {
    const value = (match[1] || match[0]).trim();
    if (!value) continue;
    if (!match[1] && !whole) {
      terms.push((text) => text.includes(value));
      continue;
    }
    const word = /[\p{L}\p{N}]/u;
    terms.push((text) => {
      for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + 1)) {
        if (!word.test(text[at - 1] || "") && !word.test(text[at + value.length] || "")) return true;
      }
      return false;
    });
  }
  return terms;
}

// Preserve the caller's order within each group, including ratings and hand picks.
export function exactFirst(items, query, text) {
  const exact = queryTerms(query, true);
  if (!exact.length) return items;
  const full = [], partial = [];
  for (const item of items) {
    const value = text(item);
    (exact.every(match => match(value)) ? full : partial).push(item);
  }
  return full.concat(partial);
}
