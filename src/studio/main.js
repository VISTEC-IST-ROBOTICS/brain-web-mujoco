// Studio (studio.html, dev only): the Robot Zoo's scene with you in
// charge instead of the wander brains. Place each robot, set its joints by
// hand or let it walk into a pose, put the camera anywhere (down to the
// ground), float a QR card over the robots, and save a full-size PNG.
//
// Everything set here is kept in localStorage, and can be copied out and
// pasted back in as JSON.
import * as THREE from 'three';
import loadMujoco from '@mujoco/mujoco';
import { availableRobotCards, loadPythonRobot } from '../robots/python.js';
import { fetchModelFiles } from '../simulation.js';
import { loadVisuals } from '../render/visuals.js';
import { LOGO_URLS, loadImage } from '../render/logo.js';
import { createWorld, createZooRobot, placeRobot } from '../zoo/zoo.js';
import { QR_ROWS } from './qr.js';

const STORE = 'studio-settings-v1';
// (Settings from before the rename, when this was the "Ad Studio".)
try {
  const old = localStorage.getItem('adstudio-settings-v1');
  if (old && !localStorage.getItem(STORE)) localStorage.setItem(STORE, old);
  localStorage.removeItem('adstudio-settings-v1');
} catch { /* storage off: nothing to move */ }
const LOGO_PLACES = ['bottom-center', 'bottom-left', 'bottom-right', 'top-center', 'top-left', 'top-right'];
const ASPECTS ={ '16:9': 16 / 9, '4:5': 4 / 5, '1:1': 1, '9:16': 9 / 16, '1.91:1': 1.91 };
const SIGN_Y = 2.85; // the zoo's signboard stands here (zoo.js SIGN.y)
const mjJNT_HINGE = 3;
const mjJNT_SLIDE = 2;
const mjOBJ_JOINT = 3;
const DEG = Math.PI / 180;
// Robot meshes simplified to this grid (m): finer than the zoo's 4 mm, for
// close-ups, at a fraction of the full meshes' cost.
const MESH_DETAIL = 0.0015;

// The scene is drawn only when something changed (or a robot is walking).
let dirty = true;
const invalidate = () => {
  dirty = true;
};

// A row along the back of the pen, a QR card over it and a ground-level
// camera: the starting point, until you change it.
const DEFAULTS = {
  aspect: '16:9',
  fov: 34,
  exportWidth: 3840,
  sign: false,
  camera: { position: [0, -1.3, 0.08], target: [0, 1.2, 0.33] },
  qr: { show: true, x: 0, y: 1.35, z: 0.66, size: 0.42, label: 'SCAN TO TRY IT LIVE', face: true, glow: 0.8 },
  // The BRAIN and VISTEC logos, drawn over the picture: width and margin in %.
  logos: { show: true, place: 'bottom-center', size: 34, margin: 4, plate: true },
  row: { gecko: [-1.08, 1.2, -45], morf: [-0.46, 1.2, -30], red_mirror: [0.16, 1.2, 90], millis8seg: [0.86, 1.3, -78] },
  robots: {},
};

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORE)) ?? {};
  } catch {
    return {};
  }
})();
const settings = structuredClone({ ...DEFAULTS, ...saved, qr: { ...DEFAULTS.qr, ...saved.qr }, logos: { ...DEFAULTS.logos, ...saved.logos }, robots: { ...saved.robots } });
let saveTimer = 0;
// Set when the stored settings were just replaced (Load, Reset all) and the
// page is reloading to use them: nothing may save the old ones over them.
let replacing = false;
// Stores `value` (settings, or null to clear them) and reloads to use it.
const replaceSettings = (value) => {
  replacing = true;
  clearTimeout(saveTimer);
  if (value === null) localStorage.removeItem(STORE);
  else localStorage.setItem(STORE, JSON.stringify(value));
  location.reload();
};
const save = () => {
  invalidate();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!replacing) localStorage.setItem(STORE, JSON.stringify(collect()));
  }, 300);
};

const stageEl = document.querySelector('.zoo-stage');
const statusEl = document.querySelector('.zoo-status');
const panel = document.querySelector('.panel');
const status = (text) => {
  statusEl.textContent = text;
  statusEl.hidden = !text;
};

