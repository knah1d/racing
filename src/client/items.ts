// What can be bought for sixteen annas: names, colours, and a small picture of each.
import type { Part } from '../net/attire.ts';
import type { Item } from './purse.ts';

export const PART_NAMES: Record<Part, string> = { bells: 'ঘণ্টা', horns: 'শিং', wheels: 'চাকা', lungi: 'লুঙ্গি', gamcha: 'গামছা' };
/** The first of each is what everybody has. */
export const ITEM_NAMES: Record<Part, readonly string[]> = {
  bells: ['ঘণ্টা ছাড়া', 'পিতলের ঘণ্টা', 'ঘুঙুরের মালা', 'লাল ঝালর', 'কড়ির মালা'],
  horns: ['সাদামাটা শিং', 'আলতা শিং', 'সোনালি শিং', 'ডোরাকাটা শিং', 'লাল-সবুজ শিং'],
  wheels: ['সাদামাটা চাকা', 'গাঁদা ফুলের চাকা', 'শাপলা চাকা', 'রংধনু চাকা', 'পিতলের চাকা'],
  lungi: ['নীল চেক লুঙ্গি', 'লাল চেক লুঙ্গি', 'সবুজ চেক লুঙ্গি', 'সাদা লুঙ্গি', 'বাটিক লুঙ্গি'],
  gamcha: ['গাড়ির রঙের গামছা', 'লাল গামছা', 'হলুদ গামছা', 'ডোরাকাটা গামছা', 'ফুলতোলা গামছা'],
};

/** Horns from the head to the tip: each colour, and where it ends. */
export const HORNS: readonly (readonly [color: string, until: number][])[] = [
  [['#6b6257', 0.35], ['#8d8272', 0.75], ['#3a332c', 1]],
  [['#c8143c', 0.8], ['#ffd23a', 0.88], ['#c8143c', 1]],
  [['#e8a21c', 0.72], ['#fff0b0', 0.8], ['#ffc42e', 1]],
  [0, 1, 2, 3, 4, 5, 6].map((i) => [i % 2 ? '#fff6e2' : '#1f56c4', (i + 1) / 7]),
  [['#0b7a4b', 0.5], ['#fff6e2', 0.56], ['#d92332', 1]],
];
export const RAINBOW = [0xd92332, 0xf28a30, 0xffc83d, 0x3fae6a, 0x35c0c4, 0x2f7fd8, 0x8a4fc4, 0xe5187a];

/** Lines run both ways across the cloth: colour, distance and width as shares of the size of the check. */
interface Cloth {
  base: string;
  lines: readonly [color: string, every: number, width: number][];
  /** Only down the length of it. */
  striped?: boolean;
  flowers?: readonly [petal: string, heart: string];
  hem?: string;
}
export const CLOTHS: Record<'lungi' | 'gamcha', readonly Cloth[]> = {
  lungi: [
    { base: '#2d4a86', lines: [['#1d2f5c', 1, 0.4], ['#e8e4da', 1, 0.05], ['#c0392f', 2, 0.07]] },
    { base: '#a3222b', lines: [['#6d1019', 1, 0.42], ['#f6e7c8', 1, 0.07], ['#1b1230', 2, 0.09]], hem: '#4a0a12' },
    { base: '#1f7a4a', lines: [['#0e4a30', 1, 0.42], ['#ffd23a', 1, 0.06], ['#fff3d6', 2, 0.08]], hem: '#0b3a26' },
    { base: '#f1ebdc', lines: [['#e2d9c4', 1, 0.45], ['#c9bda4', 2, 0.03]], hem: '#b3202a' },
    { base: '#6a1f6e', lines: [], flowers: ['#ff9d2e', '#fff3d6'], hem: '#ffc61a' },
  ],
  gamcha: [
    { base: '#8d8d8d', lines: [['#d8d8d8', 1, 0.4], ['#ffffff', 1, 0.12]] },
    { base: '#d3202c', lines: [['#8f0f1a', 1, 0.4], ['#fff3e0', 1, 0.13]] },
    { base: '#ffc020', lines: [['#e08a10', 1, 0.4], ['#d3202c', 1, 0.13]] },
    { base: '#fff3e0', lines: [['#d3202c', 1, 0.3], ['#0b7a4b', 2, 0.35]], striped: true },
    { base: '#0c8a80', lines: [], flowers: ['#ff5fa0', '#ffd23a'] },
  ],
};

type Pen = CanvasRenderingContext2D;

