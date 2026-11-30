const TOKEN = /\{\{\s*[a-z][a-z0-9_]*\s*\}\}/gi;
const owned = new Map<HTMLElement, Range[]>();

function paint() {
  if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight === 'undefined') return;
  CSS.highlights.set('mf-token', new Highlight(...[...owned.values()].flat()));
}

/** Colours {{variables}} inside an editor without changing its content. Returns a cleanup. */
export function highlightTokens(root: HTMLElement): () => void {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    for (const m of (n.textContent ?? '').matchAll(TOKEN)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      ranges.push(r);
    }
  }
  owned.set(root, ranges);
  paint();
  return () => {
    owned.delete(root);
    paint();
  };
}