// ---- the stage, sized to the chosen aspect inside the viewport
const viewport = document.querySelector('.viewport');
const sizeStage = () => {
  const aspect = ASPECTS[settings.aspect] ?? 16 / 9;
  const { clientWidth: vw, clientHeight: vh } = viewport;
  const w = Math.min(vw - 32, (vh - 32) * aspect);
  stageEl.style.width = `${Math.floor(w)}px`;
  stageEl.style.height = `${Math.floor(w / aspect)}px`;
};
sizeStage();
new ResizeObserver(sizeStage).observe(viewport);

// ---- the logos: a white plate with the BRAIN and VISTEC logos (as on the
// zoo's signboard), drawn on a 2D canvas over the stage and into saved PNGs.
let logos = [];
const overlay = document.createElement('canvas');
overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
stageEl.append(overlay);

function drawLogos(ctx, w, h) {
  const L = settings.logos;
  if (!L.show || !logos.length) return;
  const pad = L.plate ? 0.22 : 0; // in units of the logos' height, as on the signboard
  const gap = 0.3; // each side of the divider
  const widths = logos.map((im) => im.naturalWidth / im.naturalHeight);
  const units = widths.reduce((a, b) => a + b, 0) + 2 * gap * (logos.length - 1) + 2 * pad;
  const plateW = (w * L.size) / 100;
  const unit = plateW / units;
  const plateH = unit * (1 + 2 * pad);
  const m = (Math.min(w, h) * L.margin) / 100;
  const [v, hz] = L.place.split('-');
  const x0 = hz === 'left' ? m : hz === 'right' ? w - m - plateW : (w - plateW) / 2;
  const y0 = v === 'top' ? m : h - m - plateH;
  ctx.save();
  if (L.plate) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = unit * 0.25;
    ctx.shadowOffsetY = unit * 0.06;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(x0, y0, plateW, plateH, unit * 0.18);
    ctx.fill();
    ctx.shadowColor = 'transparent';
  }
  let x = x0 + pad * unit;
  logos.forEach((im, i) => {
    if (i > 0) {
      x += gap * unit;
      ctx.fillStyle = L.plate ? 'rgba(0, 0, 0, 0.15)' : 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(x - unit * 0.01, y0 + pad * unit, unit * 0.02, unit);
      x += gap * unit;
    }
    ctx.drawImage(im, x, y0 + pad * unit, widths[i] * unit, unit);
    x += widths[i] * unit;
  });
  ctx.restore();
}

function drawOverlay() {
  const ratio = window.devicePixelRatio || 1;
  overlay.width = Math.round(stageEl.clientWidth * ratio);
  overlay.height = Math.round(stageEl.clientHeight * ratio);
  const ctx = overlay.getContext('2d');
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  drawLogos(ctx, overlay.width, overlay.height);
}
new ResizeObserver(drawOverlay).observe(stageEl);
Promise.all(LOGO_URLS.map(loadImage)).then((images) => {
  logos = images;
  drawOverlay();
}).catch((err) => console.error('Studio: a logo failed to load', err));

const world = createWorld(stageEl, { fitCamera: false });
const { scene, camera, controls, renderer } = world;
controls.enablePan = true;
controls.screenSpacePanning = true;
controls.minDistance = 0.1;
controls.maxDistance = 30;
controls.minPolarAngle = 0;
controls.maxPolarAngle = Math.PI / 2 + 0.15;
controls.enableDamping = false; // (damping would need a render every frame after a drag)
controls.addEventListener('change', invalidate);
controls.addEventListener('end', () => save());

const sign = [];
scene.traverse((o) => o.isGroup && Math.abs(o.position.y - SIGN_Y) < 1e-3 && sign.push(o));

function applyCamera() {
  camera.fov = settings.fov;
  camera.near = 0.02;
  camera.updateProjectionMatrix();
  camera.position.set(...settings.camera.position);
  controls.target.set(...settings.camera.target);
  controls.update();
}
applyCamera();

