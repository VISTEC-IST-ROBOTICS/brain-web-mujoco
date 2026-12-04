# Robot Summon

A gacha-style page, separate from the simulator, where you open a box to get
a random robot in a random colour variant, and collect them all. It lives at
`summon.html`, linked from the **Robot Summon** card at the bottom of the
robot menu.

![The summon page after a Legendary pull](images/summon.jpg)

## Using it

- **Summon** opens a box. It drops onto the pedestal and shakes three times
  while light leaks from under its lid. For rarer pulls the light steps up
  through the tier colours (blue, then purple, then gold) before the lid
  flies off. Tap anywhere to skip to the reveal.
- The robot then turns on the pedestal, which is ringed in its tier's colour.
  The result card shows its stars, tier, a **New!** badge or how many times
  you have it (**×3**), and its name, such as "Prism MORF".
- **Take it for a walk** opens that robot in the simulator in the colour you
  summoned, including the metal, glow or colour-cycling finish.
- **Robot card** opens the catch's trading card, a souvenir to collect,
  share or print (see [The robot card](#the-robot-card)). The card tilts
  toward the pointer or finger, with a shine that follows it. **Save card**
  saves it as a PNG named after the pull, such as
  `robot-card-prism-red-mirror.png`. On phones the share sheet opens instead
  (where the browser can share files), so it can go straight to Photos or a
  chat.
- **Robodex** (top right, with your count, such as 12/64) lists every robot
  and variant. Ones you haven't caught show as "?" with their tier's border.
  Click a caught one to put it back on the pedestal.

## Odds

Each summon picks a robot at random (all equally likely), then a tier by the
odds below, then one of that tier's variants (all equally likely).

| Tier | Chance | Variants | Finish |
| --- | --- | --- | --- |
| Common ★ | 60% | Crimson, Tangerine, Lemon, Leaf, Sky, Graphite | Matte |
| Rare ★★ | 28% | Sakura, Mint, Lavender, Ocean | Glossy |
| Epic ★★★ | 10% | Chrome, Rose Gold, Cobalt | Metallic |
| Legendary ★★★★ | 2% | Solar Gold, Void, Prism | Animated: Solar Gold and Void glow and pulse, Prism cycles through colours |

**Pity:** if 9 summons in a row are below Epic, the 10th is guaranteed Epic
or Legendary, in the same 10 : 2 ratio as the normal odds. The line under the
Summon button counts down to it.

With 4 robots and 16 variants each, the full Robodex is 64. It grows by 16
with each robot added to the menu.

## Where progress is kept

The collection and the pity counter are kept in the browser's
`localStorage` under `summon:collection`. They are per browser and per
device, and clearing site data resets them. If storage is unavailable (some
private windows), summons still work but are forgotten when the page closes.

## Variant links

"Take it for a walk" links to `?robot=<name>&variant=<id>`, for example
`?robot=gecko&variant=chrome`. Any robot page link accepts `variant`, so a
summoned robot can be shared. The robot page
([src/paint.js](../src/paint.js)) then:

- paints the robot's body in that variant, finish and animation included;
- remembers the variant's colour as the robot's body colour, as the Body
  colour picker does;
- drops the finish and removes `variant` from the URL as soon as another
  colour is picked, so a reload keeps the new choice.

The variant ids are the `id` values in
[src/summon/variants.js](../src/summon/variants.js).

## The robot card

![Robot cards in the four tiers](images/robot-cards.jpg)

Every robot in every variant has its own card, sized as a poker card (63.5 x
88.9 mm, 2.5 x 3.5 in). The PNG is 1500 x 2100 px, which prints at 600 dpi at
that size. From top to bottom:

- **The frame** is a foil in the tier's colour: brushed silver (Common), blue
  (Rare), purple (Epic) or gold (Legendary). Epic and Legendary frames get a
  rainbow holo sheen.
- **The header** has the variant's name over the robot's, and the stars and
  tier.
- **The picture** shows the robot on the pedestal from a three-quarter view.
  Behind it are a glow in the variant's colour and a faint network of nodes
  (neurons, for the BRAIN lab). Epic and Legendary cards add rays, and
  Legendary cards sparkles.
- **The ribbon** shows the finish (Matte, Gloss, Metallic, Glowing or
  Prismatic) and how rare the card is: "Found 1 in 600 summons" is the
  chance of that robot in that variant on one summon, leaving out the pity
  counter.
- **The description and stats** come from the robot itself: its
  `DESCRIPTION`, and its model's motors (actuators), total mass and longest
  side.
- **The footer** has the BRAIN and VISTEC logos and the card's number in the
  set, such as 030 / 064. The number is the robot's place on the menu times
  16, plus the variant's place in the list, so it changes if robots are
  added or reordered.
- **The QR code**, "Scan to walk me", opens that robot in that colour in the
  simulator (the same link as **Take it for a walk**), so a printed card
  leads back to the robot. Its modules are about 0.3 mm on a printed card,
  which phone cameras read.

To make cards without summoning, for example to print a whole set, open the
browser console on the Summon page and call
`await robotCard('gecko', 'solar')`. It gives the card's canvas, for any
robot name and variant id, whether or not it has been caught.

## How it works

| File | What it does |
| --- | --- |
| [summon.html](../summon.html) | The page and its styles, including the box animation |
| [src/summon/main.js](../src/summon/main.js) | Start-up, the summon flow, the result card and the Robodex |
| [src/summon/variants.js](../src/summon/variants.js) | The tiers, the variants, the roll, pity, the saved collection, and the finishes (shared with the robot page) |
| [src/summon/stage.js](../src/summon/stage.js) | The 3D pedestal: loads each robot and shows it on a turntable |
| [src/summon/card.js](../src/summon/card.js) | The robot card: draws it on a 2D canvas, and saves or shares it |
| [src/summon/qr.js](../src/summon/qr.js) | A small QR code encoder, for the card's QR code |

Vite builds `summon.html` as a second page next to `index.html` (see
`build.rollupOptions.input` in [vite.config.js](../vite.config.js)), so it
deploys with the rest of the site.

**No simulation runs.** The page loads the MuJoCo engine and each robot's
MJCF model (and its `VISUALS` glTF if it has one), poses the robot once and
draws it with the same code as the simulator
([src/render/geoms.js](../src/render/geoms.js),
[src/render/visuals.js](../src/render/visuals.js)). It doesn't load Pyodide
or call any controller, so it starts much faster than a robot page.

**The pose is the model's start pose:** its first `<keyframe>` if it has one,
otherwise every joint at zero. Red Mirror has a `stand` keyframe for this
reason: at zero its legs stick straight out. The robot page and
`python/run_local.py` start from the same keyframe.

**Colours go on the `printed` material**, the same parts the Body colour
picker recolours: an MJCF `<material name="printed">` (MORF, Red Mirror) or
the material of that name in the `VISUALS` file (Gecko). A variant sets the
material's colour, roughness, metalness and glow. Other parts keep their own
colours.

**Loading.** The Summon button works as soon as the engine is ready. The
robots are then prepared one at a time in the background, each with its
shaders compiled ahead of its first reveal. A robot summoned before it's
ready is prepared during the box animation. Models are compiled through
Emscripten's in-memory file system (`compileModel` in
[src/simulation.js](../src/simulation.js)). The other way to hand MuJoCo
mesh files, `MjVFS.addBuffer`, copies them byte by byte and froze the page
for seconds. Compiling still takes a moment: about 0.1 s for Gecko, 0.2 s for
MORF and 0.55 s for Red Mirror on a desktop CPU.

## Changing it

- **Odds:** `weight` in `TIERS` in
  [variants.js](../src/summon/variants.js). The weights are relative, so they
  don't need to add up to 100.
- **Pity:** `PITY` in the same file.
- **Variants:** add or edit entries in `VARIANTS`. Each has an `id` (used in
  the saved collection and in `?variant=` links, so don't rename existing
  ones), a `name`, a `tier`, a `color`, and `roughness` / `metalness`.
  Optional: `glow` (a colour that pulses) or `prism: true` (cycling colour).
  The Robodex grows with the list. Its hint text says "16 colours", so update
  that in [summon.html](../summon.html) if the count changes.
- **Which robots:** every robot on the robot menu is in the pool, except the
  names in `EXCLUDED` in [main.js](../src/summon/main.js) (currently none).
  Robots with `HIDDEN = True` are left out too.

## Adding a robot to the pool

A new robot joins automatically once it shows up on the robot menu (see
[adding-a-robot.md](adding-a-robot.md)). To look right on the pedestal it
needs:

- **a `printed` material** on its body parts, or the variants won't change
  its colour;
- **a standing start pose**. If the robot only stands once its controller
  runs, add a `<keyframe>` with the standing `qpos` (and matching `ctrl`)
  to its MJCF. One way to get the values is to set the controller's rest
  targets, let the model settle for a few seconds in MuJoCo, and copy
  `data.qpos`. That's how Red Mirror's `stand` keyframe was made.

The robot is scaled so its longest side is 1 m on the pedestal (which is
1.3 m across), whatever its real size. A robot that looks too big or too
small next to the others there, such as a tall, thin humanoid, can set its
own with `SUMMON_SIZE` in its robot file:

```python
SUMMON_SIZE = 0.7  # its longest side on the pedestal, in m (default 1)
SUMMON_POSE = {"RShoulderPitch": -1.4}  # joints posed differently from its start pose, here only
```

The converter page's **Summon demo** shows the robot on this page's
pedestal, next to another robot for comparison, and saves the size and pose (see
[converter.md](converter.md#summon-demo)). It also chooses the parts that
the variants recolour.
