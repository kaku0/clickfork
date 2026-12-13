// Playwright serializes this function into the app. It is also embedded in
// test drafts for controls with nested labels, so it must be self-contained.
export function labelPoint(element: Element, label: string) {
  if (!(element instanceof HTMLElement)) return;
  const outer = element.getBoundingClientRect();
  if (Math.abs(outer.width - element.offsetWidth) > 1 || Math.abs(outer.height - element.offsetHeight) > 1)
    return;
  const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (text.nextNode()) {
    const node = text.currentNode;
    if (node.textContent?.replace(/\s+/g, " ").trim() !== label) continue;
    if (node.parentElement?.closest('[hidden],[inert],[aria-hidden="true"]')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.width < 2 || rect.height < 2) continue;
      const x = rect.left - outer.left - element.clientLeft + rect.width / 2;
      const y = rect.top - outer.top - element.clientTop + rect.height / 2;
      if (x > 0 && y > 0 && x < element.clientWidth && y < element.clientHeight) return { x, y };
    }
  }
}