// ---- the QR card: a canvas texture, unlit, so it stays pure black on white
const qrCard = (() => {
  const PX = 2048;
  const canvas = document.createElement('canvas');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5, toneMapped: false, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
  mesh.up.set(0, 0, 1);
  scene.add(mesh);
  const glow = new THREE.PointLight(0x7fd0ff, 1, 2.5, 1.6);
  scene.add(glow);
  const ASPECT = 1.15; // card height / width: room for the label under the code

  function draw(label) {
    canvas.width = PX;
    canvas.height = Math.round(PX * ASPECT);
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(0, 0, canvas.width, canvas.height, 150);
    g.fill();
    g.lineWidth = 28;
    g.strokeStyle = '#7fd0ff';
    g.beginPath();
    g.roundRect(14, 14, canvas.width - 28, canvas.height - 28, 136);
    g.stroke();
    const n = QR_ROWS.length;
    const box = Math.floor((PX * 0.8) / n);
    const at = (PX - box * n) / 2;
    g.fillStyle = '#121c28';
    QR_ROWS.forEach((row, y) => [...row].forEach((v, x) => v === '1' && g.fillRect(at + x * box, at + y * box, box, box)));
    if (label) {
      g.fillStyle = '#1081ba';
      g.font = '800 118px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, PX / 2, PX + (canvas.height - PX) / 2 - 40, PX * 0.9);
    }
    tex.needsUpdate = true;
  }
  let drawn = null;
  return {
    update() {
      const q = settings.qr;
      if (q.label !== drawn) draw((drawn = q.label));
      mesh.visible = q.show;
      glow.visible = q.show && q.glow > 0;
      mesh.scale.set(q.size, q.size * ASPECT, 1);
      mesh.position.set(q.x, q.y, q.z);
      if (q.face) mesh.lookAt(camera.position);
      else mesh.rotation.set(Math.PI / 2, 0, 0);
      glow.intensity = q.glow;
      glow.position.set(q.x, q.y, q.z - (q.size * ASPECT) / 2 - 0.05);
    },
  };
})();

// ---- robots
const robots = [];
const loop = { last: performance.now() };

function robotState(robot) {
  const name = robot.card.name;
  settings.robots[name] ??= {};
  return settings.robots[name];
}

function applyPlacement(robot) {
  const s = robotState(robot);
  robot.group.visible = s.visible !== false;
  robot.group.position.set(s.x, s.y, (s.lift ?? 0) / 100);
  robot.group.rotation.z = (s.yaw ?? 0) * DEG;
}

// Hand-set joints: written into qpos and laid out by forward kinematics
// (no physics: the robot holds the pose exactly).
function applyJoints(robot) {
  const { model, data } = robot.sim;
  const s = robotState(robot);
  for (const j of robot.joints) {
    if (s.joints?.[j.name] !== undefined) data.qpos[j.qadr] = s.joints[j.name];
  }
  robot.mujoco.mj_forward(model, data);
  robot.sync();
}

function readJoints(robot) {
  const { data } = robot.sim;
  const s = robotState(robot);
  s.joints = Object.fromEntries(robot.joints.map((j) => [j.name, data.qpos[j.qadr]]));
}

function listJoints(mujoco, model) {
  const joints = [];
  for (let j = 0; j < model.njnt; j++) {
    const type = model.jnt_type[j];
    if (type !== mjJNT_HINGE && type !== mjJNT_SLIDE) continue;
    // (jnt_limited is a bool array, which the wasm bindings can't hand over:
    // an unlimited joint has an empty range instead.)
    const lo = model.jnt_range[2 * j];
    const hi = model.jnt_range[2 * j + 1];
    const limited = lo < hi;
    const hinge = type === mjJNT_HINGE;
    joints.push({
      name: mujoco.mj_id2name(model, mjOBJ_JOINT, j) || `joint${j}`,
      qadr: model.jnt_qposadr[j],
      hinge,
      lo: limited && lo < hi ? lo : hinge ? -Math.PI : -0.2,
      hi: limited && lo < hi ? hi : hinge ? Math.PI : 0.2,
    });
  }
  return joints;
}

// ---- UI helpers
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

// A slider with a number box. get/set work in the shown unit.
function slider(parent, label, { min, max, step, get, set }) {
  const range = el('input', { type: 'range', min, max, step });
  const num = el('input', { type: 'number', step });
  const show = () => {
    const v = get();
    range.value = v;
    num.value = Math.round(v / step) * step === v ? v : Number(v).toFixed(String(step).split('.')[1]?.length ?? 0);
  };
  const change = (v) => {
    set(Number(v));
    show();
    save();
  };
  range.addEventListener('input', () => change(range.value));
  num.addEventListener('change', () => change(num.value));
  show();
  parent.append(el('div', { className: 'row' }, el('label', { textContent: label, title: label }), range, num));
  return { show };
}

