const { desktopCapturer, screen } = require("electron");

const MAX_WIDTH = 1600;

/**
 * Captures the display the cursor is on as a JPEG data URL, scaled down so it
 * stays cheap to send. The image lives only in memory for one request.
 */
async function captureScreen() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = Math.min(1, MAX_WIDTH / (display.size.width * display.scaleFactor));
  const thumbnailSize = {
    width: Math.round(display.size.width * display.scaleFactor * scale),
    height: Math.round(display.size.height * display.scaleFactor * scale),
  };
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize });
  const source = sources.find((item) => item.display_id === String(display.id)) ?? sources[0];
  if (!source || source.thumbnail.isEmpty()) throw new Error("Could not capture the screen.");
  const jpeg = source.thumbnail.toJPEG(72);
  return { dataUrl: `data:image/jpeg;base64,${jpeg.toString("base64")}`, width: thumbnailSize.width, height: thumbnailSize.height };
}

module.exports = { captureScreen };
