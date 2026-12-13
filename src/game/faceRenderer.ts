import * as THREE from 'three/webgpu';
import type { FacialRenderState } from './facialController';
import type { FacialMood } from './types';

export class AnimeFacePainter {
  public readonly canvas: HTMLCanvasElement;
  public readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private lastKey = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 320;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    this.draw({
      mood: 'calm',
      pupilX: 0,
      pupilY: 0,
      blinkFactor: 0,
      browAngle: -0.07,
      browLift: 6,
      smearX: 1,
      smearY: 1,
      gloomLevel: 0,
      flushLevel: 0,
      breath: 0,
      recoilZ: 0,
      headPitch: 0,
      headRoll: 0,
      irisTremor: 0,
      squashY: 1,
      time: 0,
    });
  }

  public draw(state: FacialRenderState): void {
    const { mood, pupilX, pupilY, blinkFactor, browAngle, browLift, smearX, smearY, gloomLevel, flushLevel, breath, irisTremor, squashY, time } =
      state;

    const squashShift = THREE.MathUtils.clamp((1 - squashY) * 28, -12, 14);
    const sqKey = Math.round(squashShift / 2);
    const bx = Math.round(pupilX * 18);
    const by = Math.round(pupilY * 18);
    const bl = Math.round(blinkFactor * 14);
    const ba = Math.round(browAngle * 30);
    const bL = Math.round(browLift);
    const smX = Math.round(smearX * 20);
    const smY = Math.round(smearY * 20);
    const gl = Math.round(gloomLevel * 12);
    const fl = Math.round(flushLevel * 12);
    const br = Math.round(breath * 10);
    const animStep =
      irisTremor > 0 || mood === 'dizzy' || mood === 'effort' ? Math.floor(time * 16) : 0;

    const key = `${mood}:${bx}:${by}:${bl}:${sqKey}:${ba}:${bL}:${smX}:${smY}:${gl}:${fl}:${br}:${animStep}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const ctx = this.ctx;
    const W = 512;
    const H = 320;
    ctx.clearRect(0, 0, W, H);

    ctx.save();
    // 1-Frame Smear stretch/squash centered on face
    if (Math.abs(smearX - 1) > 0.01 || Math.abs(smearY - 1) > 0.01) {
      ctx.translate(W * 0.5, H * 0.5);
      ctx.scale(smearX, smearY);
      ctx.translate(-W * 0.5, -H * 0.5);
    }

    const lx = THREE.MathUtils.clamp(pupilX, -1, 1) * 16;
    const ly = THREE.MathUtils.clamp(-pupilY, -1, 1) * 12;

    // Layer 0: Anime Forehead Blue-Purple Gloom Shadow (fear / cliff / low-HP danger)
    this.drawForeheadGloom(ctx, W, gloomLevel, squashShift);

    // Layer 1: Cheeks / Anime Blush & Effort Strain Hatching
    this.drawCheeks(ctx, mood, flushLevel, squashShift);

    // Layer 2: High-Contrast Geometric Eyes, Moving Pupils, Under-eye Shadow & Elastic Brows
    this.drawEyePair(ctx, mood, lx, ly, blinkFactor, browAngle, browLift, irisTremor, time, squashShift);

    // Layer 3: High-Impact Mouth + Breathing Micro-Motion
    this.drawMouth(ctx, mood, breath, time, squashShift);

    ctx.restore();
    this.texture.needsUpdate = true;
  }

  private drawForeheadGloom(
    ctx: CanvasRenderingContext2D,
    _width: number,
    gloomLevel: number,
    squashShift: number
  ): void {
    if (gloomLevel <= 0.04) return;
    ctx.save();
    const cx = 256;
    const cy = 42 + squashShift * 0.4;
    ctx.translate(cx, cy);
    ctx.scale(1.0, 0.46);
    const grad = ctx.createRadialGradient(0, 0, 18, 0, 0, 165);
    grad.addColorStop(0, `rgba(42, 54, 118, ${0.64 * gloomLevel})`);
    grad.addColorStop(0.58, `rgba(62, 72, 138, ${0.32 * gloomLevel})`);
    grad.addColorStop(1, 'rgba(62, 72, 138, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 165, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crisp vertical anime gloom lines ("||||") strictly inside the brow span
    if (gloomLevel > 0.22) {
      ctx.save();
      ctx.strokeStyle = `rgba(26, 30, 68, ${Math.min(0.75, gloomLevel * 0.75)})`;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      for (const gx of [118, 134, 150, 362, 378, 394]) {
        ctx.beginPath();
        ctx.moveTo(gx, 14 + squashShift * 0.4);
        ctx.lineTo(gx, 48 + squashShift * 0.4);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawCheeks(
    ctx: CanvasRenderingContext2D,
    mood: FacialMood,
    flushLevel: number,
    squashShift: number
  ): void {
    const showBlush =
      mood === 'happy' || mood === 'relief' || mood === 'tired' || mood === 'scared' || flushLevel > 0.2;
    if (!showBlush) return;

    const alpha =
      mood === 'happy'
        ? 0.52
        : Math.max(flushLevel * 0.5, mood === 'relief' ? 0.36 : 0.32);
    const cy = 214 + squashShift * 0.8;
    ctx.save();
    ctx.fillStyle = `rgba(242, 110, 94, ${alpha})`;
    for (const cx of [66, 446]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 34, 17, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Effort / anger cheek strain cross-hatching (///)
    if (mood === 'happy' || flushLevel > 0.26) {
      ctx.strokeStyle =
        flushLevel > 0.26 ? `rgba(182, 46, 38, ${Math.min(0.78, flushLevel)})` : 'rgba(214, 78, 66, 0.6)';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      for (const cx of [66, 446]) {
        for (const dx of [-13, 0, 13]) {
          ctx.beginPath();
          ctx.moveTo(cx + dx - 4, cy + 7);
          ctx.lineTo(cx + dx + 4, cy - 8);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private drawEyePair(
    ctx: CanvasRenderingContext2D,
    mood: FacialMood,
    lx: number,
    ly: number,
    blinkFactor: number,
    browAngle: number,
    browLift: number,
    irisTremor: number,
    time: number,
    squashShift: number
  ): void {
    const leftX = 148;
    const rightX = 364;
    const eyeY = 132 + squashShift;

    // Blink / Blink-Swap overrides eye shape cleanly into curved closed lashes
    if (blinkFactor > 0.72 && mood !== 'land' && mood !== 'jump_start') {
      for (const cx of [leftX, rightX]) {
        ctx.save();
        ctx.strokeStyle = '#1E1612';
        ctx.lineWidth = 13;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 68, eyeY + 10);
        ctx.quadraticCurveTo(cx, eyeY - 18, cx + 68, eyeY + 10);
        ctx.stroke();
        ctx.restore();
      }
      this.drawBrows(ctx, browAngle, browLift, leftX, rightX, eyeY - 90);
      return;
    }

    // 3. LAND (Aterragem) — Squeezed shut "> <" high-contrast geometric eyes + impact accents
    if (mood === 'land') {
      ctx.save();
      ctx.strokeStyle = '#1E1612';
      ctx.lineWidth = 15;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.beginPath();
      ctx.moveTo(leftX - 58, eyeY - 36);
      ctx.lineTo(leftX + 46, eyeY + 2);
      ctx.lineTo(leftX - 58, eyeY + 38);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(rightX + 58, eyeY - 36);
      ctx.lineTo(rightX - 46, eyeY + 2);
      ctx.lineTo(rightX + 58, eyeY + 38);
      ctx.stroke();
      ctx.restore();

      this.drawActionAccents(ctx, mood, leftX, rightX, eyeY);
      this.drawBrows(ctx, browAngle, browLift, leftX, rightX, eyeY - 82);
      return;
    }

    // EFFORT (Empurrar/Escalar/Pisar) — Asymmetric C1 grit: Left ">", Right intense squint
    if (mood === 'effort') {
      ctx.save();
      ctx.strokeStyle = '#1E1612';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(leftX - 58, eyeY - 34);
      ctx.lineTo(leftX + 42, eyeY);
      ctx.lineTo(leftX - 58, eyeY + 34);
      ctx.stroke();
      ctx.restore();

      this.drawClippedEye(ctx, rightX, eyeY, 72, 74, 0.25, 0.22, lx * 0.7, ly * 0.6, 0.88, -0.18, true);
      this.drawActionAccents(ctx, mood, leftX, rightX, eyeY);
      this.drawBrows(ctx, browAngle, browLift, leftX, rightX, eyeY - 84);
      return;
    }

    // DIZZY anime "@ @" spiral eyes
    if (mood === 'dizzy') {
      for (const [idx, cx] of [leftX, rightX].entries()) {
        ctx.save();
        ctx.fillStyle = '#FFFDF8';
        ctx.strokeStyle = '#1E1612';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.ellipse(cx, eyeY, 74, 78, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.translate(cx, eyeY);
        ctx.rotate(time * 9 * (idx === 0 ? 1 : -1));
        ctx.strokeStyle = '#1E1612';
        ctx.lineWidth = 8.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let a = 0; a < Math.PI * 4.2; a += 0.22) {
          const r = 4 + a * 3.8;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (a === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
      this.drawBrows(ctx, browAngle, browLift, leftX, rightX, eyeY - 90);
      return;
    }

    // High-contrast geometric anime eyes
    const scaleY = Math.max(0.15, 1 - blinkFactor * 0.85);
    let rx = 76;
    let ry = 66 * scaleY;
    let topClip = 0;
    let botClip = 0;
    let pupilScale = 1.0;
    let slant = 0;
    let jx = lx * 1.25;
    let jy = ly * 1.15;
    let showLowerCatch = true;

    if (mood === 'jump_start') {
      rx = 78;
      ry = 82;
      topClip = 0.08;
      slant = 0.28;
      pupilScale = 0.5;
      jy = -12;
      showLowerCatch = false;
    } else if (mood === 'jump_apex') {
      rx = 74;
      ry = 72;
      topClip = 0.22;
      slant = 0.14;
      pupilScale = 0.86;
    } else if (mood === 'scared') {
      rx = 80;
      ry = 86 * scaleY;
      pupilScale = 0.34;
      jx = lx * 0.65 + Math.sin(time * 40) * 6.5 * irisTremor;
      jy = ly * 0.65 + Math.cos(time * 33) * 5.0 * irisTremor;
      showLowerCatch = false;
    } else if (mood === 'surprised') {
      rx = 80;
      ry = 86 * scaleY;
      pupilScale = 0.52;
    } else if (mood === 'angry') {
      rx = 76;
      ry = 70 * scaleY;
      topClip = 0.34;
      slant = 0.36;
      pupilScale = 0.82;
    } else if (mood === 'bored') {
      rx = 74;
      ry = 68 * scaleY;
      topClip = 0.44;
      slant = 0.0;
      jx = Math.sin(time * 0.85) * 22;
      jy = 6;
      pupilScale = 0.88;
    } else if (mood === 'tired') {
      rx = 74;
      ry = 68 * scaleY;
      topClip = 0.38;
      slant = -0.24;
      pupilScale = 0.84;
      jx = lx * 0.8 + Math.sin(time * 28) * 2.2 * irisTremor;
      jy = 8;
    } else if (mood === 'relief') {
      // Soft wide-ish relieved eyes recovering from danger/exertion
      rx = 76;
      ry = 72 * scaleY;
      topClip = 0.16;
      botClip = 0.12;
      slant = -0.14;
      pupilScale = 0.96;
      jy = -2;
    } else if (mood === 'focused') {
      rx = 76;
      ry = 62 * scaleY;
      topClip = 0.28;
      botClip = 0.08;
      slant = 0.24;
      pupilScale = 0.88;
    } else if (mood === 'happy') {
      rx = 76;
      ry = 80 * scaleY;
      botClip = 0.2;
      pupilScale = 1.08;
    } else {
      // 'calm' — Descontraído (sleek relaxed anime silhouette)
      rx = 76;
      ry = 66 * scaleY;
      topClip = 0.22;
      botClip = 0.06;
      slant = 0.1;
      pupilScale = 0.94;
      jy = 2;
    }

    this.drawClippedEye(
      ctx,
      leftX,
      eyeY,
      rx,
      ry,
      topClip,
      botClip,
      jx,
      jy,
      pupilScale,
      slant,
      showLowerCatch
    );
    this.drawClippedEye(
      ctx,
      rightX,
      eyeY,
      rx,
      ry,
      topClip,
      botClip,
      jx,
      jy,
      pupilScale,
      -slant,
      showLowerCatch
    );

    if (mood === 'tired') {
      ctx.save();
      ctx.strokeStyle = 'rgba(72, 46, 34, 0.6)';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      for (const cx of [leftX, rightX]) {
        ctx.beginPath();
        ctx.moveTo(cx - 38, eyeY + 76);
        ctx.quadraticCurveTo(cx, eyeY + 90, cx + 38, eyeY + 76);
        ctx.stroke();
      }
      ctx.restore();
    }

    this.drawActionAccents(ctx, mood, leftX, rightX, eyeY);
    this.drawBrows(ctx, browAngle, browLift, leftX, rightX, eyeY - 90);
  }

  private drawActionAccents(
    ctx: CanvasRenderingContext2D,
    mood: FacialMood,
    leftX: number,
    rightX: number,
    eyeY: number
  ): void {
    const isIntense =
      mood === 'jump_start' || mood === 'land' || mood === 'effort' || mood === 'angry';
    const isMild = mood === 'focused' || mood === 'jump_apex';
    if (!isIntense && !isMild) return;

    ctx.save();

    // Soft flat under-eye shadow crescent
    ctx.strokeStyle = isIntense ? 'rgba(38, 22, 16, 0.24)' : 'rgba(38, 22, 16, 0.14)';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    for (const cx of [leftX, rightX]) {
      ctx.beginPath();
      ctx.moveTo(cx - 38, eyeY + 70);
      ctx.quadraticCurveTo(cx, eyeY + 80, cx + 38, eyeY + 70);
      ctx.stroke();
    }

    // Two crisp short vertical/angled ticks at the nose bridge between the brows
    if (isIntense || mood === 'focused') {
      ctx.strokeStyle = '#1E1612';
      ctx.lineWidth = isIntense ? 7.5 : 6;
      ctx.beginPath();
      ctx.moveTo(243, eyeY - 56);
      ctx.lineTo(246, eyeY - 34);
      ctx.moveTo(269, eyeY - 56);
      ctx.lineTo(266, eyeY - 34);
      ctx.stroke();
    }

    ctx.restore();
  }

  private traceEyeContour(
    ctx: CanvasRenderingContext2D,
    cx: number,
    midY: number,
    rx: number,
    topY: number,
    botY: number,
    tiltOffset: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(cx - rx, midY - tiltOffset * 0.45);
    ctx.bezierCurveTo(
      cx - rx * 0.55,
      topY - tiltOffset,
      cx + rx * 0.55,
      topY + tiltOffset,
      cx + rx,
      midY + tiltOffset * 0.45
    );
    ctx.bezierCurveTo(
      cx + rx * 0.55,
      botY,
      cx - rx * 0.55,
      botY,
      cx - rx,
      midY - tiltOffset * 0.45
    );
    ctx.closePath();
  }

  private drawClippedEye(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    topClip: number,
    botClip: number,
    px: number,
    py: number,
    pupilScale: number,
    slant: number,
    showLowerCatch: boolean
  ): void {
    ctx.save();

    const topY = cy - ry + topClip * ry * 2;
    const botY = cy + ry - botClip * ry * 2;
    const midY = (topY + botY) * 0.5;
    const tiltOffset = Math.sin(slant) * Math.min(22, Math.max(4, (botY - topY) * 0.25));

    this.traceEyeContour(ctx, cx, midY, rx, topY, botY, tiltOffset);
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();

    ctx.save();
    ctx.clip();

    const irisRx = 38 * pupilScale;
    const irisRy = Math.min(44 * pupilScale, Math.max(24, (botY - topY) * 0.48));
    const ix = cx + px;
    const iy = THREE.MathUtils.clamp(cy + py, topY + irisRy * 0.35, botY - irisRy * 0.35);

    ctx.fillStyle = '#332018';
    ctx.beginPath();
    ctx.ellipse(ix, iy, irisRx, irisRy, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#140E0B';
    ctx.beginPath();
    ctx.ellipse(ix, iy + 1, irisRx * 0.66, irisRy * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(
      ix - irisRx * 0.34,
      iy - irisRy * 0.34,
      Math.max(5.5, irisRx * 0.35),
      Math.max(5.5, irisRy * 0.33),
      -0.25,
      0,
      Math.PI * 2
    );
    ctx.fill();

    if (showLowerCatch) {
      ctx.beginPath();
      ctx.arc(ix + irisRx * 0.32, iy + irisRy * 0.34, Math.max(3.5, irisRx * 0.17), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Re-trace full contour because ctx.restore() does not restore Canvas2D subpaths
    this.traceEyeContour(ctx, cx, midY, rx, topY, botY, tiltOffset);
    ctx.strokeStyle = '#1E1612';
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - rx - 4, midY - tiltOffset * 0.45);
    ctx.bezierCurveTo(
      cx - rx * 0.55,
      topY - tiltOffset - 2,
      cx + rx * 0.55,
      topY + tiltOffset - 2,
      cx + rx + 4,
      midY + tiltOffset * 0.45
    );
    ctx.stroke();

    ctx.restore();
  }

  private drawBrows(
    ctx: CanvasRenderingContext2D,
    angle: number,
    yOff: number,
    leftX: number,
    rightX: number,
    baseY: number
  ): void {
    const thickness = angle < -0.25 ? 16 : 13.5;

    ctx.save();
    ctx.strokeStyle = '#1E1612';
    ctx.lineWidth = thickness;
    ctx.lineCap = 'round';

    ctx.save();
    ctx.translate(leftX, baseY + yOff);
    ctx.rotate(-angle);
    ctx.beginPath();
    ctx.moveTo(-52, 5);
    ctx.quadraticCurveTo(0, -8, 52, 3);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(rightX, baseY + yOff);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-52, 3);
    ctx.quadraticCurveTo(0, -8, 52, 5);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  private drawMouth(
    ctx: CanvasRenderingContext2D,
    mood: FacialMood,
    breath: number,
    time: number,
    squashShift: number
  ): void {
    const mx = 256;
    const my = 242 + squashShift * 0.7;
    ctx.save();
    ctx.strokeStyle = '#1E1612';
    ctx.fillStyle = '#1E1612';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (mood === 'jump_start') {
      ctx.beginPath();
      ctx.moveTo(mx - 36, my - 18);
      ctx.quadraticCurveTo(mx, my - 24, mx + 36, my - 18);
      ctx.lineTo(mx + 56, my + 32);
      ctx.quadraticCurveTo(mx, my + 44, mx - 56, my + 32);
      ctx.closePath();
      ctx.fillStyle = '#3B1516';
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#FFFDF8';
      ctx.fillRect(mx - 60, my - 26, 120, 16);
      ctx.fillStyle = '#E0606A';
      ctx.beginPath();
      ctx.ellipse(mx, my + 34, 34, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.lineWidth = 10;
      ctx.stroke();
    } else if (mood === 'jump_apex') {
      ctx.beginPath();
      ctx.roundRect(mx - 24, my - 3, 48, 16, 8);
      ctx.fillStyle = '#3B1516';
      ctx.fill();
      ctx.lineWidth = 8.5;
      ctx.stroke();
    } else if (mood === 'land') {
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(mx - 54, my + 24);
      ctx.quadraticCurveTo(mx, my - 14, mx + 54, my + 24);
      ctx.stroke();
    } else if (mood === 'relief') {
      // Soft exhaling sigh mouth animated gently by breath
      const ry = 10 + breath * 10;
      const rx = 20 + breath * 5;
      ctx.beginPath();
      ctx.ellipse(mx, my + 8, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#4B1D1A';
      ctx.fill();
      ctx.lineWidth = 9;
      ctx.stroke();
    } else if (mood === 'happy') {
      const openH = 54;
      ctx.beginPath();
      ctx.moveTo(mx - 66, my - 12);
      ctx.quadraticCurveTo(mx, my - 4, mx + 66, my - 12);
      ctx.bezierCurveTo(mx + 68, my + openH, mx - 68, my + openH, mx - 66, my - 12);
      ctx.closePath();
      ctx.fillStyle = '#4B1D1A';
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#FFFDF8';
      ctx.fillRect(mx - 70, my - 18, 140, 24);
      ctx.fillStyle = '#E86A72';
      ctx.beginPath();
      ctx.ellipse(mx, my + openH - 9, 40, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.lineWidth = 9.5;
      ctx.stroke();
    } else if (mood === 'effort') {
      const jitter = Math.sin(time * 24) * 2;
      ctx.beginPath();
      ctx.roundRect(mx - 66, my - 16 + jitter, 132, 42, 15);
      ctx.fillStyle = '#FFFDF8';
      ctx.fill();
      ctx.lineWidth = 10.5;
      ctx.stroke();
    } else if (mood === 'scared') {
      const wob = Math.sin(time * 26) * 4;
      ctx.beginPath();
      ctx.moveTo(mx - 64, my + 18);
      ctx.bezierCurveTo(mx - 30, my - 34 + wob, mx + 30, my - 34 - wob, mx + 64, my + 18);
      ctx.bezierCurveTo(mx + 34, my + 50, mx - 34, my + 50, mx - 64, my + 18);
      ctx.closePath();
      ctx.fillStyle = '#3B1516';
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#FFFDF8';
      ctx.fillRect(mx - 54, my - 26, 108, 18);
      ctx.restore();

      ctx.lineWidth = 9.5;
      ctx.stroke();
    } else if (mood === 'surprised') {
      ctx.beginPath();
      ctx.ellipse(mx, my + 10, 30, 38, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#3B1516';
      ctx.fill();
      ctx.lineWidth = 9.5;
      ctx.stroke();
    } else if (mood === 'angry') {
      ctx.lineWidth = 11.5;
      ctx.beginPath();
      ctx.moveTo(mx - 54, my + 20);
      ctx.quadraticCurveTo(mx, my - 14, mx + 54, my + 20);
      ctx.stroke();
    } else if (mood === 'tired') {
      // Heavy panting mouth synced to breath cycle
      const h = 14 + breath * 16;
      ctx.beginPath();
      ctx.ellipse(mx, my + 10, 34, h, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#4B1D1A';
      ctx.fill();
      ctx.lineWidth = 9;
      ctx.stroke();
    } else if (mood === 'bored') {
      ctx.lineWidth = 10.5;
      ctx.beginPath();
      ctx.moveTo(mx - 44, my + 8 + breath * 3);
      ctx.quadraticCurveTo(mx, my + 2 - breath * 2, mx + 44, my + 10 + breath * 3);
      ctx.stroke();
    } else if (mood === 'dizzy') {
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(mx - 54, my + 8);
      ctx.bezierCurveTo(mx - 18, my - 18, mx + 18, my + 34, mx + 54, my + 8);
      ctx.stroke();
    } else if (mood === 'focused') {
      ctx.lineWidth = 10.5;
      ctx.beginPath();
      ctx.moveTo(mx - 38, my + 8);
      ctx.quadraticCurveTo(mx, my + 1, mx + 38, my + 9);
      ctx.stroke();

      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(mx - 12, my + 22);
      ctx.quadraticCurveTo(mx, my + 20, mx + 12, my + 22);
      ctx.stroke();
    } else {
      // 'calm' — relaxed chill half-smile with subtle breathing movement
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(mx - 34, my + 2);
      ctx.quadraticCurveTo(mx + 2, my + 13 + breath * 4, mx + 38, my - 4);
      ctx.stroke();
    }

    ctx.restore();
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