function checkbox(parent, label, get, set) {
  const box = el('input', { type: 'checkbox', checked: get() });
  box.addEventListener('change', () => {
    set(box.checked);
    save();
  });
  parent.append(el('div', { className: 'row wide' }, el('label', { textContent: label }), el('div', {}, box)));
  return box;
}

function section(title, open = false) {
  const d = el('details', { open }, el('summary', { textContent: title }));
  panel.append(d);
  return d;
}

const refreshers = []; // re-show sliders after settings are loaded or robots move

function buildScenePanel() {
  const d = section('Image & camera', true);
  const aspect = el('select');
  for (const k of Object.keys(ASPECTS)) aspect.append(el('option', { value: k, textContent: k, selected: k === settings.aspect }));
  aspect.addEventListener('change', () => {
    settings.aspect = aspect.value;
    sizeStage();
    save();
  });
  d.append(el('div', { className: 'row wide' }, el('label', { textContent: 'Aspect' }), aspect));
  const width = el('select');
  for (const w of [1920, 2560, 3840, 5120]) width.append(el('option', { value: w, textContent: `${w} px wide`, selected: w === settings.exportWidth }));
  width.addEventListener('change', () => {
    settings.exportWidth = Number(width.value);
    save();
  });
  d.append(el('div', { className: 'row wide' }, el('label', { textContent: 'Save size' }), width));
  refreshers.push(slider(d, 'Field of view', {
    min: 10, max: 75, step: 1, get: () => settings.fov,
    set: (v) => {
      settings.fov = v;
      camera.fov = v;
      camera.updateProjectionMatrix();
    },
  }));
  const camHeight = slider(d, 'Camera height', {
    min: 1, max: 300, step: 1, get: () => Math.round(camera.position.z * 100),
    set: (v) => {
      camera.position.z = v / 100;
      controls.update();
    },
  });
  refreshers.push(camHeight);
  controls.addEventListener('change', () => camHeight.show());
  checkbox(d, 'Signboard', () => settings.sign, (v) => {
    settings.sign = v;
    sign.forEach((o) => (o.visible = v));
  });
  sign.forEach((o) => (o.visible = settings.sign));
  d.append(el('div', { className: 'buttons' },
    el('button', {
      textContent: 'Ground level',
      title: 'Camera just above the sand, looking level at the robots',
      onclick: () => {
        const t = controls.target;
        camera.position.z = 0.08;
        t.z = Math.max(t.z, 0.25);
        controls.update();
        camHeight.show();
        save();
      },
    }),
    el('button', {
      textContent: 'Default view',
      onclick: () => {
        settings.camera = structuredClone(DEFAULTS.camera);
        settings.fov = DEFAULTS.fov;
        applyCamera();
        refreshers.forEach((r) => r.show());
        save();
      },
    }),
  ));
}

function buildQrPanel() {
  const d = section('QR card', true);
  const q = settings.qr;
  checkbox(d, 'Show', () => q.show, (v) => (q.show = v));
  checkbox(d, 'Face camera', () => q.face, (v) => (q.face = v));
  for (const [key, label, min, max, step] of [
    ['x', 'Left / right (m)', -3, 3, 0.01],
    ['y', 'Back / front (m)', -2, 3, 0.01],
    ['z', 'Height (m)', 0.1, 2.5, 0.01],
    ['size', 'Width (m)', 0.1, 1.5, 0.01],
    ['glow', 'Blue glow', 0, 3, 0.1],
  ]) refreshers.push(slider(d, label, { min, max, step, get: () => q[key], set: (v) => (q[key] = v) }));
  const text = el('input', { type: 'text', value: q.label });
  text.addEventListener('input', () => {
    q.label = text.value;
    save();
  });
  d.append(el('div', { className: 'row wide' }, el('label', { textContent: 'Label' }), text));
  d.append(el('p', { className: 'hint', textContent: 'Keep the card in front of everything: a robot over the code can stop it scanning.' }));
}

