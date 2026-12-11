// Story page script model. A story is an ordered list of items the operator
// fires one at a time during filming. Pure helpers shared by story-page.js
// and the Node tests: no DOM access, and inputs are never modified.

const STORY_ITEM_TYPES = ["say", "animatedSay", "dance", "image", "sound", "eyes", "clearTablet", "comment", "move", "rotate"];
const MOVE_DIRECTIONS = ["forward", "backward", "left", "right"];
const MOVE_MAX_SECONDS = 10; // the bridge refuses longer moves
const MOVE_SPEEDS = [0.3, 0.6, 1]; // slow, normal, fast
const ROTATE_DIRECTIONS = ["left", "right"];
const STORY_NAME_MAX = 80;
const DEFAULT_EYE_COLOR = "#ffffff";
const EYE_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function emptyStory() {
  return { version: 1, name: "", eyeColor: DEFAULT_EYE_COLOR, items: [] };
}

function makeItem(type, id) {
  const item = { id, type, played: false };
  if (type === "say" || type === "animatedSay" || type === "comment") return { ...item, text: "" };
  if (type === "dance") return { ...item, motion: "" };
  if (type === "image") return { ...item, name: "", imageData: "" };
  // motion: optional dance that starts together with the sound
  if (type === "sound") return { ...item, name: "", audioData: "", motion: "" };
  if (type === "eyes") return { ...item, color: DEFAULT_EYE_COLOR };
  if (type === "clearTablet") return item;
  if (type === "move") return { ...item, direction: "forward", seconds: 2, speed: 0.6 };
  if (type === "rotate") return { ...item, direction: "left", degrees: 90 };
  throw new Error(`Unknown story item type "${type}"`);
}

function addItem(story, item) {
  return { ...story, items: [...story.items, item] };
}

function updateItem(story, id, changes) {
  return { ...story, items: story.items.map((item) => (item.id === id ? { ...item, ...changes } : item)) };
}

function removeItem(story, id) {
  const index = story.items.findIndex((item) => item.id === id);
  if (index < 0) return { story, removed: null };
  return {
    story: { ...story, items: story.items.filter((item) => item.id !== id) },
    removed: { item: story.items[index], index },
  };
}

function clampIndex(index, length) {
  return Math.max(0, Math.min(index, length));
}

function restoreItem(story, item, index) {
  const items = story.items.slice();
  items.splice(clampIndex(index, items.length), 0, item);
  return { ...story, items };
}

// toIndex is where the item ends up
function moveItem(story, id, toIndex) {
  const { story: without, removed } = removeItem(story, id);
  if (!removed) return story;
  return restoreItem(without, removed.item, toIndex);
}

// Puts a fresh copy of `item` (new id, not played) right after the item
// `afterId`, or at the end when there is no such item
function pasteItem(story, item, afterId, newId) {
  const copy = { ...item, id: newId, played: false };
  const index = story.items.findIndex((i) => i.id === afterId);
  return restoreItem(story, copy, index < 0 ? story.items.length : index + 1);
}

function resetMarks(story) {
  return { ...story, items: story.items.map((item) => ({ ...item, played: false })) };
}

function isMoveSeconds(value) {
  return typeof value === "number" && value > 0 && value <= MOVE_MAX_SECONDS;
}

function isRotateDegrees(value) {
  return typeof value === "number" && value > 0 && value <= 360;
}

// Returns the item with only its known fields, or null when the page could
// not safely render and play it
function validateItem(raw) {
  if (!raw || typeof raw !== "object" || !STORY_ITEM_TYPES.includes(raw.type)) return null;
  const played = raw.played === true;
  switch (raw.type) {
    case "say":
    case "animatedSay":
    case "comment":
      return typeof raw.text === "string" ? { type: raw.type, played, text: raw.text } : null;
    case "dance":
      return typeof raw.motion === "string" ? { type: raw.type, played, motion: raw.motion } : null;
    case "image": {
      const okImage = raw.imageData === "" || (typeof raw.imageData === "string" && raw.imageData.startsWith("data:image/"));
      return typeof raw.name === "string" && okImage
        ? { type: raw.type, played, name: raw.name, imageData: raw.imageData }
        : null;
    }
    case "sound": {
      const okAudio = raw.audioData === "" || (typeof raw.audioData === "string" && raw.audioData.startsWith("data:audio/"));
      return typeof raw.name === "string" && okAudio
        ? { type: raw.type, played, name: raw.name, audioData: raw.audioData,
            motion: typeof raw.motion === "string" ? raw.motion : "" }
        : null;
    }
    case "eyes":
      return typeof raw.color === "string" && EYE_COLOR_PATTERN.test(raw.color)
        ? { type: raw.type, played, color: raw.color.toLowerCase() }
        : null;
    case "clearTablet":
      return { type: raw.type, played };
    case "move":
      return MOVE_DIRECTIONS.includes(raw.direction) && isMoveSeconds(raw.seconds)
        ? { type: raw.type, played, direction: raw.direction, seconds: raw.seconds,
            speed: MOVE_SPEEDS.includes(raw.speed) ? raw.speed : 0.6 }
        : null;
    case "rotate":
      return ROTATE_DIRECTIONS.includes(raw.direction) && isRotateDegrees(raw.degrees)
        ? { type: raw.type, played, direction: raw.direction, degrees: raw.degrees }
        : null;
    default:
      return null;
  }
}

// A story name that is safe in a file name: no path or control characters
function cleanStoryName(name) {
  return String(name)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, STORY_NAME_MAX);
}

// "My story" -> "My story.json"; no name -> "pepper_story.json"
function storyFileName(name) {
  return (cleanStoryName(name) || "pepper_story") + ".json";
}

function validateStory(data, makeId) {
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.items)) {
    throw new Error("This is not a Pepper story file.");
  }
  const items = [];
  let dropped = 0;
  data.items.forEach((raw) => {
    const item = validateItem(raw);
    if (item) items.push({ id: makeId(), ...item });
    else dropped += 1;
  });
  const eyeColor = typeof data.eyeColor === "string" && EYE_COLOR_PATTERN.test(data.eyeColor)
    ? data.eyeColor
    : DEFAULT_EYE_COLOR;
  const name = typeof data.name === "string" ? cleanStoryName(data.name) : "";
  return { story: { version: 1, name, eyeColor, items }, dropped };
}

if (typeof module !== "undefined") {
  module.exports = {
    STORY_ITEM_TYPES,
    emptyStory,
    makeItem,
    addItem,
    updateItem,
    removeItem,
    restoreItem,
    moveItem,
    pasteItem,
    resetMarks,
    validateStory,
    cleanStoryName,
    isMoveSeconds,
    isRotateDegrees,
    storyFileName,
  };
}
