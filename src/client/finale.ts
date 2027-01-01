// The moments between the finish line and the results. Everybody is shown from the front;
// a winner gets flowers, colours and a dancing village.
import * as THREE from 'three';
import type { CartState } from '../sim/cart.ts';
import { el } from './input.ts';

/** How long it lasts, in seconds: winning is worth more. */
const [ARRIVAL, TRIUMPH] = [1.9, 4.8];
/** Thumbs are still busy at the finish, so a tap means "enough" only after this many seconds. */
const BUSY = 0.9;
/** When the winner's prize is named, in place of the first word. */
const PRIZE = 2.2;

const PETALS = 640;
const MARIGOLD = [0xff8c10, 0xffc42e, 0xffa51c, 0xffc42e, 0xff8c10, 0xe5187a, 0xfff3d6].map((c) => new THREE.Color(c));
/** The powder people throw at a feast, in clouds of so many puffs each. */
const CLOUDS = 12;
const PUFFS = 20;
const POWDER = [0xe5187a, 0xffb81c, 0x19a55a, 0xff6a14, 0x2f7fd8].map((c) => new THREE.Color(c));
const LINGER = 2.4;

const between = (from: number, to: number) => from + Math.random() * (to - from);
const picture = (paint: (pen: CanvasRenderingContext2D) => void) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  paint(canvas.getContext('2d')!);
  return new THREE.CanvasTexture(canvas);
};

/** Many small things in the air. The same kind of material as the dust, so it needs no shader of its own. */
function createCloud(count: number, size: number, map: THREE.Texture) {
  const places = new Float32Array(count * 3);
  const colors = new Float32Array(count * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ map, size, vertexColors: true, transparent: true, depthWrite: false }));
  points.frustumCulled = false;
  return {
    points, places, colors, speeds: new Float32Array(count * 3), next: 0,
    sent: () => (geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true),
  };
}