function buildLogoPanel() {
  const d = section('Logos', true);
  const L = settings.logos;
  const redraw = (fn) => (v) => {
    fn(v);
    drawOverlay();
  };
  checkbox(d, 'Show', () => L.show, redraw((v) => (L.show = v)));
  checkbox(d, 'White plate', () => L.plate, redraw((v) => (L.plate = v)));
  const place = el('select');
  for (const k of LOGO_PLACES) place.append(el('option', { value: k, textContent: k.replace('-', ' '), selected: k === L.place }));
  place.addEventListener('change', () => {
    L.place = place.value;
    drawOverlay();
    save();
  });
  d.append(el('div', { className: 'row wide' }, el('label', { textContent: 'Place' }), place));
  refreshers.push(
    slider(d, 'Width (%)', { min: 10, max: 90, step: 1, get: () => L.size, set: redraw((v) => (L.size = v)) }),
    slider(d, 'Margin (%)', { min: 0, max: 15, step: 0.5, get: () => L.margin, set: redraw((v) => (L.margin = v)) }),
  );
}

function buildRobotPanel(robot) {
  const s = robotState(robot);
  const d = section(robot.card.title);
  checkbox(d, 'Show', () => s.visible !== false, (v) => {
    s.visible = v;
    applyPlacement(robot);
  });
  const place = (key, label, min, max, step) => slider(d, label, {
    min, max, step, get: () => s[key] ?? 0,
    set: (v) => {
      s[key] = v;
      applyPlacement(robot);
    },
  });
  refreshers.push(
    place('x', 'Left / right (m)', -3.4, 3.4, 0.01),
    place('y', 'Back / front (m)', -2.3, 2.3, 0.01),
    place('yaw', 'Turn (°)', -180, 180, 1),
    place('lift', 'Lift (cm)', -10, 50, 0.5),
  );

  // Walking: the robot's own controller and physics, until stopped; its
  // joints then stay as they were, for fine-tuning below.
  const walkBtn = el('button', { textContent: 'Walk', title: 'Run its controller to get a natural pose; Stop freezes it' });
  walkBtn.onclick = () => {
    robot.walking = !robot.walking;
    walkBtn.textContent = robot.walking ? 'Stop' : 'Walk';
    walkBtn.classList.toggle('on', robot.walking);
    if (!robot.walking) {
      readJoints(robot);
      robot.jointSliders.forEach((j) => j.show());
      save();
    }
  };
  const resetBtn = el('button', {
    textContent: 'Start pose',
    onclick: () => {
      robot.sim.reset();
      readJoints(robot);
      robot.sync();
      robot.jointSliders.forEach((j) => j.show());
      save();
    },
  });
  d.append(el('div', { className: 'buttons' }, walkBtn, resetBtn));
  slider(d, 'Walk stick', { min: -1, max: 1, step: 0.05, get: () => robot.joy.leftY, set: (v) => (robot.joy.leftY = v) });
  slider(d, 'Turn stick', { min: -1, max: 1, step: 0.05, get: () => robot.joy.rightX, set: (v) => (robot.joy.rightX = v) });

  const joints = el('details', {}, el('summary', { textContent: `Joints (${robot.joints.length})` }));
  const box = el('div', { className: 'joints' });
  robot.jointBox = box;
  joints.append(box);
  d.append(joints);
  robot.jointSliders = robot.joints.map((j) => slider(box, j.name, {
    min: j.hinge ? Math.round(j.lo / DEG) : j.lo,
    max: j.hinge ? Math.round(j.hi / DEG) : j.hi,
    step: j.hinge ? 1 : 0.001,
    get: () => {
      const v = robot.sim.data.qpos[j.qadr];
      return j.hinge ? Math.round(v / DEG) : v;
    },
    set: (v) => {
      robot.walking = false;
      walkBtn.textContent = 'Walk';
      walkBtn.classList.remove('on');
      s.joints ??= {};
      s.joints[j.name] = j.hinge ? v * DEG : v;
      applyJoints(robot);
    },
  }));
}

function buildExportPanel() {
  const d = section('Save', true);
  const out = el('textarea', { rows: 4, style: 'width:100%;box-sizing:border-box;background:#0e1318;color:inherit;border:1px solid #2a3542;font:11px monospace' });
  d.append(
    el('div', { className: 'buttons' },
      el('button', { className: 'primary', textContent: 'Save PNG', onclick: savePng }),
    ),
    el('p', { className: 'sub', textContent: 'Settings (JSON): copy them out, or paste and Load.' }),
    out,
    el('div', { className: 'buttons' },
      el('button', { textContent: 'Copy settings', onclick: () => { out.value = JSON.stringify(collect(), null, 1); out.select(); navigator.clipboard?.writeText(out.value); } }),
      el('button', {
        textContent: 'Load settings',
        onclick: () => {
          let value;
          try {
            value = JSON.parse(out.value);
          } catch (err) {
            alert(`Those settings aren't valid JSON: ${err.message}`);
            return;
          }
          if (!value || typeof value !== 'object' || Array.isArray(value)) {
            alert('Those settings should be a JSON object, as Copy settings gives.');
            return;
          }
          replaceSettings(value);
        },
      }),
      el('button', {
        textContent: 'Reset all',
        onclick: () => {
          if (!confirm('Put everything back to the defaults?')) return;
          replaceSettings(null);
        },
      }),
    ),
  );
}

