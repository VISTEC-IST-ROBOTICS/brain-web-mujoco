// Summon page (summon.html): a gacha that draws a random robot in a random
// colour variant. Robots come from the same list as the robot menu (minus
// the ones still in progress); variants and the collection are in
// variants.js, the 3D pedestal in stage.js.
import loadMujoco from '@mujoco/mujoco';
import { availableRobotCards } from '../robots/python.js';
import { drawCard, PICTURE, saveCard } from './card.js';
import { createStage, prepareRobot } from './stage.js';
import { load, PITY, roll, TIERS, VARIANTS } from './variants.js';

const EXCLUDED = []; // robot names to leave out of the pool

const $ = (sel) => document.querySelector(sel);
const summonButton = $('#summon');
const pityText = $('#pity');
const result = $('#result');
const overlay = $('#overlay');
const dex = $('#dex');
const dexButton = $('#dex-open');

const stage = createStage($('#stage'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let robots = [];
const prepared = new Map(); // robot name -> Promise of prepareRobot's result
let mujocoReady;
let busy = false;

init().catch(fail);

async function init() {
  mujocoReady = loadMujoco();
  robots = (await availableRobotCards()).filter((c) => !EXCLUDED.includes(c.name));
  if (!robots.length) throw new Error('No robots are available to summon.');
  updateCounters();
  await mujocoReady;
  summonButton.disabled = false;
  summonButton.textContent = 'Summon';
  // Warm the cache one robot at a time, with a frame drawn in between:
  // compiling a model holds up the page for a moment, and all of them at
  // once would freeze it. Errors show when that robot is summoned.
  for (const r of robots) {
    await robotModel(r).catch(() => {});
    await new Promise(requestAnimationFrame);
  }
}

function robotModel(card) {
  if (!prepared.has(card.name)) {
    prepared.set(card.name, mujocoReady.then(async (mujoco) => {
      const robot = await prepareRobot(mujoco, card);
      await stage.precompile(robot); // so its first reveal doesn't stall on shaders
      return robot;
    }));
  }
  return prepared.get(card.name);
}

summonButton.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  summonButton.disabled = true;
  result.hidden = true;
  stage.clear();
  const pull = roll(robots);
  updateCounters();
  try {
    const [model] = await Promise.all([robotModel(pull.robot), playSummon(TIERS[pull.variant.tier])]);
    reveal(pull, model);
  } catch (err) {
    overlay.hidden = true;
    fail(err);
  } finally {
    busy = false;
    summonButton.disabled = false;
  }
});

// The summon box: drops in, shakes, and for each star past the first the
// light leaking from under its lid steps up a tier colour (blue, purple,
// gold) before the lid flies off.
// Clicking skips to the burst.
function playSummon(tier) {
  const steps = Object.values(TIERS).slice(0, tier.stars);
  const box = overlay.querySelector('.box');
  overlay.hidden = false;
  overlay.className = reducedMotion ? 'dropped' : '';
  box.classList.remove('shake');
  box.style.setProperty('--glow', steps[0].color);
  if (reducedMotion) return finishSummon(tier, 300);

  return new Promise((resolve) => {
    const timers = [];
    const done = () => {
      timers.forEach(clearTimeout);
      overlay.removeEventListener('click', done);
      finishSummon(tier, 450).then(resolve);
    };
    overlay.addEventListener('click', done);
    requestAnimationFrame(() => overlay.classList.add('dropped'));
    const SHAKE = 700; // ms per shake
    for (let i = 0; i < 3; i++) {
      timers.push(setTimeout(() => {
        box.classList.remove('shake');
        void box.offsetWidth; // restart the animation
        box.classList.add('shake');
        // Tier-ups land on the later shakes so the last one is the suspense.
        const step = steps[Math.min(steps.length - 1, Math.round((i + 1) * (steps.length - 1) / 3))];
        box.style.setProperty('--glow', step.color);
      }, 500 + i * SHAKE));
    }
    timers.push(setTimeout(done, 500 + 3 * SHAKE + 200));
  });
}

