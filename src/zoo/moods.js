// Emoji over the zoo's robots, showing what they're up to: eating their
// fruit (food.js), being given some, greeting a robot they pass, getting
// stuck behind one and backing off, resting and falling over. Read from the
// brains' state in zoo.js; purely for show.
//
// Each robot has a bubble (robot.bubble, placed over its name tag by the
// world's render): mood(robot, emoji, s) pops one up for s seconds, unless a
// more important one is showing.

import { FRUITS } from './food.js';

const GREET_NEAR = 0.9; // m between footprints: near enough to wave
const GREET_AGAIN = 25; // s before the same two robots wave again
const REACTIONS = ['😊', '🙂', '👋', '😄'];

const favouriteOf = (robot) => FRUITS.indexOf(robot.food.favourite);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Pops `emoji` up over the robot for `seconds`. Higher `rank` wins over a
// lower one still showing; the same or higher replaces it.
function mood(robot, emoji, seconds, rank = 1) {
  const m = robot.mood;
  if (m.left > 0 && m.rank > rank) return;
  m.left = seconds;
  m.rank = rank;
  if (m.emoji === emoji && robot.bubble.classList.contains('show')) return;
  m.emoji = emoji;
  const inner = robot.bubble.firstChild;
  inner.textContent = emoji;
  robot.bubble.classList.add('show');
  inner.animate([
    { transform: 'scale(0.2) translateY(8px)', opacity: 0 },
    { transform: 'scale(1.25)', opacity: 1, offset: 0.6 },
    { transform: 'scale(1)', opacity: 1 },
  ], { duration: 350, easing: 'ease-out' });
}

export function createMoods() {
  const lastGreet = new Map(); // "name|name" -> time (s) the pair last waved
  let time = 0;

  return {
    // A new robot: its bubble element, from the world's addLabel.
    add(robot) {
      robot.mood = { emoji: '', left: 0, rank: 0, blocked: false, backing: false, fed: false, state: robot.brain.state, fallen: false };
    },
    // Every frame, after the brains and the food: `ate` maps the robots
    // that ate their fruit this frame to the fruit (an entry of FRUITS).
    update(robots, dt, ate) {
      time += dt;
      for (const r of robots) {
        const { brain, mood: m } = r;
        // Eating: its favourite fruit is the best.
        const fruit = ate.get(r);
        if (fruit === r.food.favourite) mood(r, Math.random() < 0.5 ? '😍' : `${fruit.emoji}❤️`, 2.2, 3);
        else if (fruit) mood(r, pick(['😋', '😋', '😌']), 2.2, 3);

        // Given food: excited.
        if (brain.fed && !m.fed) mood(r, brain.fedKind === favouriteOf(r) ? pick(['🤩', '😍']) : pick(['😮', '🙂', '😃']), 2, 2);
        m.fed = brain.fed;

        const fallen = brain.fallen > 0.4;
        if (fallen && !m.fallen) mood(r, '😵', 2.5, 4);
        m.fallen = fallen;

        const blocked = brain.blocked > 0.5;
        if (blocked && !m.blocked) mood(r, pick(['😤', '😠', '🙄']), 2, 2);
        m.blocked = blocked;

        const backing = brain.backing > 0;
        if (backing && !m.backing) mood(r, '😅', 2, 2);
        m.backing = backing;

        // Resting: off to sleep once it's been a moment (after eating, the
        // yum shows first).
        if (brain.state === 'rest' && brain.since > 1.2) mood(r, '💤', 0.5, 0);
        // Setting off again after a rest.
        if (brain.state === 'walk' && m.state === 'rest' && Math.random() < 0.3) mood(r, pick(['🏃', '🔍', '🤔']), 1.6, 1);
        m.state = brain.state;
      }

      // Waving at robots they pass close by (each pair now and then).
      for (let i = 0; i < robots.length; i++) {
        for (let j = i + 1; j < robots.length; j++) {
          const a = robots[i];
          const b = robots[j];
          if (a.pos.distanceTo(b.pos) - a.size - b.size > GREET_NEAR) continue;
          const key = `${a.card.name}|${b.card.name}`;
          if (time - (lastGreet.get(key) ?? -Infinity) < GREET_AGAIN) continue;
          lastGreet.set(key, time);
          const [first, second] = Math.random() < 0.5 ? [a, b] : [b, a];
          mood(first, '👋', 2, 1);
          setTimeout(() => mood(second, pick(REACTIONS), 1.8, 1), 450);
        }
      }

      for (const r of robots) {
        const m = r.mood;
        if (m.left <= 0) continue;
        m.left -= dt;
        if (m.left <= 0) {
          m.rank = 0;
          r.bubble.classList.remove('show');
        }
      }
    },
  };
}
