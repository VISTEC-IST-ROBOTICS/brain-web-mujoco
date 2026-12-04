// Food for the zoo's robots: a piece of fruit on the spot each robot's brain
// is walking to (brain.target in zoo.js), so you can see where it's headed.
// Each robot has its own fruit (its favourite); food dropped by a click can be
// any fruit (brain.fedKind). The fruit pops up when the robot sets off,
// hovers over a ring on the grass, and gets eaten (a hop up and away) when
// the robot gets there. If the robot changes its mind (turns back from
// another robot, rests, is reset) the fruit shrinks away instead.
import * as THREE from 'three';

// The fruits: robot number i's favourite is FRUITS[i] (more robots than
// fruits reuse them).
export const FRUITS = [
  { name: 'apple', emoji: '🍎', body: 0xd8342c, scale: [1, 1, 0.86] },
  { name: 'orange', emoji: '🍊', body: 0xf28c1c, scale: [1, 1, 0.95] },
  { name: 'grapes', emoji: '🍇', body: 0x7b4bc4, scale: [0.8, 0.8, 0.8] },
  { name: 'lemon', emoji: '🍋', body: 0xf2cf2a, scale: [0.85, 0.85, 1.25] },
  { name: 'pear', emoji: '🍐', body: 0x9ccc3a, scale: [0.9, 0.9, 1.15] },
  { name: 'peach', emoji: '🍑', body: 0xe8577e, scale: [1, 1, 0.9] },
];
const RADIUS = 0.075; // m, the fruit's size before its shape's scale
const HOVER = 0.16; // m, the fruit's middle over the grass
const EAT_RANGE = 0.6; // m: a robot this near its fruit when it lets go of it has eaten it
const GROW = 0.35; // s to pop up
const SHRINK = 0.3; // s to go

const stem = new THREE.MeshStandardMaterial({ color: 0x5a3d24, roughness: 0.9 });
const leaf = new THREE.MeshStandardMaterial({ color: 0x3f8f3a, roughness: 0.8, flatShading: true, side: THREE.DoubleSide });

// The fruit for robot number i: a group to add to the scene, and an
// update(robot, dt, time) to call every frame after the robot's brain,
// which returns the fruit (an entry of FRUITS) on the frame the robot eats
// it, else null.
export function createFood(i) {
  const favourite = i % FRUITS.length;
  let kind = FRUITS[favourite];
  const root = new THREE.Group(); // on the grass, at the target
  root.visible = false;

  // A ring on the grass in the fruit's colour, marking the spot.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.11, 0.15, 32),
    new THREE.MeshBasicMaterial({ color: kind.body, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  ring.position.z = 0.004;
  root.add(ring);

  // The fruit: a faceted ball with a stem and a leaf, hovering.
  const fruit = new THREE.Group();
  const ball = new THREE.Mesh(
    new THREE.IcosahedronGeometry(RADIUS, 1),
    new THREE.MeshStandardMaterial({
      color: kind.body, emissive: kind.body, emissiveIntensity: 0.25, roughness: 0.45, flatShading: true,
    }),
  );
  ball.castShadow = true;
  fruit.add(ball);
  const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.045, 5), stem);
  twig.rotation.x = Math.PI / 2;
  fruit.add(twig);
  const blade = new THREE.Mesh(new THREE.CircleGeometry(0.03, 5), leaf);
  blade.scale.set(1, 0.5, 1);
  blade.rotation.set(0.5, -0.6, 0);
  fruit.add(blade);
  fruit.position.z = HOVER;
  root.add(fruit);
  // Dresses the fruit as FRUITS[k].
  const dress = (k) => {
    kind = FRUITS[k];
    ball.material.color.set(kind.body);
    ball.material.emissive.set(kind.body);
    ring.material.color.set(kind.body);
    ball.scale.set(...kind.scale);
    const top = RADIUS * kind.scale[2];
    twig.position.z = top + 0.015;
    blade.position.set(0.025, 0, top + 0.018);
  };
  dress(favourite);

  const at = new THREE.Vector2(); // where the fruit is
  let size = 0; // 0 (gone) to 1
  let leaving = null; // null, 'eaten' or 'dropped' while it goes
  let t = 0; // s into popping up or going

  return {
    object: root,
    favourite: FRUITS[favourite],
    color: `#${new THREE.Color(kind.body).getHexString()}`, // the favourite's, sRGB, for CSS
    update(robot, dt, time) {
      const { brain } = robot;
      let ate = null;
      const wanted = brain.state === 'walk' && brain.backing <= 0 ? brain.target : null;
      const moved = root.visible && (!wanted || wanted.distanceToSquared(at) > 1e-6);

      if (moved && !leaving) {
        leaving = robot.pos.distanceTo(at) < EAT_RANGE + robot.size ? 'eaten' : 'dropped';
        t = 0;
        if (leaving === 'eaten') ate = kind;
      }
      if (leaving) {
        // Going: eaten fruit hops up and spins as it shrinks; dropped fruit
        // just shrinks.
        t += dt;
        const k = Math.min(1, t / SHRINK);
        size = 1 - k * k;
        if (leaving === 'eaten') {
          fruit.position.z = HOVER + 0.25 * Math.sin(k * Math.PI * 0.8);
          fruit.rotation.z += dt * 14;
        }
        if (k >= 1) {
          leaving = null;
          root.visible = false;
          size = 0;
        }
      } else if (!root.visible && wanted) {
        at.copy(wanted);
        dress(brain.fed && brain.fedKind != null ? brain.fedKind : favourite);
        root.position.set(at.x, at.y, 0);
        root.visible = true;
        t = 0;
      }
      if (root.visible && !leaving) {
        // Popping up (with a little overshoot), then bobbing gently.
        t += dt;
        const k = Math.min(1, t / GROW);
        size = 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; // ease out, overshooting a little
        fruit.position.z = HOVER + 0.025 * Math.sin(time * 2.6 + i * 1.7);
        fruit.rotation.z += dt * 0.8;
      }
      fruit.scale.setScalar(Math.max(size, 1e-3));
      ring.scale.setScalar(Math.max(Math.min(size, 1), 1e-3));
      ring.material.opacity = 0.55 * Math.min(size, 1);
      return ate;
    },
  };
}
