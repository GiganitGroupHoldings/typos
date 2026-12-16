const SWEEP = 90

export function fanAngle(index: number, count: number): number {
  return count < 2 ? 52 : (index / (count - 1)) * SWEEP
}

/** Радиус четверти круга с зазором между кнопками, в том числе при наведении. */
export function noteFanRadius(count: number): number {
  if (count < 2) return 188
  const halfStep = (fanAngle(1, count) * Math.PI) / 360
  return Math.max(188, Math.ceil(54 / (2 * Math.sin(halfStep))))
}
