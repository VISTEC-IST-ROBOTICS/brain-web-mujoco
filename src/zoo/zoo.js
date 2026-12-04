// The Robot Zoo (zoo.html): every robot from the menu walking around one
// shared pen on its own. Each robot is a full robot page's simulation (its
// MJCF model in MuJoCo, its Python controller in Pyodide, one runtime
// shared by all), fed stick input by a small wander "brain" here instead of
// a user: walk to a random spot (marked by a piece of fruit, food.js),
// sometimes stop for a rest, keep away from the fence and from each other.
//
// Each robot simulates in a world of its own (MuJoCo never sees the others),
// placed in the pen by a group transform: a turn by `yaw` and a shift. So
// robots don't collide; the brains steer them around each other instead.
//
// Nothing loads until the stage is in view, and the simulations pause while
// it is out of view.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import loadMujoco from '@mujoco/mujoco';
import { loadPythonRobot } from '../robots/python.js';
import { createSimulation, fetchModelFiles } from '../simulation.js';
import { buildGeoms, hasVisualOnlyGeoms, hideCollisionGeoms, syncGeoms } from '../render/geoms.js';
import { attachVisuals, loadVisuals, syncBodies } from '../render/visuals.js';
import { buildLogoSign } from '../render/logo.js';
import { simplifyGeometry } from '../render/simplify.js';
import { FRUITS, createFood } from './food.js';
import { createMoods } from './moods.js';

// The pen: an ellipse with these half-axes, in m.
const PEN = { a: 3.6, b: 2.4 };
// Where robots aim and turn back, as a fraction of the way to the fence.
const TARGET_REACH = 0.62;
const TURN_BACK = 0.78;
const LOST = 1.15; // past the fence: put back in the pen
const KEEP_APART = 0.35; // m of room robots keep between their footprints
const FEED_REACH = TARGET_REACH; // food dropped further out than this (fraction of the way to the fence) is moved in to it
const FED_PATIENCE = 45; // s a robot keeps going for food it was given before giving up
const MAX_FRAME_TIME = 1 / 30; // s; slower frames slow the zoo down instead of piling up steps
const ROOT = 1; // the robot's root body (body 0 is the world)
// The world around the pen: a daytime sky (overhead, at the horizon), the
// lawn's green reaching out to the mountains, and haze toward the horizon
// (fog of the horizon's colour, from FOG.near to FOG.far m beyond the
// camera's target).
const SKY = { top: 0x3f86cf, horizon: 0xcfe3ef };
const LAWN_COLOR = '#2d4a2b';
const GROUND_RADIUS = 160; // m
const FOG = { near: 6, far: 150 };

// Phones, tablets and low-end computers get a lighter scene: fewer pixels
// and grass, softer-edged but cheaper shadows, and 30 frames a second
// (the physics still runs at real time). On every device the resolution
// drops further if frames keep coming late.
const LOW_END = matchMedia('(pointer: coarse)').matches
  || (navigator.hardwareConcurrency ?? 8) <= 4
  || (navigator.deviceMemory ?? 8) <= 4;
const QUALITY = LOW_END
  ? { pixelRatio: 1.25, antialias: false, shadowMap: 1024, softShadows: false, fps: 30, tufts: 300 }
  : { pixelRatio: 1.5, antialias: true, shadowMap: 2048, softShadows: true, fps: 60, tufts: 700 };
const MIN_PIXEL_RATIO = 1;
// Robot meshes are simplified to this grid (m): about a pixel from the
// default view, so they look the same with a fraction of the triangles.
const MESH_DETAIL = 0.004;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const penRadius = (x, y) => Math.hypot(x / PEN.a, y / PEN.b); // 1 = on the fence

// section: the element holding the stage (.zoo-stage), its status line
// (.zoo-status) and, optionally, the controls: the food picker (.zoo-food),
// the robots' show/hide toggles (.zoo-roster) and a button putting every
// robot back at its starting spot (.zoo-reset).
// cards: the robot menu's cards.
export function createZoo(section, cards) {
  const stageEl = section.querySelector('.zoo-stage');
  const statusEl = section.querySelector('.zoo-status');
  let started = false;
  let visible = false;
  let zoo = null;

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !started) {
      started = true;
      zoo = startZoo(section, stageEl, statusEl, cards);
    }
    zoo?.setRunning(visible);
  }, { rootMargin: '100px' }).observe(stageEl);
  section.querySelector('.zoo-reset')?.addEventListener('click', () => zoo?.reset());
}

