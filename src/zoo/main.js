// Entry point of zoo.html: the Robot Zoo, with every robot from the menu.
import { availableRobotCards } from '../robots/python.js';
import { createZoo } from './zoo.js';
import { createMusic } from './music.js';

const app = document.getElementById('app');
createMusic(app.querySelector('.zoo-music'));
availableRobotCards().then((cards) => {
  if (cards.length) createZoo(app, cards);
  else app.querySelector('.zoo-status').textContent = 'No robots are available yet.';
});
