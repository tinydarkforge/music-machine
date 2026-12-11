/**
 * Canvas 2D audio-reactive visualizer for MP3 tracks.
 * Supports style palettes, 3 modes (oscilloscope, bars, warp) + synced LRC lyrics.
 */

const STYLE_PALETTES = {
  synthwave: { bg1: '#120826', bg2: '#2d0b3f', primary: '#ff4fd8', secondary: '#4cd4ff', mode: 'bars' },
  country: { bg1: '#1f1008', bg2: '#3b1e0e', primary: '#ffcf6e', secondary: '#ff7a49', mode: 'oscilloscope' },
  lofi: { bg1: '#0f1b1d', bg2: '#1d2d30', primary: '#8be9fd', secondary: '#a6f59a', mode: 'oscilloscope' },
  chiptune: { bg1: '#0b0e1e', bg2: '#1a1f45', primary: '#69f0ae', secondary: '#ffcf5c', mode: 'bars' },
  techno: { bg1: '#09090d', bg2: '#191b26', primary: '#ff4f5e', secondary: '#4cd4ff', mode: 'warp' },
  default: { bg1: '#0b1018', bg2: '#182233', primary: '#ff6b35', secondary: '#4cd4ff', mode: 'bars' },
};

function paletteForStyle(style = '') {
  const key = Object.keys(STYLE_PALETTES).find((k) => style.includes(k));
  return STYLE_PALETTES[key || 'default'];
}

export class MusicVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = 'auto';
    this.track = null;
    this.lyrics = [];
    this.peaks = new Float32Array(64);
    this.stars = Array.from({ length: 140 }, () => ({
      x: (Math.random() - 0.5) * 2,
      y: (Math.random() - 0.5) * 2,
      z: Math.random(),
    }));
  }

  setTrack(track, lyrics = []) {
    this.track = track;
    this.lyrics = lyrics;
    this.peaks.fill(0);
  }

  setMode(mode) {
    this.mode = mode;
  }

  activeMode(palette) {
    return this.mode === 'auto' ? palette.mode : this.mode;
  }

  render(sample, currentTime, isPlaying) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const pal = paletteForStyle(this.track?.style || '');
    const mode = this.activeMode(pal);

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, pal.bg1);
    bg.addColorStop(1, pal.bg2);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < W; gx += 64) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
    }
    for (let gy = 0; gy < H; gy += 64) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
    }

    const bass = sample?.bass || 0;
    if (mode === 'oscilloscope') {
      this.drawScope(ctx, W, H, sample, pal);
    } else if (mode === 'warp') {
      this.drawWarp(ctx, W, H, sample, pal, isPlaying);
    } else {
      this.drawBars(ctx, W, H, sample, pal);
    }

    // Center title card / vinyl pulse
    if (this.track) {
      const pulse = 1 + bass * 0.08;
      ctx.save();
      ctx.translate(W / 2, H * 0.24);
      ctx.scale(pulse, pulse);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = '700 42px "Space Grotesk", sans-serif';
      ctx.fillText(this.track.title, 0, 0);
      ctx.fillStyle = pal.secondary;
      ctx.font = '600 20px "JetBrains Mono", monospace';
      ctx.fillText(`${this.track.artist}  ·  ${this.track.styleLabel || this.track.style}`, 0, 38);
      ctx.restore();
    }

    // Synced LRC lyrics overlay
    if (this.lyrics.length > 0) {
      this.drawLyrics(ctx, W, H, currentTime, pal);
    }
  }

  drawBars(ctx, W, H, sample, pal) {
    const count = 64;
    const freq = sample?.freq;
    const padX = 80;
    const totalW = W - padX * 2;
    const gap = 5;
    const barW = (totalW - gap * (count - 1)) / count;
    const baseY = H - 90;
    const maxH = H * 0.48;

    for (let i = 0; i < count; i++) {
      const bin = freq ? freq[Math.floor((i / count) * (freq.length * 0.55))] / 255 : 0.04;
      const h = Math.max(4, bin * maxH);
      this.peaks[i] = Math.max(this.peaks[i] * 0.965, h);

      const x = padX + i * (barW + gap);
      const grad = ctx.createLinearGradient(0, baseY - h, 0, baseY);
      grad.addColorStop(0, pal.secondary);
      grad.addColorStop(1, pal.primary);
      ctx.fillStyle = grad;
      ctx.fillRect(x, baseY - h, barW, h);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, baseY - this.peaks[i] - 4, barW, 3);
    }
  }

  drawScope(ctx, W, H, sample, pal) {
    const time = sample?.time;
    const midY = H * 0.58;
    const amp = H * 0.24;

    ctx.save();
    ctx.lineWidth = 4;
    ctx.strokeStyle = pal.primary;
    ctx.shadowColor = pal.primary;
    ctx.shadowBlur = 18;
    ctx.beginPath();

    const len = time ? time.length : 128;
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * W;
      const v = time ? (time[i] - 128) / 128 : 0;
      const y = midY + v * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = pal.secondary;
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
  }

  drawWarp(ctx, W, H, sample, pal, isPlaying) {
    const speed = isPlaying ? 0.008 + (sample?.bass || 0) * 0.04 : 0.002;
    const cx = W / 2;
    const cy = H / 2;

    for (const s of this.stars) {
      s.z -= speed;
      if (s.z <= 0.02) {
        s.x = (Math.random() - 0.5) * 2;
        s.y = (Math.random() - 0.5) * 2;
        s.z = 1;
      }
      const px = cx + (s.x / s.z) * W * 0.5;
      const py = cy + (s.y / s.z) * H * 0.5;
      const r = (1 - s.z) * (4 + (sample?.bass || 0) * 6);
      ctx.fillStyle = s.z < 0.5 ? pal.primary : pal.secondary;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1, r), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawLyrics(ctx, W, H, currentTime, pal) {
    let activeIdx = -1;
    for (let i = 0; i < this.lyrics.length; i++) {
      if (currentTime >= this.lyrics[i].time) activeIdx = i;
      else break;
    }
    if (activeIdx < 0) return;

    const line = this.lyrics[activeIdx].text;
    ctx.save();
    ctx.font = '600 28px "JetBrains Mono", monospace';
    const w = ctx.measureText(line).width + 48;
    ctx.fillStyle = 'rgba(8, 10, 14, 0.72)';
    ctx.beginPath();
    ctx.roundRect(W / 2 - w / 2, H - 72, w, 46, 10);
    ctx.fill();
    ctx.fillStyle = pal.secondary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line, W / 2, H - 49);
    ctx.restore();
  }
}

export function parseLrc(text) {
  const lines = [];
  for (const raw of text.split(/\r?\n/)) {
    const match = raw.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (!match) continue;
    const time = Number.parseInt(match[1], 10) * 60 + Number.parseFloat(match[2]);
    if (match[3].trim()) lines.push({ time, text: match[3].trim() });
  }
  return lines.sort((a, b) => a.time - b.time);
}
