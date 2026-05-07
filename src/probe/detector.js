const sharp = require('sharp');

const WHITE_THRESHOLD = 245;
const MIN_VISIBLE_RATIO = 0.001;

function isPixelNearlyWhite(r, g, b) {
  return r >= WHITE_THRESHOLD && g >= WHITE_THRESHOLD && b >= WHITE_THRESHOLD;
}

async function analyzeImage(imagePath) {
  const { data, info } = await sharp(imagePath)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const channels = info.channels;
  const totalPixels = info.width * info.height;
  let nonWhitePixels = 0;
  let luminanceSum = 0;
  let luminanceSqSum = 0;

  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (!isPixelNearlyWhite(r, g, b)) {
      nonWhitePixels += 1;
    }
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luminanceSum += y;
    luminanceSqSum += y * y;
  }

  const visibleRatio = totalPixels === 0 ? 0 : nonWhitePixels / totalPixels;
  const mean = totalPixels === 0 ? 0 : luminanceSum / totalPixels;
  const variance = totalPixels === 0 ? 0 : luminanceSqSum / totalPixels - mean * mean;

  return {
    totalPixels,
    nonWhitePixels,
    visibleRatio,
    variance,
    isLikelyBlank: visibleRatio < MIN_VISIBLE_RATIO && variance < 3,
  };
}

module.exports = { analyzeImage };
