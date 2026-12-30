// The little tin plate at the back of a cart, with the driver's name painted on it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cleanName } from '../net/protocol.ts';
import { canvasTexture } from './world.ts';

const [WIDTH, HEIGHT] = [1.24, 0.31];
/** The same shape in pixels. */
const [W, H] = [512, 128];
/** How far it leans back, so that whoever drives behind can read it from above. */
const LEAN = 0.42;
const NIGHT = '#1b1230';
const LETTERING = '700 78px Atma, "Noto Sans Bengali", "Bangla Sangam MN", sans-serif';

/** Everything but the painted side takes the dark colour from the corner of the picture. */
const dark = (part: THREE.BufferGeometry) => {
  const { uv } = part.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.002, 0.004);
  return part;
};
const plate = mergeGeometries([
  new THREE.PlaneGeometry(WIDTH, HEIGHT).rotateY(Math.PI).translate(0, 0, -0.014),
  dark(new THREE.BoxGeometry(WIDTH, HEIGHT, 0.026)),
  // Two sticks hold it to the planks.
  ...[-0.4, 0.4].map((x) => dark(new THREE.BoxGeometry(0.045, 0.045, 0.42).rotateX(-LEAN).translate(x, 0.02, 0.2))),
]).translate(0, -HEIGHT / 2, 0);

function paintPlate(c: CanvasRenderingContext2D, field: string, name: string): void {
  c.fillStyle = NIGHT;
  c.fillRect(0, 0, W, H);
  c.fillStyle = '#ffc61a';
  c.fillRect(6, 6, W - 12, H - 12);
  c.fillStyle = NIGHT;
  c.fillRect(15, 15, W - 30, H - 30);
  c.fillStyle = field;
  c.fillRect(19, 19, W - 38, H - 38);
  // Half a flower at each end, as on the backs of rickshaws.
  for (const [x, way] of [[19, 1], [W - 19, -1]]) {
    for (let i = -2; i <= 2; i++) {
      c.save();
      c.translate(x, H / 2);
      c.rotate(i * 0.62);
      c.beginPath();
      c.ellipse(way * 19, 0, 17, 9, 0, 0, Math.PI * 2);
      c.fillStyle = i % 2 ? '#e5187a' : '#fff3d6';
      c.fill();
      c.restore();
    }
    c.beginPath();
    c.arc(x, H / 2, 10, -Math.PI / 2, Math.PI / 2, way < 0);
    c.fillStyle = '#ffc61a';
    c.fill();
  }
  c.font = LETTERING;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  // Bangla hangs from a line and goes deep below it, so each name is centred by what it really covers.
  const { width, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = c.measureText(name);
  const size = Math.min(1, (W - 130) / width, 84 / (up + down));
  c.translate(W / 2, H / 2);
  c.scale(size, size);
  c.translate(0, (up - down) / 2);
  c.lineJoin = 'round';
  c.lineWidth = 11;
  c.strokeStyle = NIGHT;
  c.strokeText(name, 0, 0);
  c.fillStyle = '#fff3d6';
  c.fillText(name, 0, 0);
}

/** `paint` is the colour of the cart. There is no board until somebody writes a name on it. */
export function createNameBoard(paint: number) {
  const texture = canvasTexture(W, H, () => {});
  texture.anisotropy = 4;
  const material = new THREE.MeshLambertMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0 });
  const object = new THREE.Mesh(plate, material);
  object.castShadow = true;
  object.visible = false;
  object.rotation.x = LEAN;
  const field = `#${new THREE.Color(paint).multiplyScalar(0.72).getHexString()}`;
  const c = (texture.image as HTMLCanvasElement).getContext('2d')!;
  let written = '';
  const draw = () => {
    c.resetTransform();
    paintPlate(c, field, written);
    texture.needsUpdate = true;
  };
  return {
    object,
    /** Cheap to call when nothing changes. */
    write(raw: string) {
      if (raw === written) return;
      written = raw;
      object.visible = !!cleanName(raw);
      if (!object.visible) return;
      draw();
      // The letters of the other alphabet may still have to be fetched.
      if (!document.fonts.check(LETTERING, raw)) void document.fonts.load(LETTERING, raw).then(() => written === raw && draw(), () => {});
    },
    /** By the light of the lantern. */
    light: (night: boolean) => (material.emissiveIntensity = night ? 0.3 : 0),
    /** Lets it flap: `beat` runs on with the steps of the oxen, `force` is 0..1. */
    swing: (beat: number, force: number) => (object.rotation.x = LEAN + Math.sin(beat) * 0.07 * force),
    dispose() {
      texture.dispose();
      material.dispose();
    },
  };
}
