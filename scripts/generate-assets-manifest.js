// scripts/generate-assets-manifest.js
'use strict';

const fs = require('fs');
const path = require('path');

let mm = null;
try { mm = require('music-metadata'); } catch (e) { /* optional */ }

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_ROOT = process.env.PUBLIC_ROOT || path.resolve(PROJECT_ROOT, 'public');
const BASE_DIR = process.env.BASE_DIR || path.resolve(PUBLIC_ROOT, 'backgrounds');

const IMAGES_DIR = process.env.IMAGES_DIR || path.resolve(BASE_DIR, 'images');
const AUDIO_DIR = process.env.AUDIO_DIR || path.resolve(BASE_DIR, 'audios');
const VIDEOS_DIR = process.env.VIDEOS_DIR || path.resolve(BASE_DIR, 'videos');
const STICKERS_DIR = process.env.STICKERS_DIR || path.resolve(BASE_DIR, 'stickers'); // new stickers dir

const IMAGES_MANIFEST = process.env.IMAGES_MANIFEST || path.resolve(IMAGES_DIR, 'manifest.json');
const AUDIO_MANIFEST = process.env.AUDIO_MANIFEST || path.resolve(AUDIO_DIR, 'manifest.json');
const VIDEOS_MANIFEST = process.env.VIDEOS_MANIFEST || path.resolve(VIDEOS_DIR, 'manifest.json');
const STICKERS_MANIFEST = process.env.STICKERS_MANIFEST || path.resolve(STICKERS_DIR, 'manifest.json'); // new stickers manifest

const RECURSIVE = process.env.RECURSIVE === 'false' ? false : true;
const FORCE = process.env.FORCE === 'false' ? false : true;

const IMAGE_EXTS = (process.env.IMAGE_EXTS || 'jpg,jpeg,png,webp,avif,gif').split(',').map(s => s.trim().toLowerCase());
const AUDIO_EXTS = (process.env.AUDIO_EXTS || 'mp3,ogg,wav,m4a,mp4,flac').split(',').map(s => s.trim().toLowerCase());
const VIDEO_EXTS = (process.env.VIDEO_EXTS || 'mp4,webm,ogg,mov,mkv').split(',').map(s => s.trim().toLowerCase());
const STICKER_EXTS = (process.env.STICKER_EXTS || 'png').split(',').map(s => s.trim().toLowerCase()); // stickers default to png

function isExt(filename, exts) {
  return exts.includes(path.extname(filename).slice(1).toLowerCase());
}

function walkSync(dir, list = []) {
  if (!fs.existsSync(dir)) return list;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (RECURSIVE) walkSync(full, list);
      continue;
    }
    if (e.isFile()) list.push(full);
  }
  return list;
}

function publicUrl(filePath) {
  const rel = path.relative(PUBLIC_ROOT, filePath).replace(/\\/g, '/');
  const encoded = rel
    .split('/')
    .map(seg => encodeURIComponent(seg))
    .join('/');
  return encoded.startsWith('/') ? encoded : '/' + encoded;
}

function makeAltFromName(name) {
  return name
    .replace(/[-_]+/g, ' ')
    .replace(/\.[^/.]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, c => c.toUpperCase());
}

async function extractAudioMetadata(filePath) {
  const entry = { title: makeAltFromName(path.basename(filePath)), artist: '', duration: null };
  if (!mm) return entry;
  try {
    const meta = await mm.parseFile(filePath, { duration: true });
    if (meta && meta.common) {
      entry.title = meta.common.title || entry.title;
      entry.artist = meta.common.artist || '';
    }
    if (meta && meta.format && typeof meta.format.duration === 'number') {
      entry.duration = Math.round(meta.format.duration);
    }
  } catch (err) {
    // ignore metadata errors
  }
  return entry;
}

function atomicWriteSync(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, data, 'utf8');
  fs.renameSync(tmp, filePath);
}

/**
 * Merge two arrays of entries by `src`. If existing entries contain extra keys,
 * they are preserved and merged with new entry fields (new fields override).
 */
function mergeBySrc(oldArr = [], newArr = []) {
  const map = new Map();
  oldArr.forEach(i => map.set(i.src, i));
  newArr.forEach(i => map.set(i.src, { ...map.get(i.src), ...i }));
  return Array.from(map.values());
}

/**
 * Normalize existing manifest content to an array.
 * Accepts either:
 * - a top-level array (preferred)
 * - an object with `images`, `music`, `videos`, or `stickers` keys (legacy)
 * Returns an array (possibly empty).
 */
function normalizeExistingArray(existing, keyName) {
  if (!existing) return [];
  if (Array.isArray(existing)) return existing;
  if (existing && typeof existing === 'object') {
    if (Array.isArray(existing[keyName])) return existing[keyName];
  }
  return [];
}

/** Generate images manifest as a top-level array */
async function generateImagesManifest() {
  if (!fs.existsSync(IMAGES_DIR)) {
    console.warn('Images directory not found:', IMAGES_DIR);
    atomicWriteSync(IMAGES_MANIFEST, JSON.stringify([], null, 2));
    return [];
  }

  const files = walkSync(IMAGES_DIR, []).filter(f => isExt(f, IMAGE_EXTS));
  const images = files.map(f => ({
    src: publicUrl(f),
    alt: makeAltFromName(path.basename(f)),
    meta: { filename: path.basename(f) }
  }));

  let existingRaw = null;
  if (fs.existsSync(IMAGES_MANIFEST)) {
    try { existingRaw = JSON.parse(fs.readFileSync(IMAGES_MANIFEST, 'utf8')); } catch (e) { existingRaw = null; }
  }

  const existingArr = normalizeExistingArray(existingRaw, 'images');

  let finalList = images;
  if (existingArr.length && !FORCE) {
    finalList = mergeBySrc(existingArr, images);
  }

  atomicWriteSync(IMAGES_MANIFEST, JSON.stringify(finalList, null, 2));
  console.log(`Images manifest written -> ${IMAGES_MANIFEST} (images: ${finalList.length})`);
  return finalList;
}

