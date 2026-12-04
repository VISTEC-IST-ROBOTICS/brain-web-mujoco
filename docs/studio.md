# Studio

`studio.html` is a dev-only page for making ad and poster images: the Robot
Zoo's scene, with you in charge instead of the wander brains. Place each
robot, pose it, put the camera anywhere (down to ground level), float a QR
card over the robots and save a full-size PNG.

It isn't in the site build (`vite.config.js` doesn't list it), so it only
runs on the dev server:

```sh
npm run dev   # then open http://localhost:5173/studio.html
```

## Using it

The scene is on the left and the settings panel is on the right.
Left-drag to orbit, right-drag to pan, scroll to zoom.

- **Image & camera:** the aspect ratio (16:9, 4:5, 1:1, 9:16, 1.91:1), the
  field of view, the export width (3840 px by default), the zoo's signboard
  on or off, and a ground-level camera preset.
- **QR card:** a card with a QR code to the live site, floating over the
  robots: its place, size, label, whether it turns to face the camera, and
  its glow.
- **Logos:** the BRAIN and VISTEC logos drawn over the picture: corner,
  size, margin, and a white plate behind them.
- **One section per robot:**
  - **Show:** whether the robot is in the picture.
  - **Place it:** left/right and back/front position, turn and lift.
  - **Walk:** runs its own controller and physics, steered by the Walk and
    Turn sticks, to get a natural pose. **Stop** freezes it in that pose.
  - **Joints:** set each joint by hand.
- **Save:**
  - **Save PNG** renders the image at the export width.
  - **Copy settings** and **Load settings** move every setting out and in
    as JSON.
  - **Reset all** goes back to the defaults.

Everything is kept in the browser's localStorage (`studio-settings-v1`).
The settings from when the page was called the Ad Studio
(`adstudio-settings-v1`) are moved across the first time the page opens.

## How it works

The code is in [src/studio/](../src/studio/). [main.js](../src/studio/main.js)
builds the scene with the zoo's own `createWorld`, `createZooRobot` and
`placeRobot` (from [src/zoo/zoo.js](../src/zoo/zoo.js)), so the pen, the
scenery and the robots look the same as in the zoo.
[qr.js](../src/studio/qr.js) holds the QR code's rows.

- **Meshes:** the robot meshes are simplified to a 1.5 mm grid, finer than
  the zoo's 4 mm, so they hold up in close-ups.
- **Drawing:** the scene is drawn only when something changes or a robot is
  walking.