export function createFinale() {
  const word = el('cheer');
  const onward = el('onward');
  const petals = createCloud(PETALS, 0.23, picture((pen) => {
    pen.translate(32, 32);
    pen.rotate(0.6);
    pen.fillStyle = '#fff';
    pen.beginPath();
    pen.ellipse(0, 0, 27, 14, 0, 0, 2 * Math.PI);
    pen.fill();
    pen.strokeStyle = 'rgb(0 0 0 / 0.25)';
    pen.lineWidth = 3;
    pen.stroke();
  }));
  // Ragged and grainy, as flung powder is.
  const powder = createCloud(CLOUDS * PUFFS, 1.5, picture((pen) => {
    for (let i = 0; i < 90; i++) {
      const [angle, far] = [Math.random() * 2 * Math.PI, Math.random() ** 0.8 * 24];
      const [x, y, radius] = [32 + Math.cos(angle) * far, 32 + Math.sin(angle) * far, between(1.5, 7.5) * (1 - far / 34)];
      const soft = pen.createRadialGradient(x, y, 0, x, y, radius);
      soft.addColorStop(0, 'rgb(255 255 255 / 0.5)');
      soft.addColorStop(1, 'rgb(255 255 255 / 0)');
      pen.fillStyle = soft;
      pen.fillRect(0, 0, 64, 64);
    }
  }));
  const ages = new Float32Array(CLOUDS * PUFFS).fill(LINGER);
  const object = new THREE.Group();
  object.add(petals.points, powder.points);

  let time = Infinity;
  let lasts = 0;
  let won = false;
  let prize = '';
  let owed = 0;
  let clouds = 0;
  const end = () => (time = Infinity);
  // The whole tap: ending it halfway would let the finger land on the results.
  onward.addEventListener('click', end);
  addEventListener('keydown', (e) => e.code === 'Enter' && time > BUSY && end());

  // A new element each time, so that it lands afresh.
  const write = (text: string) => word.replaceChildren(Object.assign(document.createElement('b'), { textContent: text }));

  /** A petal thrown from the side of the road, or, before anybody looks, one already on its way down. */
  function petal({ x, z, heading, speed }: CartState, flying: boolean) {
    const [ahead, side] = [flying ? between(-4, 8) : between(0, 9) + speed * 0.7, flying ? between(-5, 5) : Math.random() < 0.5 ? -6.5 : 6.5];
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const i = petals.next;
    petals.next = (i + 1) % PETALS;
    petals.places.set([x + sin * ahead + cos * side, flying ? between(0.5, 6.5) : between(1.4, 2.2), z + cos * ahead - sin * side], i * 3);
    const inward = flying ? 0 : -Math.sign(side) * between(2, 7);
    petals.speeds.set([cos * inward, flying ? -1 : between(5, 8.5), -sin * inward], i * 3);
    const color = MARIGOLD[Math.floor(Math.random() * MARIGOLD.length)];
    petals.colors.set([color.r, color.g, color.b, 1], i * 4);
  }

  function cloud({ x, z, heading, speed }: CartState) {
    const side = (clouds % 2 ? -1 : 1) * between(3.2, 6.2);
    const ahead = between(-3, 5) + speed * 0.3;
    const color = POWDER[clouds++ % POWDER.length];
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    for (let k = 0; k < PUFFS; k++) {
      const i = powder.next;
      powder.next = (i + 1) % (CLOUDS * PUFFS);
      powder.places.set([x + sin * ahead + cos * side + between(-0.3, 0.3), between(1.2, 1.8), z + cos * ahead - sin * side + between(-0.3, 0.3)], i * 3);
      const inward = -Math.sign(side) * between(0, 5);
      powder.speeds.set([cos * inward + between(-2, 2), between(0.4, 6), -sin * inward + between(-2, 2)], i * 3);
      powder.colors.set([color.r, color.g, color.b, 0], i * 4);
      ages[i] = 0;
    }
  }

  return {
    object,
    isOn: () => time < lasts,
    /** Seconds since the finish; only counts while it is on. */
    time: () => time,
    /** 1 while there is something to celebrate. */
    joy: () => (won && time < lasts ? 1 : 0),
    end,
    /** `winnings` names the prize; empty for whoever has not won. */
    begin(text: string, winnings: string, view: CartState) {
      [time, won, prize, owed, clouds] = [0, !!winnings, winnings, 0, 0];
      lasts = won ? TRIUMPH : ARRIVAL;
      write(text);
      word.className = won ? 'won' : '';
      if (won) for (let i = 0; i < PETALS * 0.35; i++) petal(view, true);
    },
    /** Call every frame. */
    update(view: CartState, dt: number) {
      time += dt;
      const on = time < lasts;
      word.hidden = !on;
      onward.hidden = !on || time < BUSY;
      document.documentElement.classList.toggle('finale', on);
      if (on && won) {
        for (owed += dt * 125; owed >= 1; owed--) petal(view, false);
        if (clouds < CLOUDS && time > clouds * 0.36) cloud(view);
        if (prize && time > PRIZE) {
          write(prize);
          word.className = 'won prize';
          prize = '';
        }
      }
      for (let i = 0; i < PETALS; i++) {
        const [k, y] = [i * 3, petals.places[i * 3 + 1]];
        if (y <= 0.05) {
          // They lie on the road for a while.
          petals.colors[i * 4 + 3] = Math.max(0, petals.colors[i * 4 + 3] - dt * 0.12);
          continue;
        }
        const drag = Math.exp(-1.5 * dt);
        petals.speeds[k] *= drag;
        petals.speeds[k + 2] *= drag;
        petals.speeds[k + 1] = Math.max(-1.7, petals.speeds[k + 1] - 9 * dt);
        const flutter = Math.sin(time * 5 + i * 1.7) * 0.8;
        petals.places[k] += (petals.speeds[k] + flutter) * dt;
        petals.places[k + 1] = Math.max(0.05, y + petals.speeds[k + 1] * dt);
        petals.places[k + 2] += (petals.speeds[k + 2] + Math.cos(time * 4 + i) * 0.6) * dt;
      }
      for (let i = 0; i < ages.length; i++) {
        ages[i] = Math.min(LINGER, ages[i] + dt);
        const slower = Math.exp(-2.2 * dt);
        for (let k = i * 3; k < i * 3 + 3; k++) {
          powder.speeds[k] *= slower;
          powder.places[k] += powder.speeds[k] * dt;
        }
        const share = ages[i] / LINGER;
        powder.colors[i * 4 + 3] = 0.75 * Math.min(1, share * 12) * (1 - share) ** 1.6;
      }
      petals.sent();
      powder.sent();
    },
  };
}
