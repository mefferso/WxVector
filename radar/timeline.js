export function loopFrames(frames, minutes) {
  const latest = frames.at(-1);
  if (!latest) return [];
  return frames.filter(item => item.time >= latest.time - minutes * 60_000);
}

export function chooseCut(cuts, product, preferred, initial = false) {
  const available = cuts.filter(cut => cut.products[product]);
  if (!available.length) return null;
  if (!preferred || initial) return available.reduce((a, b) => b.angle < a.angle - 0.24 ? b : a);
  const same = available.find(cut => cut.index === preferred.index && Math.abs(cut.angle - preferred.angle) <= 0.17);
  if (same) return same;
  return [...available].sort((a, b) => Math.abs(a.angle - preferred.angle) - Math.abs(b.angle - preferred.angle))
    .find(cut => Math.abs(cut.angle - preferred.angle) <= 0.17) || null;
}