function finishSummon(tier, flashMs) {
  overlay.querySelector('.box').style.setProperty('--glow', tier.color);
  overlay.style.setProperty('--flash', tier.color);
  overlay.classList.add('burst');
  return new Promise((resolve) => setTimeout(() => {
    overlay.hidden = true;
    resolve();
  }, flashMs));
}

function reveal({ robot, variant, isNew, count }, model) {
  const tier = TIERS[variant.tier];
  stage.show(model, variant, tier.color);
  showCard(robot, variant, isNew ? 'new' : `×${count}`);
}

function showCard(robot, variant, badge) {
  const tier = TIERS[variant.tier];
  result.style.setProperty('--tier', tier.color);
  result.innerHTML = `
    <div class="stars" aria-label="${tier.stars} star">${'★'.repeat(tier.stars)}<span>${'★'.repeat(4 - tier.stars)}</span></div>
    <div class="tier">${tier.label}${badge === 'new' ? ' <b class="new">New!</b>' : badge ? ` <b class="count">${badge}</b>` : ''}</div>
    <h2><i class="dot${variant.prism ? ' prism' : ''}" style="background:${variant.color}"></i>${escapeHtml(variant.name)} ${escapeHtml(robot.title)}</h2>
    ${robot.description ? `<p>${escapeHtml(robot.description)}</p>` : ''}
    <div class="actions">
      <a class="walk" href="./?robot=${encodeURIComponent(robot.name)}&variant=${variant.id}">Take it for a walk &rarr;</a>
      <button class="shot" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 15.5h7M12 7.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z"/></svg>Robot card</button>
    </div>`;
  const shot = result.querySelector('.shot');
  shot.addEventListener('click', async () => {
    shot.disabled = true;
    try {
      await openCard(robot, variant);
    } catch (err) {
      fail(err);
    } finally {
      shot.disabled = false;
    }
  });
  result.hidden = false;
}

// The robot card (card.js) of what's on the pedestal, in a viewer that
// tilts it toward the pointer, with Save card.
const cardView = $('#card-view');
const tilt = cardView.querySelector('.tilt');
let cardShown = null; // { canvas, robot, variant }

async function drawRobotCard(robot, variant, scale = 2) {
  const model = await robotModel(robot);
  // The robot from a three-quarter view, whichever way the turntable is,
  // closer than the page's view (drawn bigger, and the middle kept).
  const ZOOM = 1.3;
  const w = PICTURE.w * scale;
  const h = PICTURE.h * scale;
  const turned = stage.turntable.rotation.z;
  stage.turntable.rotation.z = -0.55;
  const shot = stage.snapshot(Math.round(w * ZOOM), Math.round(h * ZOOM));
  stage.turntable.rotation.z = turned;
  const picture = document.createElement('canvas');
  picture.width = w;
  picture.height = h;
  picture.getContext('2d').drawImage(shot, (shot.width - w) / 2, (shot.height - h) * 0.55, w, h, 0, 0, w, h);
  const v = VARIANTS.indexOf(variant);
  return drawCard({
    robot,
    variant,
    picture,
    stats: model.stats,
    number: robots.indexOf(robot) * VARIANTS.length + v + 1,
    total: robots.length * VARIANTS.length,
    robotCount: robots.length,
    scale,
  });
}

async function openCard(robot, variant) {
  const canvas = await drawRobotCard(robot, variant);
  const tier = TIERS[variant.tier];
  cardShown = { canvas, robot, variant };
  const img = tilt.querySelector('img');
  img.src = canvas.toDataURL('image/png');
  img.alt = `Robot card: ${variant.name} ${robot.title}, ${tier.label}`;
  cardView.style.setProperty('--tier', tier.color);
  tilt.style.setProperty('--tier-glow', tier.stars >= 3 ? `${tier.color}55` : 'transparent');
  tilt.classList.toggle('holo', tier.stars >= 2);
  // (Restart the entrance animation.)
  tilt.style.animation = 'none';
  void tilt.offsetWidth;
  tilt.style.animation = '';
  cardView.showModal();
}