function collect() {
  settings.camera = { position: camera.position.toArray(), target: controls.target.toArray() };
  for (const r of robots) if (!r.walking) readJoints(r);
  return settings;
}

// Renders once at the chosen size into the same canvas, downloads it, and
// puts the stage back.
function savePng() {
  const aspect = ASPECTS[settings.aspect] ?? 16 / 9;
  const w = settings.exportWidth;
  const h = Math.round(w / aspect);
  const ratio = renderer.getPixelRatio();
  const size = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  qrCard.update();
  renderer.render(scene, camera);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  ctx.drawImage(renderer.domElement, 0, 0); // (same task as the render: the drawing buffer is still there)
  drawLogos(ctx, w, h);
  out.toBlob((blob) => {
    const a = el('a', { href: URL.createObjectURL(blob), download: `robot-zoo-ad-${w}x${h}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
  renderer.setPixelRatio(ratio);
  renderer.setSize(size.x, size.y);
  camera.aspect = size.x / size.y;
  camera.updateProjectionMatrix();
  invalidate();
}

// ---- load, then run
(async () => {
  status('Loading the physics engine, Python and the robots…');
  const cards = await availableRobotCards();
  const mujoco = await loadMujoco();
  buildScenePanel();
  buildQrPanel();
  buildLogoPanel();
  for (const [i, card] of cards.entries()) {
    try {
      status(`Loading ${card.title}…`);
      const [robotDef, files, gltf] = await Promise.all([
        loadPythonRobot(card.name, undefined, { onError: (err) => console.error(`${card.name}'s controller stopped`, err) }),
        fetchModelFiles(card.model),
        card.visuals ? loadVisuals(card.visuals) : null,
      ]);
      const robot = createZooRobot(mujoco, card, robotDef, files, gltf, world, { meshDetail: MESH_DETAIL });
      robot.mujoco = mujoco;
      robot.walking = false;
      robot.joints = listJoints(mujoco, robot.sim.model);
      const s = robotState(robot);
      if (s.x === undefined) {
        const [x, y, yaw] = DEFAULTS.row[card.name] ?? [-1.5 + i, 1.2, 0];
        placeRobot(robot, { x, y, yaw: yaw * DEG });
        Object.assign(s, { x: robot.group.position.x, y: robot.group.position.y, yaw, lift: 0, visible: true });
      }
      applyPlacement(robot);
      if (s.joints) applyJoints(robot);
      else robot.sync();
      robots.push(robot);
      invalidate();
      buildRobotPanel(robot);
    } catch (err) {
      console.error(`Couldn't load ${card.name}`, err);
    }
  }
  buildExportPanel();
  status('');
})().catch((err) => {
  console.error(err);
  status('The studio couldn\'t start in this browser (see the console).');
});

renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - loop.last) / 1000, 1 / 30);
  loop.last = now;
  let moving = false;
  for (const r of robots) {
    if (!r.walking) continue;
    moving = true;
    r.sim.advance(dt, r.joy);
    r.sync();
    // (Only the sliders on show, as the joints change: MILLIS alone has 48.)
    const joints = r.jointBox?.parentElement;
    if ((r.frames = (r.frames ?? 0) + 1) % 10 === 0 && joints?.open && joints.parentElement.open) {
      r.jointSliders.forEach((j) => j.show());
    }
  }
  // (A resize clears the canvas, whoever made it: draw it again.)
  const { width, height } = renderer.domElement;
  if (width !== loop.width || height !== loop.height) dirty = true;
  if (!moving && !dirty) return;
  dirty = false;
  loop.width = width;
  loop.height = height;
  qrCard.update();
  world.render([]);
});
window.addEventListener('beforeunload', () => {
  if (!replacing) localStorage.setItem(STORE, JSON.stringify(collect()));
});