/** Paints a piece of cloth. `check` is the size of one check, in pixels. */
export function paintCloth(pen: Pen, { base, lines, striped, flowers }: Cloth, x: number, y: number, width: number, height: number, check: number): void {
  pen.save();
  pen.beginPath();
  pen.rect(x, y, width, height);
  pen.clip();
  pen.fillStyle = base;
  pen.fillRect(x, y, width, height);
  for (const [color, every, wide] of lines) {
    pen.fillStyle = color;
    // Threads that cross are darker together, as in real weaving.
    pen.globalAlpha = striped ? 0.95 : 0.7;
    for (let at = 0; at < width; at += every * check) pen.fillRect(x + at, y, Math.max(1, wide * check), height);
    if (!striped) for (let at = 0; at < height; at += every * check) pen.fillRect(x, y + at, width, Math.max(1, wide * check));
  }
  pen.globalAlpha = 1;
  if (flowers) {
    for (let row = 0; row * check * 0.8 < height + check; row++) {
      for (let k = row % 2 ? 0.5 : 0; k * check < width + check; k++) flower(pen, x + k * check, y + row * check * 0.8, check * 0.36, flowers[0], flowers[1]);
    }
  }
  pen.restore();
}

function flower(pen: Pen, x: number, y: number, size: number, petal: string, heart: string): void {
  pen.fillStyle = petal;
  for (let i = 0; i < 6; i++) disc(pen, x + Math.cos((i / 6) * 2 * Math.PI) * size * 0.6, y + Math.sin((i / 6) * 2 * Math.PI) * size * 0.6, size * 0.36);
  pen.fillStyle = heart;
  disc(pen, x, y, size * 0.34);
}

function disc(pen: Pen, x: number, y: number, radius: number): void {
  pen.beginPath();
  pen.arc(x, y, radius, 0, 2 * Math.PI);
  pen.fill();
}

