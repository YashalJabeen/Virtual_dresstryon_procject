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
  const tips = [8, 12, 16, 20];
  const joints = [6, 10, 14, 18];
  return tips.filter((tip, index) => hand[tip].y < hand[joints[index]].y).length >= 3;
}

export function getSwipeDirection(startX, currentX, threshold = 0.22) {
  const distance = currentX - startX;
  if (Math.abs(distance) < threshold) return null;
  return distance < 0 ? "next" : "previous";
}
