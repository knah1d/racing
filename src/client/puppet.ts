// Moves the joints of people: the drivers, and the two at the mike. Most of it was captured from real ones; what no recording has is worked out here.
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
  const undo = rest.clone().invert();
  const [size, goal] = [joint.parent!.getWorldScale(new THREE.Vector3()).y / root.getWorldScale(new THREE.Vector3()).y, new THREE.Quaternion()];
  /** Turns it away from `from`, by default the way it was made. `share` 0..1 is how far it really goes. */
  const set = (way: THREE.Quaternion, share = 1, from = rest) => joint.quaternion.copy(from).slerp(goal.copy(rest).multiply(back).multiply(way).multiply(own), share);
  return {
    joint,
    /** Which way it was made, seen from the feet. */
    own,
    set,
    /** Where it is, seen from the feet. */
    at: root.worldToLocal(joint.getWorldPosition(new THREE.Vector3())),
    turn: (x: number, y: number, z: number, share?: number, from?: THREE.Quaternion) => set(turned.setFromEuler(angles.set(x, y, z)), share, from),
    /** Turns it on from where it is now. */
    more: (x: number, y: number, z: number) => joint.quaternion.premultiply(goal.copy(rest).multiply(back).multiply(turned.setFromEuler(angles.set(x, y, z))).multiply(own).multiply(undo)),
    move: (x: number, y: number, z: number) => joint.position.set(x, y, z).applyQuaternion(above).divideScalar(size).add(home),
  };
}

const [upper, lower, swing] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const [reach, aside, half, along] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** An arm that is told where its hand has to be. It goes there from wherever it is now, without twisting more than it has to. */
export function createArm(root: THREE.Object3D, side: 'Left' | 'Right') {
  const [shoulder, elbow, wrist] = ['Arm', 'ForeArm', 'Hand'].map((part) => bone(root, side + part));
  const [first, second, third] = [shoulder, elbow, wrist].map((joint) => createHinge(root, joint.name).at);
  const [long, short] = [first.distanceTo(second), second.distanceTo(third)];
  return {
    hand: wrist,
    /** `out` is the side to which its elbow sticks out, and `share` 0..1 how far it really goes there. */
    to(hand: Vec, out: Vec, share = 1) {
      stands(shoulder, root, hip, pelvis);
      reach.set(...hand).sub(hip);
      const far = Math.min((long + short) * 0.985, Math.max(Math.abs(long - short) + 0.03, reach.length()));
      reach.normalize();
      const bend = (long ** 2 - short ** 2 + far ** 2) / (2 * far);
      aside.set(...out);
      aside.addScaledVector(reach, -aside.dot(reach)).normalize();
      half.copy(reach).multiplyScalar(bend).addScaledVector(aside, Math.sqrt(Math.max(0, long ** 2 - bend ** 2)));
      reach.multiplyScalar(far).sub(half).normalize();
      upper.copy(pelvis).premultiply(swing.setFromUnitVectors(along.copy(elbow.position).applyQuaternion(pelvis).normalize(), half.normalize()));
      lower.copy(upper).multiply(elbow.quaternion);
      lower.premultiply(swing.setFromUnitVectors(along.copy(wrist.position).applyQuaternion(lower).normalize(), reach));
      shoulder.quaternion.slerp(wanted.copy(shoulder.quaternion).multiply(pelvis.invert()).multiply(upper), share);
      elbow.quaternion.slerp(wanted.copy(upper).invert().multiply(lower), share);
    },
    /** Lays the hand flat: the way its fingers point, and the way its palm looks. */
    lay(fingers: Vec, palm: Vec, share: number) {
      if (share < 0.01) return;
      stands(elbow, root, hip, pelvis);
      reach.set(...fingers).normalize();
      aside.set(...palm);
      aside.addScaledVector(reach, -aside.dot(reach)).normalize();
      wrist.quaternion.slerp(lying(reach, aside, wanted).premultiply(pelvis.invert()), share);
    },
  };
}

const [step, chain] = [new THREE.Matrix4(), new THREE.Matrix4()];
/** Where a joint is now and which way it is turned, seen from the feet. */
export function stands(joint: THREE.Object3D, root: THREE.Object3D, at: THREE.Vector3, way: THREE.Quaternion): void {
  chain.identity();
  for (let o = joint; o !== root; o = o.parent!) chain.premultiply(step.compose(o.position, o.quaternion, o.scale));
  chain.decompose(at, way, scaled);
}
const [scaled, hip, knee, across, third] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const [pelvis, bent, wanted] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const frame = new THREE.Matrix4();
/** The turn that lays something along a bone, with an axle across it. */
const lying = (along: THREE.Vector3, axle: THREE.Vector3, out: THREE.Quaternion) => out.setFromRotationMatrix(frame.makeBasis(along, axle, third.crossVectors(along, axle)));