/** Generate music manifest as a top-level array */
async function generateMusicManifest() {
  if (!fs.existsSync(AUDIO_DIR)) {
    console.warn('Music directory not found:', AUDIO_DIR);
    atomicWriteSync(AUDIO_MANIFEST, JSON.stringify([], null, 2));
    return [];
  }

  const files = walkSync(AUDIO_DIR, []).filter(f => isExt(f, AUDIO_EXTS));
  const music = [];
  for (const f of files) {
    const meta = await extractAudioMetadata(f);
    music.push({
      src: publicUrl(f),
      title: meta.title,
      artist: meta.artist,
      duration: meta.duration,
      meta: { filename: path.basename(f) }
    });
  }

  let existingRaw = null;
  if (fs.existsSync(AUDIO_MANIFEST)) {
    try { existingRaw = JSON.parse(fs.readFileSync(AUDIO_MANIFEST, 'utf8')); } catch (e) { existingRaw = null; }
  }

  const existingArr = normalizeExistingArray(existingRaw, 'music');

  let finalList = music;
  if (existingArr.length && !FORCE) {
    finalList = mergeBySrc(existingArr, music);
  }

  atomicWriteSync(AUDIO_MANIFEST, JSON.stringify(finalList, null, 2));
  console.log(`Music manifest written -> ${AUDIO_MANIFEST} (tracks: ${finalList.length})`);
  return finalList;
}

/** Generate videos manifest as a top-level array */
async function generateVideosManifest() {
  if (!fs.existsSync(VIDEOS_DIR)) {
    console.warn('Videos directory not found:', VIDEOS_DIR);
    atomicWriteSync(VIDEOS_MANIFEST, JSON.stringify([], null, 2));
    return [];
  }

  const files = walkSync(VIDEOS_DIR, []).filter(f => isExt(f, VIDEO_EXTS));
  const videos = files.map(f => ({
    src: publicUrl(f),
    alt: makeAltFromName(path.basename(f)),
    meta: { filename: path.basename(f) }
  }));

  let existingRaw = null;
  if (fs.existsSync(VIDEOS_MANIFEST)) {
    try { existingRaw = JSON.parse(fs.readFileSync(VIDEOS_MANIFEST, 'utf8')); } catch (e) { existingRaw = null; }
  }

  const existingArr = normalizeExistingArray(existingRaw, 'videos');

  let finalList = videos;
  if (existingArr.length && !FORCE) {
    finalList = mergeBySrc(existingArr, videos);
  }

  atomicWriteSync(VIDEOS_MANIFEST, JSON.stringify(finalList, null, 2));
  console.log(`Videos manifest written -> ${VIDEOS_MANIFEST} (videos: ${finalList.length})`);
  return finalList;
}

/** Generate stickers manifest as a top-level array (PNG by default) */
async function generateStickersManifest() {
  if (!fs.existsSync(STICKERS_DIR)) {
    console.warn('Stickers directory not found:', STICKERS_DIR);
    atomicWriteSync(STICKERS_MANIFEST, JSON.stringify([], null, 2));
    return [];
  }

  const files = walkSync(STICKERS_DIR, []).filter(f => isExt(f, STICKER_EXTS));
  const stickers = files.map(f => ({
    src: publicUrl(f),
    alt: makeAltFromName(path.basename(f)),
    meta: { filename: path.basename(f) }
  }));

  let existingRaw = null;
  if (fs.existsSync(STICKERS_MANIFEST)) {
    try { existingRaw = JSON.parse(fs.readFileSync(STICKERS_MANIFEST, 'utf8')); } catch (e) { existingRaw = null; }
  }

  const existingArr = normalizeExistingArray(existingRaw, 'stickers');

  let finalList = stickers;
  if (existingArr.length && !FORCE) {
    finalList = mergeBySrc(existingArr, stickers);
  }

  atomicWriteSync(STICKERS_MANIFEST, JSON.stringify(finalList, null, 2));
  console.log(`Stickers manifest written -> ${STICKERS_MANIFEST} (stickers: ${finalList.length})`);
  return finalList;
}

async function main() {
  try {
    console.log('PUBLIC_ROOT:', PUBLIC_ROOT);
    console.log('BASE_DIR:', BASE_DIR);
    console.log('IMAGES_DIR:', IMAGES_DIR);
    console.log('AUDIO_DIR:', AUDIO_DIR);
    console.log('VIDEOS_DIR:', VIDEOS_DIR);
    console.log('STICKERS_DIR:', STICKERS_DIR);

    const imagesResult = await generateImagesManifest();
    const musicResult = await generateMusicManifest();
    const videosResult = await generateVideosManifest();
    const stickersResult = await generateStickersManifest();

    console.log('Done. Images:', imagesResult.length, 'Music:', musicResult.length, 'Videos:', videosResult.length, 'Stickers:', stickersResult.length);
    return { images: imagesResult, music: musicResult, videos: videosResult, stickers: stickersResult };
  } catch (err) {
    console.error('Error generating manifests:', err);
    process.exit(1);
  }
}

// Export functions for use inside a Vue project or other build scripts.
// When run directly (node scripts/generate-assets-manifest.js) it will execute main().
module.exports = {
  generateImagesManifest,
  generateMusicManifest,
  generateVideosManifest,
  generateStickersManifest,
  main
};

if (require.main === module) {
  main();
}
