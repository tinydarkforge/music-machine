/**
 * Browser-side auto-discovery for local folders & drag-and-drop files.
 * Groups files by folder style and matches .html + .mp3 + .lrc by stem.
 */

const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac']);
const HTML_EXTS = new Set(['html', 'htm']);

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

async function readTitleFromHtmlFile(file) {
  try {
    const slice = await file.slice(0, 16384).text();
    const match = slice.match(/<title[^>]*>([^<]+)<\/title>/i);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

export async function buildCatalogFromFiles(fileList) {
  const files = Array.from(fileList || []);
  const byStem = new Map();

  for (const file of files) {
    if (file.name.startsWith('.')) continue;
    const rel = file.webkitRelativePath || file.name;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!AUDIO_EXTS.has(ext) && !HTML_EXTS.has(ext) && ext !== 'lrc') continue;

    const stem = rel.slice(0, rel.length - ext.length - 1);
    const parts = rel.split('/').filter(Boolean);
    // If webkitRelativePath is "MyMusic/synthwave/song.mp3", style is "synthwave".
    // If "MyMusic/song.mp3" or flat "song.mp3", style is "local".
    let folderStyle = 'local';
    if (parts.length >= 3) folderStyle = parts[parts.length - 2];
    else if (parts.length === 2 && file.webkitRelativePath) folderStyle = parts[0];

    if (!byStem.has(stem)) {
      byStem.set(stem, { stem, folderStyle, audio: null, html: null, lrc: null });
    }
    const group = byStem.get(stem);
    if (AUDIO_EXTS.has(ext)) group.audio = file;
    else if (HTML_EXTS.has(ext)) group.html = file;
    else if (ext === 'lrc') group.lrc = file;
  }

  const tracks = [];
  for (const group of byStem.values()) {
    if (!group.audio && !group.html) continue;

    const primary = group.html || group.audio;
    const styleRaw = group.folderStyle || 'local';
    const style = slugify(styleRaw) || 'local';
    const htmlTitle = group.html ? await readTitleFromHtmlFile(group.html) : null;
    const title = htmlTitle || prettifyName(primary.name);
    const type = group.html ? 'html' : 'mp3';

    tracks.push({
      id: `local-${slugify(group.stem) || Math.random().toString(36).slice(2, 8)}`,
      title,
      artist: 'Local Folder',
      style,
      styleLabel: prettifyName(styleRaw),
      type,
      src: URL.createObjectURL(primary),
      audioSrc: group.audio ? URL.createObjectURL(group.audio) : null,
      lrcFile: group.lrc || null,
      bpm: null,
      isLocalBlob: true,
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
    source: 'local-folder',
    styles: Array.from(stylesMap.values()),
    tracks,
  };
}

export async function filesFromDropEvent(dataTransfer) {
  const items = Array.from(dataTransfer?.items || []);
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean);

  if (!entries.length) {
    return Array.from(dataTransfer?.files || []);
  }

  const collected = [];
  async function walk(entry, prefix = '') {
    if (entry.isFile) {
      const file = await new Promise((resolve) => entry.file(resolve));
      Object.defineProperty(file, 'webkitRelativePath', {
        value: prefix ? `${prefix}/${file.name}` : file.name,
        configurable: true,
      });
      collected.push(file);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const readBatch = () => new Promise((resolve) => reader.readEntries(resolve));
      let batch = await readBatch();
      while (batch.length > 0) {
        const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
        for (const child of batch) {
          await walk(child, nextPrefix);
        }
        batch = await readBatch();
      }
    }
  }

  for (const entry of entries) {
    await walk(entry, '');
  }
  return collected;
}
