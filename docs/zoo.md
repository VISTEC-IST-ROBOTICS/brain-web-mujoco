# Robot Zoo

A page, `zoo.html`, where every robot on the menu walks around one fenced pen
on its own. The robot menu links to it with the **Robot Zoo** banner at the
top, across the whole column, which shows a short recording of the zoo
(`public/assets/thumbs/zoo.gif`, the same recording as below).

![The robots walking around the Robot Zoo](images/zoo.gif)

## Using it

- The pen's floor is packed sand, a signboard with the BRAIN and VISTEC
  logos stands behind the back fence (the robot pages' sign,
  [src/render/logo.js](../src/render/logo.js), up on two posts), and the
  fence stands in a lawn with grass, bushes and low-poly trees (fixed layout, so it looks the same on every visit; no tall
  trees in front of the pen, where they'd block the view). All of it is
  scenery only: MuJoCo never sees it.
- Every robot wears its own default colours: its `BODY_COLOR` (the Gecko's
  dark grey, its page's **Original**) or else its model's.
- The page is the pen, full screen. **← Menu** (top left) goes back to the
  robot menu, and the **Robot Zoo** title floats at the top centre.
- The robots come in one at a time while the status line says who is next.
  Each one then wanders: it walks to a spot, sometimes stops for a rest (its
  name tag says **· resting**), and steers around the others and away from
  the fence.
- **Food:** the spot a robot is walking to is marked by a piece of fruit
  hovering over a ring on the grass. Every robot has a favourite fruit (🍎
  🍊 🍇 🍋 🍐 🍑, the dot on its name tag is the fruit's colour). The fruit
  pops up when the robot sets off and gets eaten when it arrives. If the
  robot changes its mind, the fruit shrinks away.
- **Emoji** over the robots show what they're up to:

  | Emoji | When |
  | --- | --- |
  | 😍, 🍎❤️ | It eats its favourite fruit |
  | 😋, 😌 | It eats any other fruit |
  | 🤩, 😮, 😃 | It is given food |
  | 👋 then 😊 | Two robots pass close by (each pair waves now and then) |
  | 😤, 😠, 🙄 | A robot is in its way |
  | 😅 | It backs off |
  | 💤 | It is resting |
  | 🏃, 🔍, 🤔 | It sets off again after a rest |
  | 😵 | It has fallen over |

- **Feeding:** click or tap the grass inside the pen to drop food there.
  The picked fruit's fan walks over to eat it. With **Any** picked, the
  nearest robot that isn't already on its way to food gets its favourite. A robot gives up
  on food it hasn't reached after 45 s. Food dropped near the fence is moved
  in a little, to where the robots can reach it.
- **Controls** (top right) is a floating panel that folds away. It opens
  by default on wider screens and stays folded on phones, and the page
  remembers how you left it. It holds:
  - **Food to drop:** which fruit a click drops, or **Any**.
  - **Robots:** show or hide each robot. A hidden robot leaves the pen and
    stops simulating, and the page remembers which robots are hidden.
  - **Show:** **Food** and **Emoji** hide or show every robot's fruit and
    the emoji over the robots, for a cleaner view. Robots still eat with
    the food hidden, and clicking the grass still feeds them. The page
    remembers both choices.
  - **♪ Music** and **Reset:** Reset puts every robot back at its starting
    spot, for example when they've bunched up.
  - **About the zoo:** a short description.
- Drag to look around; scroll or pinch to zoom. A hint says so for a few
  seconds once the robots are in.
- On a phone held upright, a hint suggests turning it sideways for the full
  view. It goes after 12 s, when you dismiss it, or when you turn the phone.
- Click a robot's name tag to open its page and drive it yourself.
- Soft background music plays from the first click, tap, drag or key press
  (browsers don't allow sound before that). **♪ Music** turns it off and
  on, and the page remembers the choice. It pauses while the tab is hidden.

## How it works

The code is in [src/zoo/](../src/zoo/): [main.js](../src/zoo/main.js) starts
the page with the menu's robots and runs its hints and panel,
[zoo.js](../src/zoo/zoo.js) is the zoo, [food.js](../src/zoo/food.js) draws
the fruit at each robot's target, and [moods.js](../src/zoo/moods.js) pops
up the emoji, read from the brains' state.
Each robot is the same simulation as on its own page: its MJCF model in MuJoCo
(`createSimulation` from [src/simulation.js](../src/simulation.js)) and its
Python controller in Pyodide. All the controllers share one Pyodide runtime
([src/robots/python.js](../src/robots/python.js) starts it once, for the
zoo and for robot pages alike).

**One scene, separate worlds.** Every robot has a MuJoCo world of its own;
MuJoCo never sees the other robots. Its geoms are drawn inside a Three.js
group that turns it by a yaw and moves it to its place in the shared pen.
The model's own floor plane is dropped, since the pen is the floor. This
keeps every robot's gait exactly as tuned on its own page, with no merging
of models. The cost is that robots can't touch: they pass through each
other if they meet. The brains steer them apart so that this rarely happens.

**The brain.** Nobody holds a joystick here, so `think()` does: once a
frame it sets each robot's stick input (`leftY` to walk, `rightX` to steer),
the same input the keyboard or gamepad gives on a robot page. The robot's
controller reacts to it as usual. It:

1. Tracks where the robot is (its centre of mass, in pen coordinates).
2. Puts the robot back on its feet in a free spot if it has fallen over for
   more than 2 s or left the pen.
3. Learns which way the robot faces. Root bodies point in different
   directions on different models, so the brain watches which way the robot
   moves while it walks straight for a second, and keeps that once it is
   sure. It doesn't steer until then.
4. Learns the robot's turning circle (speed / turn rate at full steer). The
   Gecko needs about 1.2 m, MILLIS turns almost on the spot. Wide turners
   get targets nearer the middle and look further ahead for the fence.
5. Alternates resting (2–5 s, both sticks at zero) and walking to a random
   target. Targets avoid the robot's own turning circles (spots it could
   only orbit), other robots, and where the others are heading.
6. Steers by a mix of three pulls: toward the target, away from nearby
   robots (scaled by their footprints), and back toward the middle when the
   robot, or a point one turning circle ahead of it, nears the fence.
7. Gives way: with a robot right in front, it stops for 1.5–4 s, then backs
   up for 2–3.5 s (not into the fence) and picks a new target. A robot going
   for food it was given keeps that target instead, and its look-ahead for
   the fence stops at the food, so it can reach food near the fence.

Dropping food (`feed()`) sets the robot's target to the spot and marks it
`fed`, with the fruit's kind in `fedKind`. The food draws that fruit instead
of the robot's favourite.

The walking stick value is the robot's own Watch-mode input (`WATCH_INPUT`
`left_y`, for example 0.5 for the Gecko), at its normal `DRIVE_SPEED`.
Robots that aren't driven by the joystick (`USER_CONTROL = False`) ignore
the brain and do whatever their controller does on its own.

**The music** ([music.js](../src/zoo/music.js)) is made in the browser
with the Web Audio API, so there is no audio file to download: a four-bar
loop of soft chords and bass (C, Am, F, G at 84 beats a minute), a shaker,
a marimba-like melody that makes up new two-bar tunes every eight bars, and
now and then a cricket chirp for the night-time garden.

The simulations step at real time, capped at 1/30 s per frame, so a slow
frame slows the zoo down rather than piling up physics steps.

## Keeping it light

Four full simulations and their scenery are a lot for a phone, so the zoo
spends as little as it can:

- **Simplified robot meshes.** The robots' CAD meshes (over 1.5 million
  triangles together) are simplified when they load, by snapping vertices to
  a 4 mm grid ([src/render/simplify.js](../src/render/simplify.js),
  `MESH_DETAIL` in zoo.js): about a pixel from the default view, and some
  250,000 triangles in all. Robot pages keep the full meshes.
- **Merged scenery.** The fence posts are one mesh and the trees and bushes
  one per colour, so they take a few draw calls instead of over a hundred.
- **A lighter mode** (`QUALITY` in zoo.js) for phones, tablets and computers
  with 4 or fewer cores or 4 GB of memory or less: 30 frames a second instead of 60, a smaller
  canvas resolution, a 1024 px shadow map with plain edges, no
  antialiasing and less grass. The physics still runs at real time.
- **Resolution that adapts.** If frames keep coming late, the canvas renders
  fewer pixels (down to one per screen pixel).
- Nothing runs while the zoo is out of view, and frames are capped at 60 a
  second even on faster screens.

The first visit still downloads about 25 MB (mostly MuJoCo and Python);
the browser keeps them, and the robot pages use the same files.

## Changing it

The constants at the top of [src/zoo/zoo.js](../src/zoo/zoo.js) set the size of the
pen (`PEN`, half-axes in m), how far out robots aim and turn back
(`TARGET_REACH`, `TURN_BACK`, as fractions of the way to the fence) and how
much room they keep between them (`KEEP_APART`). `FEED_REACH` is how far out
dropped food can be, and `FED_PATIENCE` how long a robot keeps going for it.
The fruits are `FRUITS` in [food.js](../src/zoo/food.js), and robot number i's
favourite is `FRUITS[i]`. The page's layout and
styles are in [zoo.html](../zoo.html). The music's tempo, chords, scale
and volume are constants at the top of [src/zoo/music.js](../src/zoo/music.js).

A new robot joins the zoo by itself once it is on the menu. Hidden robots
(`HIDDEN = True`) stay out.

### Re-recording the GIF

When robots are added or change, record the zoo again: open `zoo.html` in a
960 x 600 window with the title, the Controls panel and the name tags hidden, record about 30 s of
screen (for example with Playwright's `recordVideo`), and convert a 10 s
stretch with ffmpeg, the whole pen and the signboard behind it:

```sh
ffmpeg -ss 10 -t 10 -i zoo.webm -vf "crop=960:520:0:20,hqdn3d=1:1:12:12,fps=12,\
scale=720:390:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];\
[b][p]paletteuse=dither=none:diff_mode=rectangle" docs/images/zoo.gif
cp docs/images/zoo.gif public/assets/thumbs/zoo.gif   # the menu's banner
```

The denoise (`hqdn3d`) keeps the still background from flickering between
frames, which keeps the file around 1.5 MB.
