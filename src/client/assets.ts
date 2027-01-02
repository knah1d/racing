import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const MODELS = ['ox', 'cart', 'driver', 'mama', 'fuli', 'palm', 'banana', 'house', 'people'] as const;
const IMAGES = [
  'ox-white', 'ox-brown', 'driver', 'mama', 'fuli', 'sky', 'road', 'road-normal', 'grass', 'field', 'tuft', 'mustard', 'tin', 'bamboo',
  'tree-jacaranda', 'tree-small', 'tree-island', 'tree-palm', 'tree-banana',
] as const;
/** These wrap a model from a GLB file, which counts image rows from the top. */
const ON_MODELS: readonly string[] = ['ox-white', 'ox-brown', 'driver', 'mama', 'fuli'];

const TILED: readonly string[] = ['road', 'road-normal', 'grass', 'field', 'tin', 'bamboo'];

export interface Assets {
  models: Record<(typeof MODELS)[number], GLTF>;
  images: Record<(typeof IMAGES)[number], THREE.Texture>;
}

/** Where a model or picture is. Browsers keep it for a year, so the address changes with the files (vite.config.ts). */
export const modelFile = (name: string) => `/models/${name}?v=${import.meta.env.VITE_MODELS}`;

/** Downloads every model and image. `progress` gets the finished share, 0..1. */
export async function loadAssets(progress: (share: number) => void): Promise<Assets> {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const textures = new THREE.TextureLoader();
  const total = MODELS.length + IMAGES.length;
  let done = 0;
  const each = async <K extends string, T>(names: readonly K[], load: (name: K) => Promise<T>) => {
    const pairs = names.map(async (name) => {
      const item = await load(name);
      progress(++done / total);
      return [name, item] as const;
    });
    return Object.fromEntries(await Promise.all(pairs)) as Record<K, T>;
  };
  const [models, images] = await Promise.all([
    each(MODELS, (name) => gltf.loadAsync(modelFile(`${name}.glb`))),
    each(IMAGES, async (name) => {
      const texture = await textures.loadAsync(modelFile(`${name}.webp`));
      if (name !== 'road-normal') texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = !ON_MODELS.includes(name);
      texture.anisotropy = 4;
      if (TILED.includes(name)) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      return texture;
    }),
  ]);
  return { models, images };
}
