/** Reports size changes of an element. Returns a function that stops watching. */
export function watchResize(
  element: Element,
  onResize: (width: number, height: number) => void
): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {};

  const observer = new ResizeObserver((entries) => {
    if (entries.length === 0) return;
    const { width, height } = entries[0].contentRect;
    onResize(width, height);
  });
  observer.observe(element);
  return () => observer.disconnect();
}
