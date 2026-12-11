#!/usr/bin/env node
/**
 * Scans the `tracks/` directory and writes `tracks.json`.
 * Zero external dependencies. Supports MP3 (with basic ID3v2 tag parsing)
 * and animated HTML tracks (with <title> and optional meta tag parsing).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const TRACKS_DIR = path.join(ROOT_DIR, 'tracks');
const OUTPUT_FILE = path.join(ROOT_DIR, 'tracks.json');

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac']);
const HTML_EXTS = new Set(['.html', '.htm']);

function prettifyName(filename) {
  return filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

function slugify(value) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function decodeId3Text(buf) {
  if (!buf || buf.length < 2) return '';
  const encoding = buf[0];
  const raw = buf.subarray(1);
  let text = '';
  if (encoding === 0) {
    text = raw.toString('latin1');
  } else if (encoding === 1) {
    // UTF-16 with BOM
    if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
      text = raw.subarray(2).toString('utf16le');
    } else if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
      const swapped = Buffer.allocUnsafe(raw.length - 2);
      for (let i = 2; i + 1 < raw.length; i += 2) {
        swapped[i - 2] = raw[i + 1];
        swapped[i - 1] = raw[i];
      }
      text = swapped.toString('utf16le');
    } else {
      text = raw.toString('utf16le');
    }
  } else if (encoding === 2) {
    const swapped = Buffer.allocUnsafe(raw.length - (raw.length % 2));
    for (let i = 0; i + 1 < raw.length; i += 2) {
      swapped[i] = raw[i + 1];
      swapped[i + 1] = raw[i];
    }
    text = swapped.toString('utf16le');
  } else {
    text = raw.toString('utf8');
  }
  return text.replace(/\0+$/g, '').trim();
}

function readId3v2(filePath) {
  const result = {};
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.allocUnsafe(10);
    if (fs.readSync(fd, header, 0, 10, 0) < 10) return result;
    if (header.toString('ascii', 0, 3) !== 'ID3') return result;

    const major = header[3];
    const tagSize =
      ((header[6] & 0x7f) << 21) |
      ((header[7] & 0x7f) << 14) |
      ((header[8] & 0x7f) << 7) |
      (header[9] & 0x7f);

    const readLen = Math.min(tagSize, 128 * 1024);
    const data = Buffer.allocUnsafe(readLen);
    const bytesRead = fs.readSync(fd, data, 0, readLen, 10);

    let offset = 0;
    while (offset + 10 <= bytesRead) {
      const frameId = data.toString('ascii', offset, offset + 4);
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

      const frameSize =
        major >= 4
          ? ((data[offset + 4] & 0x7f) << 21) |
            ((data[offset + 5] & 0x7f) << 14) |
            ((data[offset + 6] & 0x7f) << 7) |
            (data[offset + 7] & 0x7f)
          : data.readUInt32BE(offset + 4);

      if (frameSize <= 0 || offset + 10 + frameSize > bytesRead) break;
      const payload = data.subarray(offset + 10, offset + 10 + frameSize);

      if (frameId === 'TIT2') result.title = decodeId3Text(payload);
      else if (frameId === 'TPE1') result.artist = decodeId3Text(payload);
      else if (frameId === 'TALB') result.album = decodeId3Text(payload);
      else if (frameId === 'TCON') result.genre = decodeId3Text(payload);
      else if (frameId === 'TBPM') {
        const bpm = Number.parseFloat(decodeId3Text(payload));
        if (Number.isFinite(bpm) && bpm > 0) result.bpm = bpm;
      }

      offset += 10 + frameSize;
    }
  } catch {
    // Ignore malformed ID3 headers
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return result;
}

function readHtmlMeta(filePath) {
  const result = {};
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(16 * 1024);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, bytesRead).toString('utf8');

    const titleMatch = head.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch) result.title = titleMatch[1].trim();

    const metaRegex = /<meta\s+[^>]*name=["']mm-([a-z0-9-]+)["'][^>]*content=["']([^"']+)["'][^>]*>/gi;
    let m;
    while ((m = metaRegex.exec(head)) !== null) {
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      if (key === 'style') result.style = val;
      else if (key === 'artist') result.artist = val;
      else if (key === 'bpm') {
        const bpm = Number.parseFloat(val);
        if (Number.isFinite(bpm) && bpm > 0) result.bpm = bpm;
      } else if (key === 'tags') {
        result.tags = val.split(',').map((t) => t.trim()).filter(Boolean);
      }
    }
  } catch {
    // Ignore read issues
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return result;
}

function walkFiles(dir, relBase = '') {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const absPath = path.join(dir, entry.name);
    const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...walkFiles(absPath, relPath));
    } else if (entry.isFile()) {
      files.push({ absPath, relPath, name: entry.name });
    }
  }
  return files;
}

export function scanTracks() {
  const allFiles = walkFiles(TRACKS_DIR);
  const byStem = new Map();

  for (const file of allFiles) {
    const ext = path.extname(file.name).toLowerCase();
    const stem = file.relPath.slice(0, file.relPath.length - ext.length);
    const dirParts = file.relPath.split('/');
    const folderStyle = dirParts.length > 1 ? dirParts[0] : 'mix';

    if (!AUDIO_EXTS.has(ext) && !HTML_EXTS.has(ext) && ext !== '.lrc' && ext !== '.json') {
      continue;
    }

    if (!byStem.has(stem)) {
      byStem.set(stem, {
        stem,
        folderStyle,
        audio: null,
        html: null,
        lrc: null,
        sidecar: null,
      });
    }
    const group = byStem.get(stem);
    if (AUDIO_EXTS.has(ext)) group.audio = file;
    else if (HTML_EXTS.has(ext)) group.html = file;
    else if (ext === '.lrc') group.lrc = file;
    else if (ext === '.json') group.sidecar = file;
  }

  const tracks = [];
  for (const group of byStem.values()) {
    if (!group.audio && !group.html) continue;

    let sidecarMeta = {};
    if (group.sidecar) {
      try {
        sidecarMeta = JSON.parse(fs.readFileSync(group.sidecar.absPath, 'utf8'));
      } catch {
        // Ignore invalid sidecar JSON
      }
    }

    const id3 = group.audio && path.extname(group.audio.name).toLowerCase() === '.mp3'
      ? readId3v2(group.audio.absPath)
      : {};
    const htmlMeta = group.html ? readHtmlMeta(group.html.absPath) : {};

    const primaryFile = group.html || group.audio;
    const baseName = path.basename(primaryFile.name);
    const styleRaw = sidecarMeta.style || htmlMeta.style || id3.genre || group.folderStyle || 'mix';
    const style = slugify(styleRaw) || 'mix';

    const title = sidecarMeta.title || htmlMeta.title || id3.title || prettifyName(baseName);
    const artist = sidecarMeta.artist || htmlMeta.artist || id3.artist || 'Music Machine';
    const bpm = sidecarMeta.bpm || htmlMeta.bpm || id3.bpm || null;
    const type = group.html ? 'html' : 'mp3';
    const stat = fs.statSync(primaryFile.absPath);

    tracks.push({
      id: slugify(group.stem) || slugify(title),
      title,
      artist,
      style,
      styleLabel: prettifyName(styleRaw),
      type,
      src: `tracks/${primaryFile.relPath}`,
      audioSrc: group.audio ? `tracks/${group.audio.relPath}` : null,
      lrcSrc: group.lrc ? `tracks/${group.lrc.relPath}` : null,
      bpm,
      tags: sidecarMeta.tags || htmlMeta.tags || [style, type],
      sizeBytes: stat.size,
    });
  }

  tracks.sort((a, b) => a.style.localeCompare(b.style) || a.title.localeCompare(b.title));

  const stylesMap = new Map();
  for (const t of tracks) {
    if (!stylesMap.has(t.style)) {
      stylesMap.set(t.style, { id: t.style, label: t.styleLabel, count: 0 });
    }
    stylesMap.get(t.style).count += 1;
  }

  return {
    generatedAt: new Date().toISOString(),
    source: 'folder-scan',
    styles: Array.from(stylesMap.values()),
    tracks,
  };
}

export function writeCatalog() {
  if (!fs.existsSync(TRACKS_DIR)) {
    fs.mkdirSync(TRACKS_DIR, { recursive: true });
  }
  const catalog = scanTracks();
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  return catalog;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const catalog = writeCatalog();
  console.log(`Scanned ${catalog.tracks.length} track(s) across ${catalog.styles.length} style(s) -> tracks.json`);
}
