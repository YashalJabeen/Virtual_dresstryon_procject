import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyHandGesture,
  createGestureState,
  getGarmentForGesture,
  getGarmentPosition,
  isClosedFist,
  isOpenPalm,
  updateGestureState,
} from "./tracking.js";

test("positions a garment between visible shoulders and hips in a mirrored camera frame", () => {
  const landmarks = Array.from({ length: 25 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  landmarks[11] = { x: 0.6, y: 0.3, visibility: 1 };
  landmarks[12] = { x: 0.4, y: 0.3, visibility: 1 };
  landmarks[23] = { x: 0.58, y: 0.62, visibility: 1 };
  landmarks[24] = { x: 0.42, y: 0.62, visibility: 1 };
  const video = { videoWidth: 640, videoHeight: 480 };
  const stage = { getBoundingClientRect: () => ({ width: 400, height: 400 }) };

  const position = getGarmentPosition(landmarks, video, stage);

  assert.ok(Math.abs(parseFloat(position.left) - 106.13) < 0.1);
  assert.ok(Math.abs(parseFloat(position.top) - 86.21) < 0.1);
  assert.ok(Math.abs(parseFloat(position.height) - 281.6) < 0.1);
  assert.equal(position.transform, "rotate(0deg)");
});

test("keeps a tilted shoulder line aligned instead of flipping the garment", () => {
  const landmarks = Array.from({ length: 25 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  landmarks[11] = { x: 0.6, y: 0.32, visibility: 1 };
  landmarks[12] = { x: 0.4, y: 0.28, visibility: 1 };
  landmarks[23] = { x: 0.58, y: 0.62, visibility: 1 };
  landmarks[24] = { x: 0.42, y: 0.62, visibility: 1 };
  const video = { videoWidth: 640, videoHeight: 480 };
  const stage = { getBoundingClientRect: () => ({ width: 400, height: 400 }) };

  const position = getGarmentPosition(landmarks, video, stage);
  const angle = parseFloat(position.transform.match(/-?\d+(?:\.\d+)?/)[0]);

  assert.ok(angle < 0 && angle > -20);
});

test("does not position a garment when a shoulder or hip is not visible", () => {
  const landmarks = Array.from({ length: 25 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  landmarks[23].visibility = 0.1;

  assert.equal(
    getGarmentPosition(landmarks, { videoWidth: 640, videoHeight: 480 }, {
      getBoundingClientRect: () => ({ width: 400, height: 400 }),
    }),
    null,
  );
});

test("recognizes an open palm from extended fingers", () => {
  const hand = Array.from({ length: 21 }, () => ({ y: 0.6 }));
  for (const index of [8, 12, 16, 20]) hand[index].y = 0.2;

  assert.equal(isOpenPalm(hand), true);
  hand[8].y = 0.8;
  hand[12].y = 0.8;
  assert.equal(isOpenPalm(hand), false);
});

test("recognizes an open palm when the fingers point sideways", () => {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  hand[9] = { x: 0.7, y: 0.5 };
  hand[2] = { x: 0.65, y: 0.5 };
  hand[4] = { x: 0.4, y: 0.3 };
  hand[5] = { x: 0.7, y: 0.5 };
  for (const joint of [6, 10, 14, 18]) hand[joint] = { x: 0.74, y: 0.5 };
  for (const tip of [8, 12, 16, 20]) hand[tip] = { x: 0.84, y: 0.5 };

  assert.equal(isOpenPalm(hand), true);
  hand[8] = { x: 0.7, y: 0.5 };
  hand[12] = { x: 0.7, y: 0.5 };
  assert.equal(isOpenPalm(hand), false);

  for (const tip of [8, 12, 16]) hand[tip] = { x: 0.84, y: 0.5 };
  hand[4] = { x: 0.65, y: 0.5 };
  assert.equal(isOpenPalm(hand), true);
});

test("recognizes four extended fingers with a relaxed extension and folded thumb", () => {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  hand[0] = { x: 0.5, y: 0.8 };
  hand[9] = { x: 0.5, y: 0.5 };
  hand[2] = { x: 0.6, y: 0.55 };
  hand[4] = { x: 0.55, y: 0.55 };
  for (const joint of [6, 10, 14, 18]) hand[joint] = { x: 0.5, y: 0.4 };
  for (const tip of [8, 12, 16, 20]) hand[tip] = { x: 0.5, y: 0.382 };

  assert.equal(isOpenPalm(hand), true);
  hand[20] = { x: 0.5, y: 0.4 };
  assert.equal(isOpenPalm(hand), false);
});

test("does not mistake a three-finger pose for an open palm", () => {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  hand[0] = { x: 0.5, y: 0.8 };
  hand[9] = { x: 0.5, y: 0.5 };
  hand[2] = { x: 0.3, y: 0.5 };
  hand[4] = { x: 0.1, y: 0.5 };
  hand[5] = { x: 0.5, y: 0.5 };
  for (const joint of [6, 10, 14, 18]) hand[joint] = { x: 0.5, y: 0.4 };
  for (const tip of [8, 12, 16]) hand[tip] = { x: 0.5, y: 0.2 };
  hand[20] = { x: 0.5, y: 0.48 };

  assert.equal(isOpenPalm(hand), false);
});

test("classifies open palms and fists consistently across camera-frame positions", () => {
  const openHand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  openHand[9] = { x: 0.7, y: 0.5 };
  openHand[2] = { x: 0.65, y: 0.5 };
  openHand[4] = { x: 0.4, y: 0.3 };
  openHand[5] = { x: 0.7, y: 0.5 };
  for (const joint of [6, 10, 14, 18]) openHand[joint] = { x: 0.74, y: 0.5 };
  for (const tip of [8, 12, 16, 20]) openHand[tip] = { x: 0.84, y: 0.5 };

  const fistHand = openHand.map(({ x, y }) => ({ x, y }));
  fistHand[4] = { x: 0.65, y: 0.5 };
  for (const tip of [8, 12, 16, 20]) fistHand[tip] = { x: 0.7, y: 0.5 };

  for (const [offsetX, offsetY] of [[0, 0], [-0.39, -0.29], [0.16, -0.29], [-0.39, 0.5], [0.16, 0.5]]) {
    const move = (hand) => hand.map(({ x, y }) => ({ x: x + offsetX, y: y + offsetY }));
    assert.equal(classifyHandGesture(move(openHand)), "open");
    assert.equal(classifyHandGesture(move(fistHand)), "fist");
  }
});

test("recognizes a fist when the fingers curl sideways", () => {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  hand[9] = { x: 0.7, y: 0.5 };
  hand[2] = { x: 0.65, y: 0.5 };
  hand[4] = { x: 0.65, y: 0.5 };
  hand[5] = { x: 0.7, y: 0.5 };
  for (const joint of [6, 10, 14, 18]) hand[joint] = { x: 0.74, y: 0.5 };
  for (const tip of [8, 12, 16, 20]) hand[tip] = { x: 0.7, y: 0.5 };

  assert.equal(isClosedFist(hand), true);
  for (const tip of [8, 12, 16]) hand[tip] = { x: 0.84, y: 0.5 };
  assert.equal(isClosedFist(hand), false);

  for (const tip of [8, 12, 16, 20]) hand[tip] = { x: 0.7, y: 0.5 };
  hand[4] = { x: 0.4, y: 0.3 };
  assert.equal(isClosedFist(hand), false);
});

test("rejects ambiguous or incomplete hand poses", () => {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  hand[9] = { x: 0.7, y: 0.5 };
  for (const joint of [6, 10, 14, 18]) hand[joint] = { x: 0.74, y: 0.5 };
  hand[8] = { x: 0.84, y: 0.5 };
  hand[12] = { x: 0.84, y: 0.5 };

  assert.equal(classifyHandGesture(hand), null);
  hand[20] = undefined;
  assert.equal(classifyHandGesture(hand), null);
});

test("open palms move one item up and fists move one item down from the current selection", () => {
  const first = { id: "garment-1" };
  const second = { id: "garment-2" };
  const third = { id: "garment-3" };
  const collection = [first, second, third];

  assert.equal(getGarmentForGesture(collection, "open"), first);
  assert.equal(getGarmentForGesture(collection, "fist"), first);
  assert.equal(getGarmentForGesture(collection, "open", third.id), second);
  assert.equal(getGarmentForGesture(collection, "fist", first.id), second);
  assert.equal(getGarmentForGesture(collection, "open", first.id), first);
  assert.equal(getGarmentForGesture(collection, "fist", third.id), third);
  assert.equal(getGarmentForGesture(collection, "unknown"), null);
  assert.equal(getGarmentForGesture([], "fist"), null);
});

test("confirms sustained gestures once and ignores brief classification noise", () => {
  const state = createGestureState();
  assert.equal(updateGestureState(state, "open", 0), null);
  assert.equal(updateGestureState(state, null, 100), null);
  assert.equal(updateGestureState(state, "fist", 200), null);
  assert.equal(updateGestureState(state, "fist", 300), null);
  assert.equal(updateGestureState(state, "fist", 400), null);
  assert.equal(updateGestureState(state, "fist", 500), "fist");
  assert.equal(updateGestureState(state, "fist", 600), null);
  assert.equal(updateGestureState(state, "fist", 700), null);
});

test("confirms open palms quickly while preserving the existing fist debounce", () => {
  const state = createGestureState();
  assert.equal(updateGestureState(state, "open", 0), null);
  assert.equal(updateGestureState(state, "open", 100), "open");
  assert.equal(updateGestureState(state, "open", 200), null);

  const fistState = createGestureState();
  assert.equal(updateGestureState(fistState, "fist", 0), null);
  assert.equal(updateGestureState(fistState, "fist", 100), null);
  assert.equal(updateGestureState(fistState, "fist", 200), null);
  assert.equal(updateGestureState(fistState, "fist", 300), "fist");
});

test("requires a short neutral pose before accepting the same gesture again", () => {
  const state = createGestureState();
  assert.equal(updateGestureState(state, "open", 0), null);
  assert.equal(updateGestureState(state, "open", 100), "open");
  assert.equal(updateGestureState(state, null, 200), null);
  assert.equal(updateGestureState(state, null, 300), null);
  assert.equal(updateGestureState(state, null, 500), null);
  assert.equal(updateGestureState(state, "open", 600), null);
  assert.equal(updateGestureState(state, "open", 700), "open");
});

test("does not rearm a held gesture when hand tracking is briefly lost", () => {
  const state = createGestureState();
  assert.equal(updateGestureState(state, "open", 0), null);
  assert.equal(updateGestureState(state, "open", 100), "open");
  assert.equal(updateGestureState(state, "lost", 200), null);
  assert.equal(updateGestureState(state, "lost", 600), null);
  assert.equal(updateGestureState(state, "open", 700), null);
  assert.equal(updateGestureState(state, "open", 800), null);
});
