// Where the formatted view's "Comentar seleção" chip goes. Pure.
//
// The pointer's release and the preview box's size come in window px (event positions and
// on_size_change), while .left()/.top() take the px a script writes: divided by settings().zoom.
// The chip (about 150 x 26) sits just below and left of the release, inside the box, so a
// selection near the bottom or the right edge can still be commented.
//
// release: { x, y }, window px, relative to the box. box: { width, height }, window px, 0 or
// missing while unknown. zoom: settings().zoom. -> { left, top }, in the px a script writes.
export function chipSpot(release, box, zoom) {
  const z = Number(zoom) > 0 ? Number(zoom) : 1;
  const x = release.x / z;
  const y = release.y / z;
  const width = (box?.width ?? 0) / z || 400;
  const height = (box?.height ?? 0) / z || Infinity;
  const left = Math.max(8, Math.min(x - 20, width - 150));
  const top = Math.max(0, Math.min(Math.max(4, y + 10), height - 30));
  return { left: Math.round(left), top: Math.round(top) };
}
