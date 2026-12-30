// The painted tin plates that menus are made of, in the manner of rickshaw art:
// flat enamel, a rope of petals round the edge and half a lotus in every corner.

interface Enamel {
  field: string;
  band: string;
  petals: readonly [string, string];
}

const PLATES: Record<string, Enamel> = {
  red: { field: '#c4201c', band: '#ffc61a', petals: ['#e5187a', '#fff3d6'] },
  blue: { field: '#123f99', band: '#ffc61a', petals: ['#e5187a', '#fff3d6'] },
  green: { field: '#00756b', band: '#ff8a1f', petals: ['#fff3d6', '#ffd84a'] },
};

/** Each corner takes 48 of 144 units; the 48 between them repeat along the edges. */
export const CORNER = 48;
const SIZE = CORNER * 3;
const NIGHT = '#1b1230';

const petal = (x: number, y: number, turn: number, length: number, width: number, fill: string) =>
  `<path transform="translate(${x} ${y}) rotate(${turn})" d="M0 0C${width} ${length * 0.3} ${width * 0.8} ${length * 0.75} 0 ${length}C${-width * 0.8} ${length * 0.75} ${-width} ${length * 0.3} 0 0Z" fill="${fill}" stroke="${NIGHT}" stroke-width="1.2"/>`;

function plate({ field, band, petals: [bright, pale] }: Enamel): string {
  const side = (turn: number) => {
    let along = '';
    for (let x = CORNER + 6; x < SIZE - CORNER; x += 12) along += petal(x, 6, 0, 10, 5, (x / 6) % 4 === 1 ? bright : pale);
    return `<g transform="rotate(${turn} ${SIZE / 2} ${SIZE / 2})">${along}</g>`;
  };
  const corner = (turn: number) => {
    const back = [8, 26, 45, 64, 82].map((a) => petal(9, 9, -a, 37, 10, pale)).join('');
    const front = [17, 36, 54, 73].map((a) => petal(9, 9, -a, 27, 8, bright)).join('');
    return `<g transform="rotate(${turn} ${SIZE / 2} ${SIZE / 2})">${back}${front}<circle cx="11" cy="11" r="8" fill="${band}" stroke="${NIGHT}" stroke-width="1.2"/></g>`;
  };
  const turns = [0, 90, 180, 270];
  const line = (inset: number, width: number, color: string, fill = 'none') =>
    `<rect x="${inset}" y="${inset}" width="${SIZE - inset * 2}" height="${SIZE - inset * 2}" rx="${Math.max(2, 11 - inset / 2)}" fill="${fill}" stroke="${color}" stroke-width="${width}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${
    line(1.5, 3, NIGHT, band)}${line(18, 2.4, NIGHT, field)}${line(22, 1.6, pale)}${turns.map(side).join('')}${turns.map(corner).join('')}</svg>`;
}

const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/** Makes the plates known to the style sheet, as `--plate-red` and so on. */
export function paintSigns(): void {
  for (const [name, enamel] of Object.entries(PLATES)) document.documentElement.style.setProperty(`--plate-${name}`, url(plate(enamel)));
}