function startZoo(section, stageEl, statusEl, cards) {
  const world = createWorld(stageEl);
  const robots = []; // every robot loaded
  let shown = []; // the ones in the pen (not hidden with the roster)
  const moods = createMoods();
  const roster = createRoster(section.querySelector('.zoo-roster'), (robot, show) => {
    if (show) placeRobot(robot, freeSpot(robot, shown));
    showRobot(robot, show);
    shown = robots.filter((r) => !r.hidden);
  });
  const ate = new Map(); // robots that ate their fruit this frame -> the fruit
  // Every robot's fruit, in one group so Show: Food can hide them all (they
  // still get eaten, and dropped food still feeds).
  const foodLayer = new THREE.Group();
  world.scene.add(foodLayer);
  createShowToggles(section, stageEl, foodLayer);
  const status = (text) => {
    statusEl.textContent = text;
    statusEl.hidden = !text;
  };

  // Load everything, then let robots into the pen one at a time (compiling
  // a model holds up the page for a moment).
  (async () => {
    status('Waking up the robots: loading the physics engine and Python…');
    const mujocoReady = loadMujoco();
    const downloads = cards.map((card) => ({
      card,
      files: fetchModelFiles(card.model),
      visuals: card.visuals ? loadVisuals(card.visuals) : null,
    }));
    downloads.forEach((d) => [d.files, d.visuals].forEach((p) => p?.catch(() => {}))); // reported below
    const mujoco = await mujocoReady;
    let failed = 0;
    for (const [i, d] of downloads.entries()) {
      try {
        const robotDef = await loadPythonRobot(d.card.name, undefined, {
          onError: (err) => console.error(`Zoo: ${d.card.name}'s controller stopped`, err),
        });
        const [files, gltf] = await Promise.all([d.files, d.visuals]);
        status(`Letting ${d.card.title} into the pen…`);
        await new Promise(requestAnimationFrame);
        const robot = createZooRobot(mujoco, d.card, robotDef, files, gltf, world);
        placeRobot(robot, spawnPoint(i, downloads.length));
        robot.food = createFood(robots.length);
        foodLayer.add(robot.food.object);
        robots.push(robot);
        world.addLabel(robot);
        robot.label.style.setProperty('--food', robot.food.color);
        moods.add(robot);
        showRobot(robot, roster.add(robot));
        shown = robots.filter((r) => !r.hidden);
      } catch (err) {
        failed++;
        console.error(`Zoo: couldn't load ${d.card.name}`, err);
      }
    }
    status(failed ? `${failed} robot${failed > 1 ? 's' : ''} couldn't be loaded (see the console).` : '');
  })().catch((err) => {
    console.error('Zoo: failed to start', err);
    status('The zoo couldn\'t start in this browser.');
  });

  // Feeding: a click (not a drag) on the ground drops the fruit picked in
  // the food picker there. The robot whose favourite it is comes for it;
  // else (no such robot in the pen, or "any" picked) the nearest robot that
  // isn't already going for food it was given.
  const picker = createFoodPicker(section.querySelector('.zoo-food'));
  const canvas = world.renderer.domElement;
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || e.button !== 0) return;
    const click = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 500;
    down = null;
    if (!click || !shown.length) return;
    const rect = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), world.camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
    if (!hit || penRadius(hit.x, hit.y) > 1) return; // outside the pen
    const spot = new THREE.Vector2(hit.x, hit.y);
    const r = penRadius(spot.x, spot.y);
    if (r > FEED_REACH) spot.multiplyScalar(FEED_REACH / r);
    const kind = picker.kind(); // index into FRUITS, or null: any
    const fan = kind == null ? null : shown.find((o) => o.food.favourite === FRUITS[kind]);
    const free = shown.filter((o) => !o.brain.fed);
    const nearest = (free.length ? free : shown)
      .reduce((best, o) => (o.pos.distanceTo(spot) < best.pos.distanceTo(spot) ? o : best));
    const robot = fan ?? nearest;
    feed(robot, spot, kind ?? FRUITS.indexOf(robot.food.favourite));
  });

  let running = false;
  let lastTime = 0;
  const frame = (now) => {
    // At most QUALITY.fps frames a second (a 120 Hz screen would otherwise
    // double the work for little gain).
    if (now - lastTime < 1000 / QUALITY.fps - 2) return;
    const elapsed = (now - lastTime) / 1000;
    const dt = Math.min(elapsed, MAX_FRAME_TIME);
    lastTime = now;
    world.adapt(elapsed);
    for (const r of shown) think(r, shown, dt);
    for (const r of shown) {
      r.sim.advance(dt, r.joy);
      r.sync();
      const fruit = r.food.update(r, dt, now / 1000);
      if (fruit) ate.set(r, fruit);
    }
    moods.update(shown, dt, ate);
    ate.clear();
    world.render(shown);
  };
  return {
    setRunning(on) {
      if (on === running) return;
      running = on;
      lastTime = performance.now();
      world.renderer.setAnimationLoop(on ? frame : null);
    },
    // Back to the starting spots (the robots keep what they've learned
    // about how they walk).
    reset() {
      robots.forEach((r, i) => placeRobot(r, spawnPoint(i, robots.length)));
    },
  };
}

// Shows or hides a robot: its meshes, fruit, name tag and emoji. A hidden
// robot's simulation and brain are left alone (startZoo skips it).
function showRobot(robot, show) {
  robot.hidden = !show;
  robot.group.visible = show;
  robot.food.object.visible = false; // (pops up again when it next sets off)
  robot.label.hidden = !show;
  robot.bubble.hidden = !show;
}

// A spot in the pen clear of the other robots, to put a robot back at
// (with a random heading).
function freeSpot(robot, others) {
  const v = new THREE.Vector2();
  for (let tries = 0; tries < 30; tries++) {
    randomTarget(v);
    if (others.every((o) => o === robot || v.distanceTo(o.pos) > robot.size + o.size + KEEP_APART)) break;
  }
  return { x: v.x, y: v.y, yaw: rand(-Math.PI, Math.PI) };
}

// The food picker: which fruit a click on the ground drops, or "any" (each
// robot's favourite). kind() gives the index into FRUITS, or null for any.
function createFoodPicker(el) {
  let kind = null;
  if (!el) return { kind: () => kind };
  const choices = [{ label: 'Any', title: 'Any fruit: the nearest robot gets its favourite', k: null }]
    .concat(FRUITS.map((f, k) => ({ label: f.emoji, title: `Drop ${f.name}`, k })));
  const buttons = choices.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.label;
    b.title = c.title;
    b.setAttribute('aria-label', c.title);
    b.addEventListener('click', () => {
      kind = c.k;
      buttons.forEach((o, i) => o.setAttribute('aria-pressed', String(choices[i].k === kind)));
    });
    b.setAttribute('aria-pressed', String(c.k === kind));
    el.appendChild(b);
    return b;
  });
  return { kind: () => kind };
}

// The Show toggles: Food (every robot's fruit, in `foodLayer`) and Emoji
// (the bubbles over the robots, hidden by the stage's no-moods class), both
// on unless switched off, which this browser remembers.
const SHOW_KEY = 'zoo-show';
function createShowToggles(section, stageEl, foodLayer) {
  let show = { food: true, moods: true };
  try {
    show = { ...show, ...JSON.parse(localStorage.getItem(SHOW_KEY) ?? '{}') };
  } catch { /* storage off or bad: everything on */ }
  const apply = {
    food: (on) => (foodLayer.visible = on),
    moods: (on) => stageEl.classList.toggle('no-moods', !on),
  };
  for (const key of Object.keys(apply)) {
    const button = section.querySelector(`.zoo-show-${key}`);
    const set = (on) => {
      show[key] = on;
      apply[key](on);
      button?.setAttribute('aria-pressed', String(on));
    };
    set(show[key] !== false);
    button?.addEventListener('click', () => {
      set(!show[key]);
      try { localStorage.setItem(SHOW_KEY, JSON.stringify(show)); } catch { /* not remembered */ }
    });
  }
}