/** A leg that is told where its ankle has to be, wherever the hips have gone. Its foot stays as flat as it was made. */
export function createLeg(root: THREE.Object3D, side: 'Left' | 'Right') {
  const parts = ['UpLeg', 'Leg', 'Foot'].map((part) => createHinge(root, side + part));
  const [thigh, shin, foot] = parts.map(({ joint }) => joint);
  const [top, middle, ankle] = parts.map(({ at }) => at);
  const [long, short] = [middle.distanceTo(top), ankle.distanceTo(middle)];
  // From how a bone lies to how its joint is turned.
  const ties = [[top, middle], [middle, ankle]].map(([from, to], i) => {
    const along = to.clone().sub(from).normalize();
    const axle = new THREE.Vector3(1, 0, 0).addScaledVector(along, -along.x).normalize();
    return lying(along, axle, new THREE.Quaternion()).invert().multiply(parts[i].own);
  });
  const [kept, way, bow] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  const leg = {
    /** Where the ankle was made. */
    ankle: ankle.toArray() as Vec,
    /** Remembers where its foot is now, and where its knee points. */
    keep() {
      stands(thigh, root, hip, way);
      stands(shin, root, bow, way);
      bow.sub(hip).z += 0.02;
      stands(foot, root, kept, way);
    },
    /** Puts it back there, now that the hips have gone `down` by so much. If it was in the air, it goes along with them. */
    back(down: number) {
      kept.y -= down * THREE.MathUtils.smoothstep(kept.y - ankle.y, 0.02, 0.2);
      leg.to(kept.toArray() as Vec, bow.toArray() as Vec);
      foot.quaternion.copy(lower).invert().multiply(way);
    },
    /** `ahead` is where the knee points, `tip` how far the toes point down, and `share` 0..1 how far it goes there from where it is. */
    to(place: Vec, ahead: Vec, tip = 0, share = 1) {
      stands(thigh.parent!, root, hip, pelvis);
      hip.add(half.copy(thigh.position).applyQuaternion(pelvis).multiply(scaled));
      reach.set(...place).sub(hip);
      const far = Math.min((long + short) * 0.999, Math.max(Math.abs(long - short) + 0.02, reach.length()));
      reach.normalize();
      const bend = (long ** 2 - short ** 2 + far ** 2) / (2 * far);
      aside.set(...ahead);
      aside.addScaledVector(reach, -aside.dot(reach)).normalize();
      across.crossVectors(aside, reach);
      knee.copy(reach).multiplyScalar(bend).addScaledVector(aside, Math.sqrt(Math.max(0, long ** 2 - bend ** 2)));
      reach.multiplyScalar(far).sub(knee).normalize();
      // Each one seen from the one before it.
      lying(knee.normalize(), across, upper).multiply(ties[0]);
      lying(reach, across, lower).multiply(ties[1]);
      bent.setFromAxisAngle(across, tip).multiply(parts[2].own);
      thigh.quaternion.slerp(wanted.copy(pelvis).invert().multiply(upper), share);
      shin.quaternion.slerp(wanted.copy(upper).invert().multiply(lower), share);
      foot.quaternion.slerp(wanted.copy(lower).invert().multiply(bent), share);
    },
    /** How far its thigh and its shin lean ahead now, in radians from straight down. */
    leans(): [thigh: number, shin: number] {
      stands(thigh, root, hip, pelvis);
      const lean = (next: THREE.Object3D) => {
        half.copy(next.position).applyQuaternion(pelvis);
        return Math.atan2(half.z, -half.y);
      };
      const first = lean(shin);
      pelvis.multiply(shin.quaternion);
      return [first, lean(foot)];
    },
  };
  return leg;
}

/** From the right of a body to its left. */
const ACROSS = new THREE.Vector3(1, 0, 0);

