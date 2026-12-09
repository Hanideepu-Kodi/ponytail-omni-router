import assert from "node:assert/strict";
import test from "node:test";
import { HOME, nextPlacement, PLACEMENT_BOUNDS, placementTransform, type Placement } from "./placement.ts";

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

test("every placement stays inside the stage bounds", () => {
  const random = seeded(7);
  let placement: Placement = HOME;
  for (let i = 0; i < 500; i += 1) {
    placement = nextPlacement(placement, random);
    assert.ok(Math.abs(placement.x) >= PLACEMENT_BOUNDS.x.min && Math.abs(placement.x) <= PLACEMENT_BOUNDS.x.max);
    assert.ok(placement.y >= PLACEMENT_BOUNDS.y.min && placement.y <= PLACEMENT_BOUNDS.y.max);
    assert.ok(placement.scale >= PLACEMENT_BOUNDS.scale.min && placement.scale <= PLACEMENT_BOUNDS.scale.max);
  }
});

test("each move crosses to the other side of centre", () => {
  const random = seeded(42);
  let placement = nextPlacement(HOME, random);
  for (let i = 0; i < 100; i += 1) {
    const next = nextPlacement(placement, random);
    assert.equal(Math.sign(next.x), -Math.sign(placement.x));
    placement = next;
  }
});

test("each move changes size enough to read as closer or further", () => {
  const random = seeded(3);
  let placement: Placement = HOME;
  for (let i = 0; i < 300; i += 1) {
    const next = nextPlacement(placement, random);
    assert.ok(Math.abs(next.scale - placement.scale) >= 0.049, `${placement.scale} -> ${next.scale}`);
    placement = next;
  }
});

test("home is centred at full size", () => {
  assert.equal(placementTransform(HOME), "translate(0%, 0%) scale(1)");
});
