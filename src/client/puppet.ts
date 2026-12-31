// Moves the joints of people who act: the driver before a race, and the two at the mike.
// Directions are those of the body: x is its left, y up and z ahead.
import * as THREE from 'three';
import { bone, type Vec } from './shapes.ts';

const [angles, turned, inverse] = [new THREE.Euler(), new THREE.Quaternion(), new THREE.Quaternion()];

/** One joint of a figure that stands as it was made. Its moves are measured from there, and carried along by the joints before it. */
export function createHinge(root: THREE.Object3D, name: string) {
  const joint = bone(root, name);
  root.updateWorldMatrix(true, true);
  root.getWorldQuaternion(inverse).invert();
  const [rest, home] = [joint.quaternion.clone(), joint.position.clone()];
  const own = joint.getWorldQuaternion(new THREE.Quaternion()).premultiply(inverse);
  const back = own.clone().invert();
  const above = joint.parent!.getWorldQuaternion(new THREE.Quaternion()).premultiply(inverse).invert();
  const [size, goal] = [joint.parent!.getWorldScale(new THREE.Vector3()).y / root.getWorldScale(new THREE.Vector3()).y, new THREE.Quaternion()];
  /** Turns it away from `from`, by default the way it was made. `share` 0..1 is how far it really goes. */
  const set = (way: THREE.Quaternion, share = 1, from = rest) => joint.quaternion.copy(from).slerp(goal.copy(rest).multiply(back).multiply(way).multiply(own), share);
  return {
    joint,
    set,
    /** Where it is, seen from the feet. */
    at: root.worldToLocal(joint.getWorldPosition(new THREE.Vector3())),
    turn: (x: number, y: number, z: number, share?: number, from?: THREE.Quaternion) => set(turned.setFromEuler(angles.set(x, y, z)), share, from),
    move: (x: number, y: number, z: number) => joint.position.set(x, y, z).applyQuaternion(above).divideScalar(size).add(home),
  };
}

const [upper, lower] = [new THREE.Quaternion(), new THREE.Quaternion()];
const [reach, aside, half] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** An arm that is told where its hand has to be, and to which side its elbow sticks out. */
export function createArm(root: THREE.Object3D, side: 'Left' | 'Right') {
  const [shoulder, elbow, wrist] = ['Arm', 'ForeArm', 'Hand'].map((part) => createHinge(root, side + part));
  const [first, second] = [elbow.at.clone().sub(shoulder.at), wrist.at.clone().sub(elbow.at)];
  const [long, short] = [first.length(), second.length()];
  for (const part of [first, second]) part.normalize();
  return {
    hand: wrist.joint,
    to(hand: Vec, out: Vec) {
      reach.set(...hand).sub(shoulder.at);
      const far = Math.min((long + short) * 0.985, Math.max(Math.abs(long - short) + 0.03, reach.length()));
      reach.normalize();
      const bend = (long ** 2 - short ** 2 + far ** 2) / (2 * far);
      aside.set(...out);
      aside.addScaledVector(reach, -aside.dot(reach)).normalize();
      half.copy(reach).multiplyScalar(bend).addScaledVector(aside, Math.sqrt(Math.max(0, long ** 2 - bend ** 2)));
      lower.setFromUnitVectors(second, reach.multiplyScalar(far).sub(half).normalize());
      upper.setFromUnitVectors(first, half.normalize());
      shoulder.set(upper);
      elbow.set(lower.premultiply(upper.invert()));
    },
  };
}
