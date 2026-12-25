export function getGarmentPosition(landmarks, videoElement, stageElement) {
  const required = [11, 12, 23, 24].map((index) => landmarks[index]);
  if (required.some((point) => !point || (point.visibility ?? 1) < 0.35)) return null;

  const stage = stageElement.getBoundingClientRect();
  const videoWidth = videoElement.videoWidth;
  const videoHeight = videoElement.videoHeight;
  if (!stage.width || !stage.height || !videoWidth || !videoHeight) return null;

  const scale = Math.max(stage.width / videoWidth, stage.height / videoHeight);
  const offsetX = (stage.width - videoWidth * scale) / 2;
  const offsetY = (stage.height - videoHeight * scale) / 2;
  const point = (landmark) => ({
    x: offsetX + (1 - landmark.x) * videoWidth * scale,
    y: offsetY + landmark.y * videoHeight * scale,
  });
  const firstShoulder = point(landmarks[11]);
  const secondShoulder = point(landmarks[12]);
  const leftShoulder = firstShoulder.x < secondShoulder.x ? firstShoulder : secondShoulder;
  const rightShoulder = firstShoulder.x < secondShoulder.x ? secondShoulder : firstShoulder;
  const firstHip = point(landmarks[23]);
  const secondHip = point(landmarks[24]);
  const shoulderWidth = Math.hypot(rightShoulder.x - leftShoulder.x, rightShoulder.y - leftShoulder.y);
  const shoulderY = (leftShoulder.y + rightShoulder.y) / 2;
  const hipY = (firstHip.y + secondHip.y) / 2;
  const height = Math.max(shoulderWidth * 2.15, (hipY - shoulderY) * 2.2);
  const width = height * (2 / 3);
  const centerX = (leftShoulder.x + rightShoulder.x) / 2;
  const angle = Math.atan2(rightShoulder.y - leftShoulder.y, rightShoulder.x - leftShoulder.x) * (180 / Math.PI);

  return {
    left: `${centerX - width / 2}px`,
    top: `${shoulderY - height * 0.12}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: `rotate(${angle}deg)`,
  };
}

export function isOpenPalm(hand) {
  const extensions = getFingerExtensions(hand);
  return extensions.length === 4 && extensions.every((extension) => extension > 0.05);
}

export function isClosedFist(hand) {
  const extensions = getFingerExtensions(hand);
  const thumbExtension = getThumbExtension(hand);
  return extensions.length === 4
    && (!Number.isFinite(hand?.[0]?.x) || thumbExtension <= 0.05)
    && extensions.every((extension) => extension <= -0.05);
}

export function classifyHandGesture(hand) {
  if (isClosedFist(hand)) return "fist";
  if (isOpenPalm(hand)) return "open";
  return null;
}

export function getGarmentForGesture(collection, gesture, selectedId = null) {
  if (!Array.isArray(collection) || !collection.length) return null;
  const direction = gesture === "open" ? -1 : gesture === "fist" ? 1 : 0;
  if (!direction) return null;

  const selectedIndex = collection.findIndex((garment) => garment.id === selectedId);
  if (selectedIndex < 0) return collection[0];

  const nextIndex = Math.max(0, Math.min(collection.length - 1, selectedIndex + direction));
  return collection[nextIndex];
}

export function createGestureState() {
  return {
    candidate: null,
    candidateSince: 0,
    candidateFrames: 0,
    active: null,
    neutralSince: null,
  };
}

export function updateGestureState(state, gesture, timestamp) {
  if (gesture === "lost") {
    state.candidate = null;
    state.candidateFrames = 0;
    state.neutralSince = null;
    return null;
  }

  if (gesture === null || gesture === "neutral") {
    state.candidate = null;
    state.candidateFrames = 0;
    if (state.active && state.neutralSince === null) state.neutralSince = timestamp;
    if (state.active && timestamp - state.neutralSince >= 300) state.active = null;
    return null;
  }

  state.neutralSince = null;
  if (gesture === state.active) {
    state.candidate = null;
    state.candidateFrames = 0;
    return null;
  }

  if (gesture !== state.candidate) {
    state.candidate = gesture;
    state.candidateSince = timestamp;
    state.candidateFrames = 1;
  } else {
    state.candidateFrames += 1;
  }

  const requiredFrames = gesture === "open" ? 2 : 4;
  const requiredDuration = gesture === "open" ? 100 : 250;
  if (state.candidateFrames < requiredFrames || timestamp - state.candidateSince < requiredDuration) return null;

  state.active = gesture;
  state.candidate = null;
  state.candidateFrames = 0;
  return gesture;
}

function getFingerExtensions(hand) {
  if (!Array.isArray(hand) || hand.length < 21) return [];
  const wrist = hand?.[0];
  const palm = hand?.[9];
  if (!wrist || !palm) return [];

  const tips = [8, 12, 16, 20];
  const joints = [6, 10, 14, 18];
  const landmarks = [wrist, palm, ...tips.map((index) => hand[index]), ...joints.map((index) => hand[index])];
  if (landmarks.some((point) => !point || !Number.isFinite(point.y))) return [];
  const palmX = palm.x - wrist.x;
  const palmY = palm.y - wrist.y;
  const palmLength = Math.hypot(palmX, palmY);
  if (landmarks.every((point) => point.x === undefined)) {
    return tips.map((tip, index) => {
      const tipY = hand[tip]?.y;
      const jointY = hand[joints[index]]?.y;
      return jointY - tipY;
    });
  }

  if (!landmarks.every((point) => Number.isFinite(point.x)) || palmLength < 0.025) return [];
  return tips.map((tipIndex, index) => {
    const tip = hand[tipIndex];
    const joint = hand[joints[index]];
    const extension = ((tip.x - joint.x) * palmX + (tip.y - joint.y) * palmY) / (palmLength * palmLength);
    return extension;
  });
}

function getThumbExtension(hand) {
  const wrist = hand?.[0];
  const palm = hand?.[9];
  const thumbBase = hand?.[2];
  const thumbTip = hand?.[4];
  const indexBase = hand?.[5];
  const points = [wrist, palm, thumbBase, thumbTip, indexBase];
  if (points.some((point) => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;

  const palmLength = Math.hypot(palm.x - wrist.x, palm.y - wrist.y);
  if (palmLength < 0.025) return null;
  const distanceToIndexBase = (point) => Math.hypot(point.x - indexBase.x, point.y - indexBase.y);
  return (distanceToIndexBase(thumbTip) - distanceToIndexBase(thumbBase)) / palmLength;
}