/** The front and the back of a lungi or a sari: they go along with whichever leg pushes them, and hang down otherwise. `wind` 0..1 blows from ahead. */
export function createDrape(root: THREE.Object3D, legs: readonly ReturnType<typeof createLeg>[]) {
  const [hips, front, frontLow, back, backLow] = ['Hips', 'WrapFront', 'WrapFrontLow', 'WrapBack', 'WrapBackLow'].map((name) => bone(root, name));
  return (wind = 0, time = 0) => {
    const [[one, low], [other, below]] = legs.map((leg) => leg.leans());
    const [middle, under] = [(one + other) / 2, (low + below) / 2];
    const [apart, wide] = [0.4 * Math.abs(one - other), 0.4 * Math.abs(low - below)];
    const ahead = Math.max(0, middle + apart);
    const behind = Math.min(0, middle - apart) - wind * (0.1 + 0.06 * Math.sin(time * 7.3));
    const aheadLow = Math.max(Math.min(ahead, 0.1), under + wide);
    const behindLow = Math.max(-0.5, Math.min(0, under - 0.9 * wide)) - wind * (0.16 + 0.12 * Math.sin(time * 9.1 + 1));
    stands(hips, root, hip, pelvis);
    pelvis.invert();
    front.quaternion.copy(pelvis).multiply(bent.setFromAxisAngle(ACROSS, -ahead));
    back.quaternion.copy(pelvis).multiply(bent.setFromAxisAngle(ACROSS, -behind));
    frontLow.quaternion.setFromAxisAngle(ACROSS, ahead - aheadLow);
    backLow.quaternion.setFromAxisAngle(ACROSS, behind - behindLow);
  };
}

const [read, found] = [new THREE.Quaternion(), [0, 0, 0, 0]];
const LIMB = /(Arm|Hand|Leg|Foot|Toe)$/;

/** Moves that were captured from real people, for one figure with the same joints. All pictures of a move were taken at even distances. */
export function createMoves(root: THREE.Object3D, clips: readonly THREE.AnimationClip[]) {
  // After every turn of a joint three.js finds its three angles as well, which takes longer than the turn. Nobody asks for them.
  root.traverse((o) => {
    if (o instanceof THREE.Bone) Object.assign(o.quaternion, { _onChangeCallback() {} });
  });
  const moves = Object.fromEntries(clips.map(({ name, duration, tracks }) => {
    const last = tracks[0].times.length - 1;
    const parts = tracks.map((track) => {
      const [joint, what] = track.name.split('.');
      const { values } = track;
      const size = track.getValueSize();
      // Whether it ends the way it begins. A turn and its opposite are the same turn.
      const [first, end] = [values.slice(0, size), values.slice(-size)];
      const alike = first.reduce((sum, v, i) => sum + v * end[i], 0);
      const round = size === 4 ? Math.abs(alike) > 0.999 : first.every((v, i) => Math.abs(v - end[i]) < 0.02);
      return { joint: root.getObjectByName(joint)!, turns: what === 'quaternion', values, size, round, opposite: size === 4 && alike < 0 ? -1 : 1 };
    });
    const trunk = parts.filter(({ joint }) => !LIMB.test(joint.name));
    return [name, { seconds: duration, last, circles: last > 0 && parts.every(({ round }) => round), parts, trunk }];
  }));
  return {
    seconds: (name: string) => moves[name].seconds,
    /**
     * Puts every joint of a move where it has it at one moment; one that runs in circles starts again, any other holds still at its end.
     * `share` 0..1 is how far they go there from where they are. Without `limbs` it leaves arms and legs alone.
     */
    play(name: string, time: number, share = 1, limbs = true) {
      const { seconds, last, circles, parts, trunk } = moves[name];
      const at = last && ((circles ? time % seconds : Math.min(time, seconds)) / seconds) * last;
      const now = Math.min(Math.floor(at), Math.max(0, last - 1));
      const t = at - now;
      // A smooth way through the pictures: it also knows the one before and the one after the two it is between.
      const a = (-t + 2 * t ** 2 - t ** 3) / 2;
      const b = 1 + (-5 * t ** 2 + 3 * t ** 3) / 2;
      const c = (t + 4 * t ** 2 - 3 * t ** 3) / 2;
      const d = (t ** 3 - t ** 2) / 2;
      const next = Math.min(last, now + 1);
      const before = now > 0 ? now - 1 : circles ? last - 1 : 0;
      const after = now + 2 <= last ? now + 2 : circles ? 1 : last;
      for (const { joint, turns, values, size, opposite } of limbs ? parts : trunk) {
        const [first, fourth] = [before > now ? a * opposite : a, after < now ? d * opposite : d];
        for (let i = 0; i < size; i++) found[i] = first * values[before * size + i] + b * values[now * size + i] + c * values[next * size + i] + fourth * values[after * size + i];
        if (turns) joint.quaternion.slerp(read.fromArray(found).normalize(), share);
        else joint.position.lerp(half.fromArray(found), share);
      }
    },
  };
}