tilt.addEventListener('pointermove', (e) => {
  if (reducedMotion) return;
  const r = tilt.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width; // 0 to 1
  const y = (e.clientY - r.top) / r.height;
  tilt.classList.add('moving');
  tilt.style.setProperty('--ry', `${(x - 0.5) * 22}deg`);
  tilt.style.setProperty('--rx', `${(0.5 - y) * 22}deg`);
  tilt.style.setProperty('--mx', `${x * 100}%`);
  tilt.style.setProperty('--my', `${y * 100}%`);
  tilt.style.setProperty('--hx', `${x * 100}%`);
  tilt.style.setProperty('--hy', `${y * 100}%`);
});
tilt.addEventListener('pointerleave', () => {
  tilt.classList.remove('moving');
  for (const p of ['--rx', '--ry', '--mx', '--my', '--hx', '--hy']) tilt.style.removeProperty(p);
});
cardView.addEventListener('click', async (e) => {
  if (e.target === cardView || e.target.closest('.close')) return cardView.close();
  const save = e.target.closest('.save');
  if (!save || !cardShown) return;
  save.disabled = true;
  try {
    await saveCard(cardShown.canvas, cardShown.robot, cardShown.variant);
  } catch (err) {
    fail(err);
  } finally {
    save.disabled = false;
  }
});

// For making cards from the console or a script: window.robotCard('gecko',
// 'solar') resolves to the card's canvas.
window.robotCard = async (name, variantId, scale = 2) => {
  const robot = robots.find((r) => r.name === name);
  const variant = VARIANTS.find((v) => v.id === variantId);
  stage.show(await robotModel(robot), variant, TIERS[variant.tier].color, { reveal: false });
  return drawRobotCard(robot, variant, scale);
};

function updateCounters() {
  const { caught, sinceEpic } = load();
  const total = robots.length * VARIANTS.length;
  const found = robots.reduce((n, r) => n + VARIANTS.filter((v) => caught[`${r.name}/${v.id}`]).length, 0);
  dexButton.querySelector('output').textContent = `${found}/${total}`;
  const left = PITY - sinceEpic;
  pityText.textContent = left <= 1 ? 'Next summon: Epic or better guaranteed' : `Epic or better guaranteed within ${left} summons`;
}

// Robodex: every robot × variant, caught ones in colour. Picking a caught
// one puts it on the pedestal.
dexButton.addEventListener('click', () => {
  const { caught } = load();
  const list = dex.querySelector('.list');
  list.innerHTML = robots.map((r) => {
    const have = VARIANTS.filter((v) => caught[`${r.name}/${v.id}`]).length;
    return `<section>
      <h3>${escapeHtml(r.title)} <span>${have}/${VARIANTS.length}</span></h3>
      <ul>${VARIANTS.map((v) => {
        const n = caught[`${r.name}/${v.id}`];
        const tier = TIERS[v.tier];
        return n
          ? `<li><button data-robot="${r.name}" data-variant="${v.id}" style="--tier:${tier.color}" title="${escapeHtml(`${v.name} ${r.title}`)} · ${tier.label} · caught ${n}×">
              <i class="dot${v.prism ? ' prism' : ''}" style="background:${v.color}"></i>${n > 1 ? `<b>${n}</b>` : ''}</button></li>`
          : `<li><span class="unknown" style="--tier:${tier.color}" title="${tier.label}: not caught yet">?</span></li>`;
      }).join('')}</ul>
    </section>`;
  }).join('');
  dex.showModal();
});

dex.addEventListener('click', async (e) => {
  const button = e.target.closest('button[data-variant]');
  if (e.target === dex || e.target.closest('.close')) return dex.close();
  if (!button || busy) return;
  dex.close();
  const robot = robots.find((r) => r.name === button.dataset.robot);
  const variant = VARIANTS.find((v) => v.id === button.dataset.variant);
  try {
    stage.show(await robotModel(robot), variant, TIERS[variant.tier].color);
    showCard(robot, variant, `×${load().caught[`${robot.name}/${variant.id}`]}`);
  } catch (err) {
    fail(err);
  }
});

function fail(err) {
  console.error(err);
  const el = $('#notice');
  el.textContent = `Something went wrong: ${err?.message ?? err}`;
  el.hidden = false;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
