import * as THREE from 'three';

// Lab logos: a corner badge on the page (index.html) and a sign in the scene
// (also painted on the zoo's floor, src/zoo/zoo.js).
export const LOGO_URLS = ['assets/brain_logo_v2.webp', 'assets/vistec_logo.svg'];

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

// The BRAIN and VISTEC logos side by side on a white sign standing on the floor behind the start
// position, facing the default camera, printed on both faces so it reads
// correctly from either side. Visual only: physics never sees it, so robots
// pass through it. Returns the group the sign appears in once the logos have
// loaded.
export function addLogoSign(scene, renderer) {
  const holder = buildLogoSign(renderer, 3.4); // m wide (height follows the logos' shape: ~0.77 m)
  holder.position.set(-0.9, 1.5, 0); // the sign's base (right end where the old 2 m BRAIN-only sign's was)
  scene.add(holder);
  return holder;
}

// The sign on its own: WIDTH m wide, its bottom edge's middle at the group's
// origin, facing -y. onLoad(height) runs once the logos are on it.
export function buildLogoSign(renderer, WIDTH, onLoad = () => {}) {
  const holder = new THREE.Group();
  const THICKNESS = 0.03;
  Promise.all(LOGO_URLS.map(loadImage)).then((images) => {
    // Lay the logos out at a common height (in units of that height), with a
    // thin grey divider between them.
    const pad = 0.22;
    const gap = 0.3; // each side of the divider
    const widths = images.map((im) => im.naturalWidth / im.naturalHeight);
    const total = widths.reduce((a, b) => a + b, 0) + 2 * gap * (images.length - 1) + 2 * pad;
    const canvas = document.createElement('canvas');
    canvas.width = 4096;
    const unit = canvas.width / total;
    canvas.height = Math.round(unit * (1 + 2 * pad));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let x = pad * unit;
    images.forEach((im, i) => {
      if (i > 0) {
        x += gap * unit;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
        ctx.fillRect(x - unit * 0.01, pad * unit, unit * 0.02, unit);
        x += gap * unit;
      }
      ctx.drawImage(im, x, pad * unit, widths[i] * unit, unit);
      x += widths[i] * unit;
    });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); // stays sharp at an angle
    const height = WIDTH * canvas.height / canvas.width;

    // A white board, with the logo on a plane just off each face. Built in
    // the XY plane, then stood up: local +Z (the front) faces world -Y.
    const sign = new THREE.Group();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(WIDTH, height, THICKNESS),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    );
    board.castShadow = board.receiveShadow = true;
    sign.add(board);
    const faceMaterial = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
    for (const side of [1, -1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, height), faceMaterial);
      face.position.z = side * (THICKNESS / 2 + 0.001);
      if (side < 0) face.rotation.y = Math.PI; // back face, text reads left to right from behind too
      face.receiveShadow = true;
      sign.add(face);
    }
    sign.rotation.x = Math.PI / 2;
    sign.position.set(0, 0, height / 2);
    holder.add(sign);
    onLoad(height);
  }).catch(() => {}); // no sign if a logo fails to load
  return holder;
}
