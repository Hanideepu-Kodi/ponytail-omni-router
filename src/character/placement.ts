// Where the character stands on the stage. On each pose change while he
// talks, the "camera" cuts to a new spot: left or right, a little up or down,
// closer (bigger) or further (smaller), for a sense of depth. Idle, he stands
// centred at home.

export type Placement = {
  /** Horizontal offset, % of the character's own width (negative = left). */
  x: number;
  /** Vertical offset, % of the character's own height (negative = up). */
  y: number;
  /** 1 = home size; above is closer, below is further away. */
  scale: number;
};

export const HOME: Placement = { x: 0, y: 0, scale: 1 };

/**
 * Bounds keep his head in frame and his body on stage. Up is limited (the
 * frame crops close above the head); down shows more cardigan, which is fine.
 */
export const PLACEMENT_BOUNDS = {
  x: { min: 4, max: 9 },
  y: { min: -1, max: 4 },
  scale: { min: 0.9, max: 1.08 },
};

/** A move smaller than this in scale doesn't read as closer/further. */
const MIN_SCALE_STEP = 0.05;

const lerp = (min: number, max: number, t: number) => min + (max - min) * t;
const round = (value: number, places = 3) => Number(value.toFixed(places));

/**
 * The next spot after `previous`: always the other side of centre, a new
 * height, and a clearly different size. `random` returns values in [0, 1).
 */
export function nextPlacement(previous: Placement, random: () => number = Math.random): Placement {
  const { x, y, scale } = PLACEMENT_BOUNDS;
  const side = previous.x > 0 ? -1 : previous.x < 0 ? 1 : random() < 0.5 ? -1 : 1;
  const nextX = side * lerp(x.min, x.max, random());

  const nextY = lerp(y.min, y.max, random());

  let nextScale = lerp(scale.min, scale.max, random());
  if (Math.abs(nextScale - previous.scale) < MIN_SCALE_STEP) {
    // Push away from the previous size, toward whichever end has more room.
    const roomUp = scale.max - previous.scale;
    const roomDown = previous.scale - scale.min;
    nextScale = roomUp > roomDown ? previous.scale + MIN_SCALE_STEP : previous.scale - MIN_SCALE_STEP;
    nextScale = Math.min(scale.max, Math.max(scale.min, nextScale));
  }

  return { x: round(nextX, 2), y: round(nextY, 2), scale: round(nextScale) };
}

export function placementTransform(placement: Placement) {
  return `translate(${placement.x}%, ${placement.y}%) scale(${placement.scale})`;
}