const NIGHT = '#1b1230';
const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** In a square of 100 by 100. */
const PICTURES: Record<Part, (pen: Pen, item: number) => void> = {
  bells(pen, item) {
    // A cord round an unseen neck, with what hangs from it.
    const at = (share: number) => [50 + Math.sin((share - 0.5) * 2.5) * 40, 14 + Math.cos((share - 0.5) * 2.5) * 50 - 6] as const;
    pen.lineWidth = 9;
    pen.strokeStyle = NIGHT;
    const cord = () => {
      pen.beginPath();
      for (let i = 0; i <= 20; i++) pen.lineTo(...at(i / 20));
      pen.stroke();
    };
    cord();
    pen.lineWidth = 5;
    pen.strokeStyle = item === 3 ? '#d3202c' : '#d9b27a';
    cord();
    const beads = (count: number, radius: number, color: string, tall = 1) => {
      for (let i = 0; i < count; i++) {
        const [x, y] = at((i + 0.5) / count);
        pen.fillStyle = color;
        pen.beginPath();
        pen.ellipse(x, y + 2, radius, radius * tall, 0, 0, 2 * Math.PI);
        pen.fill();
        pen.lineWidth = 2;
        pen.strokeStyle = NIGHT;
        pen.stroke();
      }
    };
    if (item === 2) beads(8, 7.5, '#ffc42e');
    if (item === 4) beads(9, 5.5, '#fff8ea', 1.45);
    if (item === 3) {
      for (let i = 0; i < 7; i++) {
        const [x, y] = at((i + 0.5) / 7);
        pen.beginPath();
        pen.moveTo(x, y);
        pen.lineTo(x + 7, y + 25);
        pen.lineTo(x - 7, y + 25);
        pen.closePath();
        pen.fillStyle = i % 2 ? '#ffc42e' : '#d3202c';
        pen.fill();
        pen.lineWidth = 2;
        pen.strokeStyle = NIGHT;
        pen.stroke();
      }
    }
    if (item === 1) {
      pen.beginPath();
      pen.moveTo(43, 55);
      pen.bezierCurveTo(30, 62, 36, 80, 26, 89);
      pen.lineTo(74, 89);
      pen.bezierCurveTo(64, 80, 70, 62, 57, 55);
      pen.closePath();
      pen.fillStyle = '#ffc42e';
      pen.fill();
      pen.lineWidth = 3;
      pen.strokeStyle = NIGHT;
      pen.stroke();
      pen.fillStyle = NIGHT;
      disc(pen, 50, 92, 5);
    }
  },
  horns(pen, item) {
    const curve = (v: number, side: number) => [50 + side * (12 + 32 * Math.sin(v * 1.9)), 84 - v * 72] as const;
    for (const side of [-1, 1]) {
      const draw = (extra: number, tone: (v: number) => string) => {
        for (let i = 0; i < 40; i++) {
          const v = i / 40;
          pen.strokeStyle = tone(v);
          pen.lineWidth = 17 * (1 - v * 0.8) + extra;
          pen.beginPath();
          pen.moveTo(...curve(v, side));
          pen.lineTo(...curve(v + 0.035, side));
          pen.stroke();
        }
      };
      draw(5, () => NIGHT);
      draw(0, (v) => HORNS[item].find(([, until]) => v < until)![0]);
    }
  },
  wheels(pen, item) {
    const ring = (radius: number, width: number, color: string) => {
      pen.lineWidth = width;
      pen.strokeStyle = color;
      pen.beginPath();
      pen.arc(50, 50, radius, 0, 2 * Math.PI);
      pen.stroke();
    };
    ring(39, 15, NIGHT);
    ring(39, 9, item === 4 ? '#ffc42e' : '#a9743c');
    const around = (count: number, radius: number, draw: (x: number, y: number, i: number, angle: number) => void) => {
      for (let i = 0; i < count; i++) draw(50 + Math.cos((i / count) * 2 * Math.PI) * radius, 50 + Math.sin((i / count) * 2 * Math.PI) * radius, i, (i / count) * 2 * Math.PI);
    };
    around(8, 34, (x, y, i) => {
      for (const [color, width] of [[NIGHT, 9], [item === 3 ? css(RAINBOW[i]) : '#a9743c', 5]] as const) {
        pen.strokeStyle = color;
        pen.lineWidth = width;
        pen.beginPath();
        pen.moveTo(50, 50);
        pen.lineTo(x, y);
        pen.stroke();
      }
    });
    pen.fillStyle = NIGHT;
    disc(pen, 50, 50, 11);
    pen.fillStyle = item === 4 ? '#ffc42e' : '#8a5a2c';
    disc(pen, 50, 50, 8);
    if (item === 1) around(14, 25, (x, y, i) => {
      pen.fillStyle = NIGHT;
      disc(pen, x, y, 7.5);
      pen.fillStyle = i % 2 ? '#ff9612' : '#ffd23a';
      disc(pen, x, y, 5.5);
    });
    if (item === 2) {
      around(8, 17, (x, y, i, angle) => {
        pen.beginPath();
        pen.ellipse(x, y, 13, 6.5, angle, 0, 2 * Math.PI);
        pen.fillStyle = i % 2 ? '#fff3f7' : '#f25c9b';
        pen.fill();
        pen.lineWidth = 2;
        pen.strokeStyle = NIGHT;
        pen.stroke();
      });
      pen.fillStyle = '#ffd23a';
      disc(pen, 50, 50, 7);
    }
    if (item === 4) around(12, 39, (x, y) => {
      pen.fillStyle = '#eaf6ff';
      disc(pen, x, y, 3);
    });
  },
  lungi(pen, item) {
    const cloth = CLOTHS.lungi[item];
    const outline = () => {
      pen.beginPath();
      pen.moveTo(28, 12);
      pen.lineTo(72, 12);
      pen.lineTo(84, 90);
      pen.lineTo(16, 90);
      pen.closePath();
    };
    pen.save();
    outline();
    pen.clip();
    paintCloth(pen, cloth, 12, 8, 76, 84, cloth.flowers ? 26 : 15);
    if (cloth.hem) {
      pen.fillStyle = cloth.hem;
      pen.fillRect(12, 78, 76, 6);
    }
    pen.fillStyle = 'rgb(0 0 0 / 0.2)';
    for (const x of [40, 57]) pen.fillRect(x, 24, 4, 70);
    pen.restore();
    outline();
    pen.lineWidth = 4;
    pen.strokeStyle = NIGHT;
    pen.stroke();
  },
  gamcha(pen, item) {
    const cloth = CLOTHS.gamcha[item];
    // Hung over a line, one end lower than the other.
    for (const [x, long] of [[48, 58], [18, 74]]) {
      paintCloth(pen, cloth, x, 14, 34, long, cloth.flowers ? 22 : 11);
      pen.lineWidth = 4;
      pen.strokeStyle = NIGHT;
      pen.strokeRect(x, 14, 34, long);
      pen.lineWidth = 2;
      for (let i = 3; i < 34; i += 5) {
        pen.beginPath();
        pen.moveTo(x + i, 14 + long);
        pen.lineTo(x + i, 21 + long);
        pen.stroke();
      }
    }
  },
};

/** A picture for a button. */
export function drawItem({ part, item }: Item, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const sharp = size * Math.min(3, devicePixelRatio);
  canvas.width = canvas.height = sharp;
  canvas.style.width = canvas.style.height = `${size}px`;
  const pen = canvas.getContext('2d')!;
  pen.scale(sharp / 100, sharp / 100);
  pen.lineJoin = 'round';
  PICTURES[part](pen, item);
  return canvas;
}