// The roster: a toggle per robot, showing or hiding it. Which
// robots are hidden is kept in this browser. onToggle(robot, show) runs on
// a click; add(robot) adds the robot's toggle and says whether to show it.
const HIDDEN_KEY = 'zoo-hidden-robots';
function createRoster(el, onToggle) {
  let hidden;
  try {
    hidden = new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]'));
  } catch {
    hidden = new Set();
  }
  const save = () => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden]));
    } catch { /* private mode: just not remembered */ }
  };
  return {
    add(robot) {
      const show = !hidden.has(robot.card.name);
      if (!el) return show;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = robot.card.title;
      button.style.setProperty('--food', robot.food.color);
      button.setAttribute('aria-pressed', String(show));
      button.title = `Show or hide ${robot.card.title}`;
      button.addEventListener('click', () => {
        const on = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed', String(on));
        if (on) hidden.delete(robot.card.name);
        else hidden.add(robot.card.name);
        save();
        onToggle(robot, on);
      });
      el.appendChild(button);
      return show;
    },
  };
}

// The scene: the pen (ground and fence), lights, camera, and a name tag
// per robot (HTML, linking to its page). With fitCamera false the camera is
// left where it is when the stage resizes (the studio, studio.html).
export function createWorld(stageEl, { fitCamera = true } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 400);
  camera.up.set(0, 0, 1); // MuJoCo worlds are Z-up

  const renderer = new THREE.WebGLRenderer({ antialias: QUALITY.antialias, powerPreference: 'high-performance' });
  let pixelRatio = Math.min(window.devicePixelRatio, QUALITY.pixelRatio);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = QUALITY.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  stageEl.prepend(renderer.domElement);
  scene.background = new THREE.Color(SKY.horizon);
  // Haze: the mountains and the far lawn fade into the horizon's colour,
  // however far the camera is (set each frame, see render).
  scene.fog = new THREE.Fog(SKY.horizon, 13, 120);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x333333, 0.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(2, -3, 6);
  sun.castShadow = true;
  // Over the pen and the trees around it.
  sun.shadow.mapSize.set(QUALITY.shadowMap, QUALITY.shadowMap);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 22 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  scene.add(buildSky(), buildMountains(), buildPen(renderer), buildGarden());

  // Look at the pen from the front and above, backed off far enough that
  // the whole fence fits whatever the stage's shape. On a wide stage, low
  // enough to see over the trees to the mountains and the sky, aimed above
  // the pen so it sits in the lower part of the view (room: the height kept
  // around the pen, m). On a tall, narrow one, such as a phone held upright,
  // from higher up: a low view there would leave the pen a thin strip.
  const VIEWS = {
    wide: { target: new THREE.Vector3(0, -0.05, 0.75), dir: new THREE.Vector3(0, -1, 0.2).normalize(), room: 0.6 + 0.5 * 0.75 },
    tall: { target: new THREE.Vector3(0, -0.05, 0.1), dir: new THREE.Vector3(0, -1, 0.62).normalize(), room: 0.85 },
  };
  const target = VIEWS.wide.target;
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = stageEl;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!fitCamera) return;
    const view = camera.aspect < 1 ? VIEWS.tall : VIEWS.wide;
    // The narrower the screen, the steeper the tall view (down to ~55° at
    // 1:2), so the pen fills more of its height.
    const steep = view === VIEWS.tall ? THREE.MathUtils.clamp((1 - camera.aspect) / 0.5, 0, 1) : 0;
    if (view === VIEWS.tall) view.dir.set(0, -1, 0.62 + 0.8 * steep).normalize();
    const vHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const hHalf = vHalf * camera.aspect;
    // (The pen's depth is seen foreshortened, by the sine of the view's elevation.)
    // (The extra room vertically keeps the signboard behind the pen in view.)
    // (On a tall, narrow screen the fence's far left and right ends may go
    // off the edges, rather than the whole pen shrinking.)
    const width = camera.aspect < 1 ? PEN.a * (0.92 - 0.1 * steep) : PEN.a + 0.6;
    const distance = Math.max(width / hHalf, (PEN.b * view.dir.z + view.room) / vHalf);
    controls.target.copy(view.target);
    camera.position.copy(view.dir).multiplyScalar(distance).add(view.target);
    controls.update();
  };
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 2;
  controls.maxDistance = 25;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.35;
  camera.lookAt(target);
  new ResizeObserver(fit).observe(stageEl);
  fit();

  const labels = document.createElement('div');
  labels.className = 'zoo-labels';
  stageEl.appendChild(labels);
  const p = new THREE.Vector3();
  let slow = 0; // frames in a row (give or take) that came late

  return {
    scene,
    renderer,
    camera,
    controls,
    addLabel(robot) {
      const a = document.createElement('a');
      a.href = `./?robot=${encodeURIComponent(robot.card.name)}`;
      a.textContent = robot.card.title;
      a.title = `Open ${robot.card.title} on its own page`;
      labels.appendChild(a);
      robot.label = a;
      // An emoji bubble over the tag (moods.js).
      const bubble = document.createElement('span');
      bubble.className = 'zoo-bubble';
      bubble.setAttribute('aria-hidden', 'true');
      bubble.appendChild(document.createElement('span'));
      labels.appendChild(bubble);
      robot.bubble = bubble;
    },
    // Called with each frame's time (s): if frames keep taking well over
    // their budget, render fewer pixels.
    adapt(frameTime) {
      slow = frameTime > 1.6 / QUALITY.fps ? slow + 1 : Math.max(0, slow - 2);
      if (slow < 45 || pixelRatio <= MIN_PIXEL_RATIO) return;
      slow = 0;
      pixelRatio = Math.max(MIN_PIXEL_RATIO, pixelRatio - 0.25);
      renderer.setPixelRatio(pixelRatio);
    },
    render(robots) {
      controls.update();
      const distance = camera.position.distanceTo(controls.target);
      scene.fog.near = distance + FOG.near;
      scene.fog.far = distance + FOG.far;
      renderer.render(scene, camera);
      const { clientWidth: w, clientHeight: h } = stageEl;
      camera.updateMatrixWorld();
      for (const r of robots) {
        if (!r.label) continue;
        p.set(r.pos.x, r.pos.y, r.height + 0.12).project(camera);
        const at = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px)`;
        r.label.style.transform = `${at} translate(-50%, -100%)`;
        if (r.bubble.classList.contains('show')) r.bubble.style.transform = `${at} translate(-50%, -100%) translateY(-24px)`;
        r.label.classList.toggle('resting', r.brain.state === 'rest');
      }
    },
  };
}

// The sky: a dome shading from the horizon's pale blue to deeper blue
// overhead, never fogged, with a few low-poly clouds.
function buildSky() {
  const sky = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new THREE.Color(SKY.top) }, horizon: { value: new THREE.Color(SKY.horizon) } },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top;
        uniform vec3 horizon;
        varying vec3 vDir;
        void main() {
          gl_FragColor = vec4(mix(horizon, top, pow(max(vDir.z, 0.0), 0.55)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  sky.add(dome);

  // Clouds: clusters of flattened puffs, high up and far out (unfogged).
  const random = seededRandom(5);
  const between = (lo, hi) => lo + random() * (hi - lo);
  const puffs = [];
  for (let i = 0; i < 9; i++) {
    const t = between(0, Math.PI * 2);
    const r = between(90, 150);
    const at = new THREE.Vector3(Math.cos(t) * r, Math.sin(t) * r, between(30, 55));
    const size = between(4, 8);
    for (let k = 0, n = 3 + Math.floor(random() * 3); k < n; k++) {
      const puff = new THREE.IcosahedronGeometry(size * between(0.6, 1.1), 1);
      puff.scale(1.4, 1, 0.55);
      puff.rotateZ(t);
      puff.translate(
        at.x + Math.cos(t + Math.PI / 2) * (k - n / 2) * size * 1.1,
        at.y + Math.sin(t + Math.PI / 2) * (k - n / 2) * size * 1.1,
        at.z + between(-0.5, 0.8) * size * 0.4,
      );
      puffs.push(puff);
    }
  }
  const clouds = new THREE.Mesh(mergeGeometries(puffs), new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xdfe8f0, emissiveIntensity: 0.55, roughness: 1, flatShading: true, fog: false,
  }));
  sky.add(clouds);
  return sky;
}

// Mountains all round, far beyond the garden: a ring of low green hills and
// behind it taller rocky peaks, the tallest snow-capped. Low-poly, coloured
// face by face by height, and hazy with distance (the fog). One mesh.
function buildMountains() {
  const random = seededRandom(11);
  const between = (lo, hi) => lo + random() * (hi - lo);
  const GRASS = new THREE.Color(0x4d6e3f);
  const ROCK = new THREE.Color(0x6e737a);
  const DARK_ROCK = new THREE.Color(0x585d66);
  const SNOW = new THREE.Color(0xf4f7fa);
  // The same small push for the same point (a cone's seam repeats its
  // vertices), so the jagged surface stays closed.
  const jitter = (x, y, z, k) => Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 11.13) * 43758.5453 % 1;
  const geometries = [];
  const ring = (count, rLo, rHi, hLo, hHi, snowy) => {
    for (let i = 0; i < count; i++) {
      const t = ((i + between(-0.3, 0.3)) / count) * Math.PI * 2;
      const r = between(rLo, rHi);
      const h = between(hLo, hHi);
      const g = new THREE.ConeGeometry(h * between(1.2, 1.9), h, 6 + Math.floor(random() * 4), 4);
      g.rotateX(Math.PI / 2); // Z-up
      g.translate(0, 0, h / 2);
      const pos = g.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const [x, y, z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
        if (z < 1e-3) continue; // keep the base on the ground
        const s = h * 0.12;
        pos.setXYZ(v, x + jitter(x, y, z, 1) * s, y + jitter(x, y, z, 2) * s, z + jitter(x, y, z, 3) * s * 0.6);
      }
      g.scale(1, between(0.7, 1.3), 1);
      g.rotateZ(between(0, Math.PI * 2));
      g.translate(Math.cos(t) * r, Math.sin(t) * r, -0.05);
      const flat = g.toNonIndexed();
      g.dispose();
      flat.deleteAttribute('uv');
      // Each face one colour, by its height up the mountain.
      const p = flat.attributes.position;
      const colors = new Float32Array(p.count * 3);
      const c = new THREE.Color();
      for (let f = 0; f < p.count; f += 3) {
        const z = (p.getZ(f) + p.getZ(f + 1) + p.getZ(f + 2)) / 3 / h; // 0 base .. 1 peak
        if (snowy && z > 0.68) c.copy(SNOW);
        else if (z > 0.3) c.copy(random() < 0.5 ? ROCK : DARK_ROCK);
        else c.copy(GRASS).lerp(ROCK, z / 0.3 * 0.5);
        for (let k = 0; k < 3; k++) c.toArray(colors, 3 * (f + k));
      }
      flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      flat.computeVertexNormals();
      geometries.push(flat);
    }
  };
  ring(26, 36, 48, 1.5, 3.5, false); // hills
  ring(20, 95, 125, 6, 11, true); // peaks
  return new THREE.Mesh(
    mergeGeometries(geometries),
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }),
  );
}

// Ground with the robot page's checker, a fence of posts and two rails, and
// green ground beyond it.
function buildPen(renderer) {
  const pen = new THREE.Group();
  const outside = new THREE.Mesh(
    new THREE.CircleGeometry(GROUND_RADIUS, 96),
    new THREE.MeshStandardMaterial({ color: LAWN_COLOR, roughness: 1 }),
  );
  outside.position.z = -0.002;
  outside.receiveShadow = true;
  pen.add(outside);

  // Packed sand: a warm base with speckles of lighter and darker grains and a
  // few soft patches, in a 2 m tile repeated over the pen.
  const TILE = 2; // m per texture repeat
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b89a6c';
  ctx.fillRect(0, 0, 512, 512);
  const random = seededRandom(3);
  // Draw wrapped around the edges, so the tile repeats without seams.
  const wrapped = (x, y, r, draw) => {
    for (const dx of [-512, 0, 512]) {
      for (const dy of [-512, 0, 512]) {
        if (x + dx > -r && x + dx < 512 + r && y + dy > -r && y + dy < 512 + r) draw(x + dx, y + dy);
      }
    }
  };
  for (let i = 0; i < 40; i++) {
    const [x, y, r] = [random() * 512, random() * 512, 40 + random() * 90];
    const shade = random() < 0.5 ? '160, 130, 90' : '205, 182, 140';
    wrapped(x, y, r, (px, py) => {
      const patch = ctx.createRadialGradient(px, py, 0, px, py, r);
      patch.addColorStop(0, `rgba(${shade}, 0.35)`);
      patch.addColorStop(1, `rgba(${shade}, 0)`);
      ctx.fillStyle = patch;
      ctx.fillRect(px - r, py - r, 2 * r, 2 * r);
    });
  }
  for (let i = 0; i < 9000; i++) {
    const v = random();
    ctx.fillStyle = v < 0.5 ? `rgba(110, 85, 55, ${0.15 + 0.3 * random()})` : `rgba(235, 220, 190, ${0.15 + 0.3 * random()})`;
    const size = 1 + random() * 2;
    ctx.fillRect(random() * 512, random() * 512, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  // Unit circle stretched to the ellipse; UVs in tiles.
  const groundGeometry = new THREE.CircleGeometry(1, 96);
  const uv = groundGeometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * PEN.a * 2) / TILE, (uv.getY(i) * PEN.b * 2) / TILE);
  const ground = new THREE.Mesh(groundGeometry, new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  ground.scale.set(PEN.a, PEN.b, 1);
  ground.receiveShadow = true;
  pen.add(ground);

  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.8 });
  const postGeometry = new THREE.CylinderGeometry(0.035, 0.04, 0.42, 10);
  postGeometry.rotateX(Math.PI / 2);
  const POSTS = 40;
  const posts = new THREE.Mesh(mergeGeometries(Array.from({ length: POSTS }, (_, i) => {
    const t = (i / POSTS) * Math.PI * 2;
    return postGeometry.clone().translate(Math.cos(t) * PEN.a, Math.sin(t) * PEN.b, 0.21);
  })), wood); // one mesh, one draw call
  posts.castShadow = posts.receiveShadow = true;
  pen.add(posts);
  for (const z of [0.18, 0.34]) {
    const curve = new THREE.EllipseCurve(0, 0, PEN.a, PEN.b, 0, Math.PI * 2);
    const points = curve.getPoints(160).map((v) => new THREE.Vector3(v.x, v.y, z));
    const rail = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 200, 0.018, 6, true),
      wood,
    );
    rail.castShadow = true;
    pen.add(rail);
  }
  pen.add(buildSignboard(renderer, wood));
  return pen;
}

// The BRAIN and VISTEC logos on a signboard (the robot pages' sign, see
// render/logo.js) up on two posts just behind the back fence, clear of its
// rails and facing the camera's default view.
const SIGN = { width: 3.2, y: PEN.b + 0.45, lift: 0.5 }; // m: its width, where it stands, its bottom edge's height

function buildSignboard(renderer, wood) {
  const board = new THREE.Group();
  board.position.set(0, SIGN.y, 0);
  const sign = buildLogoSign(renderer, SIGN.width, (height) => {
    const postGeometry = new THREE.CylinderGeometry(0.045, 0.05, SIGN.lift + height + 0.05, 10);
    postGeometry.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeometry, wood);
      post.position.set(side * (SIGN.width / 2 - 0.3), 0.07, (SIGN.lift + height + 0.05) / 2);
      post.castShadow = post.receiveShadow = true;
      board.add(post);
    }
  });
  sign.position.z = SIGN.lift;
  board.add(sign);
  return board;
}

// Outside the fence: a lawn fading into the dark, grass tufts, bushes and
// trees. Laid out from a fixed seed, so it's the same on every visit. No
// tall trees in front of the pen, where they'd hide it from the camera.
function buildGarden() {
  const garden = new THREE.Group();
  const random = seededRandom(7);
  const between = (lo, hi) => lo + random() * (hi - lo);
  // A spot outside the fence: pen radius r (1 = on the fence), angle t.
  const spot = (r, t) => new THREE.Vector2(Math.cos(t) * PEN.a * r, Math.sin(t) * PEN.b * r);
  const inFront = (t) => Math.abs(wrap(t + Math.PI / 2)) < 1.05; // the camera's side (-y)

  // The lawn: solid near the fence, fading out further away.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  fade.addColorStop(0, LAWN_COLOR);
  fade.addColorStop(0.55, LAWN_COLOR);
  fade.addColorStop(1, 'rgba(45, 74, 43, 0)'); // (into the same green, out to the mountains)
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 256, 256);
  const lawnTex = new THREE.CanvasTexture(canvas);
  lawnTex.colorSpace = THREE.SRGBColorSpace;
  const LAWN = 2.4; // pen radii
  const lawn = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * PEN.a * LAWN, 2 * PEN.b * LAWN),
    new THREE.MeshStandardMaterial({ map: lawnTex, transparent: true, roughness: 1, depthWrite: false }),
  );
  lawn.position.z = -0.001;
  lawn.receiveShadow = true;
  garden.add(lawn);

  // Grass: one tuft shape (a few thin blades), drawn many times.
  const blades = [];
  for (let i = 0; i < 5; i++) {
    const blade = new THREE.ConeGeometry(0.012, between(0.09, 0.16), 3);
    blade.rotateX(Math.PI / 2);
    blade.translate(0, 0, blade.parameters.height / 2);
    blade.rotateX(between(-0.35, 0.35));
    blade.rotateY(between(-0.35, 0.35));
    blade.translate(between(-0.03, 0.03), between(-0.03, 0.03), 0);
    blades.push(blade);
  }
  const TUFTS = QUALITY.tufts;
  const grass = new THREE.InstancedMesh(
    mergeGeometries(blades),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
    TUFTS,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const color = new THREE.Color();
  for (let i = 0; i < TUFTS; i++) {
    const p = spot(between(1.03, 2.1), between(0, Math.PI * 2));
    const size = between(0.55, 1.1);
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), between(0, Math.PI * 2));
    m.compose(new THREE.Vector3(p.x, p.y, 0), q, new THREE.Vector3(size, size, size));
    grass.setMatrixAt(i, m);
    grass.setColorAt(i, color.setHSL(between(0.25, 0.33), 0.55, between(0.28, 0.42), THREE.SRGBColorSpace));
  }
  grass.receiveShadow = true;
  garden.add(grass);

  const bark = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.9 });
  const leaves = [0x2f6b34, 0x3d7d3a, 0x2a5e3c, 0x4b8a3f].map((c) => new THREE.MeshStandardMaterial({
    color: c, roughness: 0.85, flatShading: true,
  }));
  const shaded = (mesh) => {
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  const pine = (h) => {
    const tree = new THREE.Group();
    const trunk = shaded(new THREE.Mesh(new THREE.CylinderGeometry(0.04 * h, 0.06 * h, 0.3 * h, 7), bark));
    trunk.rotation.x = Math.PI / 2;
    trunk.position.z = 0.15 * h;
    tree.add(trunk);
    const leaf = leaves[Math.floor(random() * leaves.length)];
    [[0.2, 0.36, 0.45], [0.45, 0.28, 0.4], [0.68, 0.18, 0.32]].forEach(([z, r, ch]) => {
      const cone = shaded(new THREE.Mesh(new THREE.ConeGeometry(r * h, ch * h, 8), leaf));
      cone.rotation.x = Math.PI / 2;
      cone.position.z = (z + ch / 2) * h;
      tree.add(cone);
    });
    return tree;
  };
  const roundTree = (h) => {
    const tree = new THREE.Group();
    const trunk = shaded(new THREE.Mesh(new THREE.CylinderGeometry(0.035 * h, 0.055 * h, 0.5 * h, 7), bark));
    trunk.rotation.x = Math.PI / 2;
    trunk.position.z = 0.25 * h;
    tree.add(trunk);
    const leaf = leaves[Math.floor(random() * leaves.length)];
    for (let i = 0; i < 3; i++) {
      const crown = shaded(new THREE.Mesh(new THREE.IcosahedronGeometry(between(0.2, 0.28) * h, 0), leaf));
      crown.position.set(between(-0.12, 0.12) * h, between(-0.12, 0.12) * h, between(0.62, 0.8) * h);
      crown.rotation.set(between(0, 3), between(0, 3), between(0, 3));
      tree.add(crown);
    }
    return tree;
  };
  const bush = (h) => {
    const b = shaded(new THREE.Mesh(new THREE.IcosahedronGeometry(h, 1), leaves[Math.floor(random() * leaves.length)]));
    b.scale.set(between(1, 1.5), between(1, 1.5), 0.7);
    b.position.z = h * 0.45;
    return b;
  };

  // Trees round the back and sides, bushes anywhere (low enough not to hide
  // the robots), each kept clear of the ones already placed.
  const placed = [];
  const place = (object, p, room) => {
    object.position.x = p.x;
    object.position.y = p.y;
    object.rotation.z = between(0, Math.PI * 2);
    garden.add(object);
    placed.push({ p, room });
  };
  const free = (p, room) => placed.every((o) => o.p.distanceTo(p) > o.room + room);
  for (let x = -SIGN.width / 2; x <= SIGN.width / 2; x += 0.4) placed.push({ p: new THREE.Vector2(x, SIGN.y), room: 0.3 }); // the signboard
  for (let tries = 0, trees = 0; trees < 26 && tries < 400; tries++) {
    const t = between(0, Math.PI * 2);
    if (inFront(t)) continue;
    const p = spot(between(1.3, 2.05), t);
    const h = between(0.7, 1.3);
    if (!free(p, 0.3 * h)) continue;
    place(random() < 0.5 ? pine(h) : roundTree(h), p, 0.3 * h);
    trees++;
  }
  for (let tries = 0, bushes = 0; bushes < 22 && tries < 400; tries++) {
    const p = spot(between(1.08, 1.5), between(0, Math.PI * 2));
    const h = between(0.07, 0.13);
    if (!free(p, h * 1.5)) continue;
    place(bush(h), p, h * 1.5);
    bushes++;
  }
  return mergeByMaterial(garden);
}

// The same scenery with all its meshes of a material merged into one, for a
// handful of draw calls instead of one per trunk, crown and bush.
// (InstancedMeshes, which are one draw call already, stay as they are.)
function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const byMaterial = new Map();
  const merged = new THREE.Group();
  const meshes = [];
  group.traverse((o) => o.isMesh && meshes.push(o));
  for (const o of meshes) {
    if (o.isInstancedMesh || !o.castShadow) { // (the lawn and the grass: children of the group itself)
      merged.add(o);
      continue;
    }
    const geometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(geometry.attributes)) {
      if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    }
    if (!byMaterial.has(o.material)) byMaterial.set(o.material, []);
    byMaterial.get(o.material).push(geometry.applyMatrix4(o.matrixWorld));
    o.geometry.dispose();
  }
  for (const [material, geometries] of byMaterial) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = mesh.receiveShadow = true;
    merged.add(mesh);
  }
  return merged;
}

// A small seeded random number generator (mulberry32): 0..1.
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One robot in the zoo: its simulation, its meshes under a group that places
// its world in the pen, and its brain's state. meshDetail: the grid (m) its
// meshes are simplified to (see MESH_DETAIL); finer for close-ups.
export function createZooRobot(mujoco, card, robotDef, files, gltf, world, { meshDetail = MESH_DETAIL } = {}) {
  const sim = createSimulation(mujoco, files, robotDef);
  const { model, data } = sim;
  const group = new THREE.Group();
  const meshes = buildGeoms(mujoco, model, group);
  const bodies = gltf ? attachVisuals(mujoco, model, gltf, group) : [];
  if (gltf || hasVisualOnlyGeoms(model)) hideCollisionGeoms(model, meshes);
  meshes.forEach((m, i) => {
    if (m && model.geom_type[i] === 0) { // the robot's own floor: the pen is the floor
      group.remove(m);
      meshes[i] = null;
    }
  });
  group.traverse((o) => o.isMesh && (o.castShadow = true));
  lighten(model, meshes, group, meshDetail);
  world.scene.add(group);
  // Its shell parts in the robot's default body colour (BODY_COLOR, the
  // robot page's "Original"), if it sets one; else the model's own.
  if (robotDef.bodyColor) {
    group.traverse((o) => o.isMesh && o.material.name === 'printed' && o.material.color.set(robotDef.bodyColor));
  }

  const robot = {
    card,
    sim,
    group,
    yaw: 0, // the robot's world turned by this in the pen
    pos: new THREE.Vector2(), // its centre of mass, in the pen
    vel: new THREE.Vector2(), // smoothed, in the pen
    height: 0.3, // top of the robot over the ground, for its name tag
    size: 0.3, // radius of its footprint around its centre of mass, m
    upRef: [0, 0, 1], // world up in the root body's frame at the start pose
    axis: 0, // the root body's axis (0 = x, 1 = y) that lies flattest at the start pose: its heading
    // Forward direction relative to the root body's heading, learned from
    // how it moves while walking straight (models' root frames point every
    // which way); known for good once it has settled.
    forward: new THREE.Vector2(),
    knowsForward: false,
    straight: 0, // s it has walked without steering
    heading: 0, // the way it walks, in the pen (rad)
    // Its turning circle at full steering, learned as it turns (the gecko's
    // is over a metre across; MORF turns almost on the spot), from its
    // speed and turn rate smoothed over a few strides.
    turn: { radius: 1, rate: 0, speed: 0, lastYaw: null },
    joy: {
      leftY: 0, rightX: 0, rightY: 0, keys: new Set(), toggles: new Set(),
      speed: robotDef.driveSpeed, watch: false,
    },
    walk: card.watchInput?.left_y ?? 1, // how hard it walks: its Watch mode's stick
    brain: {
      state: 'rest', until: rand(0.5, 2), target: new THREE.Vector2(), since: 0, fallen: 0,
      fed: false, // going for food it was given (a click on the ground)
      blocked: 0, patience: rand(1.5, 4), // s it has stood behind another robot, and will
      backing: 0, // s left of backing away from one
    },
    label: null,
    sync() {
      syncGeoms(model, data, meshes);
      syncBodies(data, bodies);
      readPose(robot);
    },
  };
  readStartPose(robot);
  return robot;
}

// Swaps the robot's detailed meshes for simplified ones (see MESH_DETAIL).
// Geoms sharing a MuJoCo mesh (MILLIS's eight segments) share one
// simplified copy.
function lighten(model, meshes, group, detail = MESH_DETAIL) {
  const done = new Map(); // MuJoCo mesh id or Three.js geometry -> simplified geometry
  const scale = new THREE.Vector3();
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const geom = meshes.indexOf(o);
    const fromMesh = geom >= 0 && model.geom_type[geom] === 7; // mjGEOM_MESH; primitives have no mesh id
    const key = fromMesh ? `mesh ${model.geom_dataid[geom]}` : o.geometry;
    if (!done.has(key)) {
      o.getWorldScale(scale);
      done.set(key, simplifyGeometry(o.geometry, detail / Math.max(scale.x, scale.y, scale.z)));
    }
    const simple = done.get(key);
    if (simple !== o.geometry) {
      o.geometry.dispose();
      o.geometry = simple;
    }
  });
}

// After a (re)start: the start pose's up vector in the root body's frame
// (some models' root frames are not z-up) and the robot's height.
function readStartPose(robot) {
  const { data } = robot.sim;
  const m = data.xmat.subarray(9 * ROOT, 9 * ROOT + 9);
  robot.upRef = [m[6], m[7], m[8]];
  robot.axis = Math.abs(m[6]) <= Math.abs(m[7]) ? 0 : 1;
  robot.group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  robot.sync();
  robot.group.updateMatrixWorld(true);
  robot.group.traverseVisible((o) => o.isMesh && box.expandByObject(o));
  robot.height = Math.max(0.15, box.max.z);
  robot.size = Math.max(0.15, 0.5 * Math.max(box.max.x - box.min.x, box.max.y - box.min.y));
}

// The centre of mass in the pen, as of the last physics step (think() takes
// it from there and works out the velocity).
function readPose(robot) {
  const { data } = robot.sim;
  const c = Math.cos(robot.yaw);
  const s = Math.sin(robot.yaw);
  const x = data.subtree_com[3 * ROOT];
  const y = data.subtree_com[3 * ROOT + 1];
  const px = c * x - s * y + robot.group.position.x;
  const py = s * x + c * y + robot.group.position.y;
  robot.newPos = { x: px, y: py };
}

// Puts the robot back at its start pose at `at` = { x, y, yaw } in the pen.
export function placeRobot(robot, at) {
  robot.sim.reset();
  const { data } = robot.sim;
  robot.yaw = at.yaw;
  const x = data.subtree_com[3 * ROOT];
  const y = data.subtree_com[3 * ROOT + 1];
  const c = Math.cos(at.yaw);
  const s = Math.sin(at.yaw);
  robot.group.rotation.z = at.yaw;
  robot.group.position.set(at.x - (c * x - s * y), at.y - (s * x + c * y), 0);
  robot.pos.set(at.x, at.y);
  robot.vel.set(0, 0);
  robot.brain.state = 'rest';
  robot.brain.until = rand(0.5, 1.5);
  robot.brain.fallen = 0;
  robot.brain.blocked = 0;
  robot.brain.backing = 0;
  robot.brain.fed = false;
  robot.turn.lastYaw = null;
  readStartPose(robot);
}

// Starting spots spread around the middle of the pen, facing anywhere.
function spawnPoint(i, n) {
  const t = (i / Math.max(n, 1)) * Math.PI * 2 + 0.4;
  return { x: Math.cos(t) * PEN.a * 0.4, y: Math.sin(t) * PEN.b * 0.4, yaw: rand(-Math.PI, Math.PI) };
}

// reach: how far out, as a fraction of the way to the fence.
function randomTarget(v, reach = TARGET_REACH) {
  const t = rand(0, Math.PI * 2);
  const r = Math.sqrt(Math.random()) * reach;
  return v.set(Math.cos(t) * r * PEN.a, Math.sin(t) * r * PEN.b);
}

// A new spot to walk to: not inside the two circles the robot would walk
// round at full steering (it could only circle a spot there), and clear of
// the other robots and where they are going. Robots that turn in wide
// circles aim nearer the middle, to have room to turn there.
function newTarget(robot, robots) {
  const { target } = robot.brain;
  const R = robot.turn.radius;
  const reach = TARGET_REACH * Math.max(0.4, 1 - (0.6 * R) / PEN.b);
  const sideX = -Math.sin(robot.heading) * R;
  const sideY = Math.cos(robot.heading) * R;
  for (let tries = 0; tries < 20; tries++) {
    randomTarget(target, reach);
    const circling = [1, -1].some((side) =>
      Math.hypot(target.x - (robot.pos.x + side * sideX), target.y - (robot.pos.y + side * sideY)) < 1.1 * R);
    const crowded = robots.some((o) => o !== robot && Math.min(
      target.distanceTo(o.pos),
      o.brain.state === 'walk' ? target.distanceTo(o.brain.target) : Infinity,
    ) < robot.size + o.size + 2 * KEEP_APART);
    if (!circling && !crowded) break;
  }
}

// Sends the robot for food (FRUITS[kind]) dropped at `spot` (a Vector2 in
// the pen).
function feed(robot, spot, kind) {
  const { brain } = robot;
  brain.fedKind = kind;
  brain.target.copy(spot);
  brain.state = 'walk';
  brain.since = 0;
  brain.backing = 0;
  brain.blocked = 0;
  brain.fed = true;
}

// The brain: sets the robot's joystick for the next frame.
function think(robot, robots, dt) {
  const { brain, joy, sim } = robot;
  if (!dt) return;
  brain.since += dt;

  // Where it is and how it's moving.
  const np = robot.newPos ?? robot.pos;
  const k = Math.min(1, dt / 0.4);
  robot.vel.lerp(new THREE.Vector2((np.x - robot.pos.x) / dt, (np.y - robot.pos.y) / dt), k);
  robot.pos.set(np.x, np.y);

  // Fallen over (its start pose's up now points sideways) or out of the
  // pen: back to a free spot after a moment.
  const m = sim.data.xmat.subarray(9 * ROOT, 9 * ROOT + 9);
  const up = m[6] * robot.upRef[0] + m[7] * robot.upRef[1] + m[8] * robot.upRef[2];
  brain.fallen = up < 0.35 ? brain.fallen + dt : 0;
  if (brain.fallen > 2 || penRadius(robot.pos.x, robot.pos.y) > LOST) {
    const free = randomTarget(new THREE.Vector2());
    placeRobot(robot, { x: free.x, y: free.y, yaw: rand(-Math.PI, Math.PI) });
    return;
  }

  // Heading: the root body's yaw (turned into the pen) plus the learned
  // forward offset, once it has walked straight for a while.
  const rootYaw = Math.atan2(m[3 + robot.axis], m[robot.axis]) + robot.yaw;
  const speed = robot.vel.length();
  // (Only after a second of walking straight: through a turn and just
  // after, it moves sideways of where it faces.)
  const straight = brain.state === 'walk' && joy.leftY > 0 && Math.abs(joy.rightX) < 0.2 && speed > 0.01;
  robot.straight = straight ? robot.straight + dt : 0;
  if (robot.straight > 1) {
    const off = Math.atan2(robot.vel.y, robot.vel.x) - rootYaw;
    robot.forward.lerp(new THREE.Vector2(Math.cos(off), Math.sin(off)), Math.min(1, dt / 1.5));
  }
  if (robot.forward.length() > 0.6) robot.knowsForward = true;
  const { knowsForward } = robot;
  const heading = rootYaw + Math.atan2(robot.forward.y, robot.forward.x);
  robot.heading = heading;

  const { turn } = robot;
  const slow = Math.min(1, dt / 2);
  if (turn.lastYaw !== null) turn.rate += slow * (wrap(rootYaw - turn.lastYaw) / dt - turn.rate);
  turn.lastYaw = rootYaw;
  turn.speed += slow * (speed - turn.speed);
  if (brain.state === 'walk' && Math.abs(joy.rightX) > 0.9 && Math.abs(turn.rate) > 0.03) {
    turn.radius += Math.min(1, dt / 4) * (THREE.MathUtils.clamp(turn.speed / Math.abs(turn.rate), 0.2, 2.5) - turn.radius);
  }

  if (brain.state === 'rest') {
    joy.leftY = 0;
    joy.rightX = 0;
    if (brain.since > brain.until) {
      brain.state = 'walk';
      brain.since = 0;
      newTarget(robot, robots);
    }
    return;
  }

  // Walking: toward the target, away from the others and the fence.
  const want = brain.target.clone().sub(robot.pos);
  const distance = want.length();
  want.divideScalar(Math.max(distance, 1e-6));
  // Backing away from a robot that was in its way, then off somewhere new.
  if (brain.backing > 0) {
    // (Not into the fence: it's behind the robot.)
    const behind = penRadius(robot.pos.x - 0.5 * Math.cos(heading), robot.pos.y - 0.5 * Math.sin(heading));
    brain.backing = behind > TURN_BACK ? 0 : brain.backing - dt;
    joy.leftY = -robot.walk;
    joy.rightX = 0;
    if (brain.backing <= 0 && !brain.fed) newTarget(robot, robots); // (food it was given: back to it)
    return;
  }

  // Others: steer away from any it comes near. If one is right in front of
  // it, stand still a moment (it may be passing), then back away: robots
  // that turn in wide circles couldn't get round it.
  let blocked = false;
  for (const other of robots) {
    if (other === robot) continue;
    const away = robot.pos.clone().sub(other.pos);
    const d = away.length();
    if (d < 1e-6) continue;
    away.divideScalar(d);
    const touching = robot.size + other.size;
    const near = touching + KEEP_APART;
    if (d < near) want.addScaledVector(away, 3 * (near - d) / near);
    // In its way: the other is near the spot a short step ahead of it.
    const step = robot.size * 0.6;
    const gap = Math.hypot(robot.pos.x + step * Math.cos(heading) - other.pos.x, robot.pos.y + step * Math.sin(heading) - other.pos.y);
    if (knowsForward && gap < touching && gap < d) blocked = true;
  }
  brain.blocked = blocked ? brain.blocked + dt : 0;
  if (!blocked) brain.patience = rand(1.5, 4);
  else if (brain.blocked > brain.patience) {
    brain.blocked = 0;
    brain.backing = rand(2, 3.5);
  }
  // The fence counts from where the robot is headed, about a turning
  // circle ahead: robots that turn in wide circles start turning early.
  // (No further than its target, though: it can stop there.)
  const ahead = Math.min(THREE.MathUtils.clamp(1.2 * turn.radius, 0.4, 2), distance);
  const r = Math.max(
    penRadius(robot.pos.x, robot.pos.y),
    knowsForward ? penRadius(robot.pos.x + ahead * Math.cos(heading), robot.pos.y + ahead * Math.sin(heading)) : 0,
  );
  if (r > TURN_BACK) want.addScaledVector(robot.pos.clone().negate().normalize(), 4 * (r - TURN_BACK) / (1 - TURN_BACK));

  joy.leftY = brain.blocked > 0 ? 0 : robot.walk;
  joy.rightX = knowsForward
    ? THREE.MathUtils.clamp(-2 * wrap(Math.atan2(want.y, want.x) - heading), -1, 1) // + = turn right
    : 0;

  if (distance < 0.35 || brain.since > (brain.fed ? FED_PATIENCE : 25)) {
    brain.since = 0;
    brain.fed = false;
    if (Math.random() < 0.35) {
      brain.state = 'rest';
      brain.until = rand(2, 5);
    } else newTarget(robot, robots);
  }
}
