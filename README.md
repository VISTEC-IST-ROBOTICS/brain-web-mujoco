# MuJoCo Web Simulator

**▶ Try it live: [vistec-ist-robotics.github.io/brain-web-mujoco](https://vistec-ist-robotics.github.io/brain-web-mujoco/)**
· [Robot Zoo](https://vistec-ist-robotics.github.io/brain-web-mujoco/zoo.html)
· [Robot Summon](https://vistec-ist-robotics.github.io/brain-web-mujoco/summon.html)

[![Code: MIT](https://img.shields.io/badge/code-MIT-blue.svg)](LICENSE)
[![Robot models: CC BY-NC 4.0](https://img.shields.io/badge/robot%20models-CC%20BY--NC%204.0-lightgrey.svg)](LICENSE-ASSETS.md)

A browser-based MuJoCo simulator for legged robots. MuJoCo compiled to
WebAssembly runs the physics entirely client-side and Three.js renders it,
so there is no backend: the site is static files.

Robot controllers are written in **Python**. The page runs them in the
browser with [Pyodide](https://pyodide.org), and the same file runs on the
desktop with native MuJoCo for debugging. Adding a robot needs no
JavaScript: **one MJCF model plus one Python file**.

## 🆕 v1.4: feed the zoo, and the Studio

- **Food in the Robot Zoo:** every robot has a favourite fruit, shown on the
  spot it's walking to. Click the grass to drop food, pick which fruit, and
  watch a robot go and eat it
- **Emoji** over the robots: eating, waving at each other, getting stuck,
  resting, falling over
- **A floating Controls panel** (food, show/hide each robot, music, reset),
  a full-screen pen on phones and desktops, and a hint to turn phones
  sideways
- **Studio** (`studio.html`, dev only): pose the robots, place the camera and
  a QR card, and save full-size images for ads and posters. See
  [docs/studio.md](docs/studio.md)
- The menu's Robot Summon card now sits under the Robot Zoo
- MIT license for the code, CC BY-NC 4.0 for the robot models, and a
  [citation](#citation-and-license). The unfinished Unitree B1 is removed

## 🐾 Robot Zoo

**[▶ Open the Robot Zoo](https://vistec-ist-robotics.github.io/brain-web-mujoco/zoo.html)**

![Every robot walking around the Robot Zoo](docs/images/zoo.gif)

Every robot in one fenced pen, walking around on its own. Each robot runs
its full simulation and Python controller, as on its own page. A small
"brain" stands in for the joystick: it walks the robot to random spots,
rests now and then, and steers it around the others and away from the fence.

- Drop food for them, and show or hide each robot, from the **Controls** panel
- Orbit and zoom the view, and put everyone back with **Reset**
- Click a robot's name tag to open its own page
- New robots join the zoo automatically once they're on the menu
- Runs on phones too, with a lighter rendering mode

It is `zoo.html`, the **Robot Zoo** card on the menu. See [docs/zoo.md](docs/zoo.md).

## 🎁 Robot Summon

**[▶ Open Robot Summon](https://vistec-ist-robotics.github.io/brain-web-mujoco/summon.html)**

![Four Legendary robots summoned at once](docs/images/summon.gif)

A gacha-style collection game: open a box to get a random robot in one of
16 colour variants across four tiers, from Common to Legendary, with a pity
counter.

- Catches fill the **Robodex**, saved in the browser
- Every catch has a collectable **robot card**, with a holo foil for its tier and a QR code that opens the robot. Save it, share it or print it as a souvenir
- **Take it for a walk** to open it in the simulator in that colour
  (`?robot=<name>&variant=<id>`, a link you can share)

It is `summon.html`, the **Robot Summon** card on the menu. See [docs/summon.md](docs/summon.md).

## 🤖 Robots

| Robot | Preview | Simulation | Files | License |
| --- | --- | --- | --- | --- |
| **Gecko**<br>Quadruped with a bending spine | <img src="public/assets/thumbs/gecko_py.jpg" alt="Gecko" width="160"> | [▶ `?robot=gecko`](https://vistec-ist-robotics.github.io/brain-web-mujoco/?robot=gecko) | [controller](python/robots/gecko.py) · [model](public/assets/gecko/gecko.xml) | [CC BY-NC 4.0](LICENSE-ASSETS.md) |
| **MORF**<br>Six-legged walking robot | <img src="public/assets/thumbs/morf.jpg" alt="MORF" width="160"> | [▶ `?robot=morf`](https://vistec-ist-robotics.github.io/brain-web-mujoco/?robot=morf) | [controller](python/robots/morf.py) · [model](public/assets/morf/morf.xml) | [CC BY-NC 4.0](LICENSE-ASSETS.md) |
| **Red Mirror**<br>Stick-insect hexapod | <img src="public/assets/thumbs/red_mirror.jpg" alt="Red Mirror" width="160"> | [▶ `?robot=red_mirror`](https://vistec-ist-robotics.github.io/brain-web-mujoco/?robot=red_mirror) | [controller](python/robots/red_mirror.py) · [model](public/assets/red_mirror/red_mirror.xml) | [CC BY-NC 4.0](LICENSE-ASSETS.md) |
| **MILLIS**<br>Eight-segment millipede | <img src="public/assets/thumbs/millis8seg.png" alt="MILLIS" width="160"> | [▶ `?robot=millis8seg`](https://vistec-ist-robotics.github.io/brain-web-mujoco/?robot=millis8seg) | [controller](python/robots/millis8seg.py) · [model](public/assets/millis8seg/millis8seg.xml) | [CC BY-NC 4.0](LICENSE-ASSETS.md) |

Each can be driven with the keyboard, a gamepad or a touch joystick, or
left to walk on its own in Watch mode.

![The robot menu](docs/images/menu.jpg)

## Quick start

```sh
npm install
npm run dev                              # open http://localhost:5173 and pick a robot
                                         # zoo: /zoo.html, summon: /summon.html

uv sync                                  # once: Python deps from pyproject.toml (needs uv)
uv run python python/run_local.py gecko         # the same robot in MuJoCo's desktop viewer
```

## Adding a new robot

A robot is two files. The file name `<name>` becomes its URL, `?robot=<name>`.

| File | What it is |
| --- | --- |
| `public/assets/<name>/<name>.xml` (+ meshes) | the MuJoCo model (MJCF) |
| `python/robots/<name>.py` | the controller: `step(obs)` returns `{actuator name: target}` |

Once both exist, the robot shows up in the page's menu.

**1. Get an MJCF model.** The easiest way is the converter page: pick the
description type (URDF, CoppeliaSim scene, Isaac Sim USD), drop in the files,
convert, and check the result in its URDF and MuJoCo viewers:

```sh
uv run python tools/converter/server.py          # open http://localhost:8010/
```

See [docs/converter.md](docs/converter.md).

Or convert from the command line:

```sh
# from a CoppeliaSim scene (how MORF and Red Mirror were made)
tools/coppeliasim/export_urdf.sh path/to/Robot.ttt /robot_root     # -> assets_src/Robot/urdf/
tools/coppeliasim/extract_scripts.sh path/to/Robot.ttt             # the scene's Lua controller
uv run python tools/coppeliasim/urdf_to_mjcf.py assets_src/Robot/urdf/Robot.urdf   # -> assets_src/Robot/mujoco/

# from a URDF: the same urdf_to_mjcf.py; from an MJCF you already have: just copy it
```

**2. Clean up the model** and copy it to `public/assets/<name>/`. Check the
masses, remove joints the robot doesn't use, make sure the feet collide,
and shrink the meshes with `tools/stl_to_msh.py`. (The converters already put
collision shapes in `group="3"`, which the page hides behind the visual meshes.)

**3. Check that it stands** with the do-nothing template:

```sh
cp python/robots/_template.py python/robots/<name>.py    # set MODEL = "assets/<name>/<name>.xml"
uv run python python/run_local.py <name>
```

**4. Write the controller**, porting the CoppeliaSim script if there is one.
It gets joystick input, joint positions and velocities, sensors and the
body's pose in `obs`, and returns actuator targets.

**5. Give it a menu card** (`TITLE`, `DESCRIPTION`, a thumbnail in
`public/assets/thumbs/`, which the converter page's **Thumbnail** makes),
then test and push:

```sh
uv run python python/test_robots.py
npm run dev                                                # http://localhost:5173/?robot=<name>
```

The full walkthrough, with the clean-up checklist, how to port a CoppeliaSim
script and a troubleshooting table, is in
**[docs/adding-a-robot.md](docs/adding-a-robot.md)**.

## Future features

- [ ] **Closed-loop controllers with sensory feedback.** The gaits are
  currently open-loop, and those read the exact base pose from the simulator. None of the models have
  sensors yet. Add `<sensor>` blocks to the MJCF (IMU: `gyro`,
  `accelerometer`, `framequat`; foot contact: `touch`) so controllers can
  react to the readings in `obs.sensors`.
- [ ] **RL policy controllers using ONNX.** Run a trained policy exported to
  ONNX as a robot's controller, in the browser and on the desktop. Its inputs
  come from `obs` (joint state, sensors, joystick) and its outputs are the
  actuator targets.

## Documentation

| Document | Contents |
| --- | --- |
| [docs/adding-a-robot.md](docs/adding-a-robot.md) | Step-by-step tutorial for adding a robot |
| [python/README.md](python/README.md) | Controller API: every `obs` field and module setting |
| [docs/converter.md](docs/converter.md) | The converter page: converting a robot to MJCF in the browser, its viewers, how it works |
| [docs/model-tools.md](docs/model-tools.md) | The command-line converters: CoppeliaSim, URDF, USD, mesh compression |
| [docs/usage.md](docs/usage.md) | Running in the browser and on the desktop, controls, deployment |
| [docs/architecture.md](docs/architecture.md) | Repository layout, stack and how the page works |
| [docs/python-js-bridge.md](docs/python-js-bridge.md) | How Python controllers drive the JavaScript/WASM MuJoCo |
| [docs/gecko.md](docs/gecko.md) | The Gecko model's conversion and gait |
| [docs/summon.md](docs/summon.md) | The Robot Summon page: odds, Robodex, variant links, how it works |
| [docs/zoo.md](docs/zoo.md) | The Robot Zoo page: every robot wandering one pen, and the brain that steers them, food and emoji |
| [docs/studio.md](docs/studio.md) | The Studio page (dev only): posed robots and full-size images for ads and posters |

## Citation and license

If you use this simulator or its robot models in your work, please cite this
repository. GitHub's **Cite this repository** button (from
[CITATION.cff](CITATION.cff)) gives the citation in APA and BibTeX:

```bibtex
@software{brain_web_mujoco,
  author  = {{BRAIN Lab, VISTEC}},
  title   = {{Brain Web MuJoCo: a browser-based MuJoCo simulator for legged robots}},
  year    = {2026},
  version = {1.4},
  url     = {https://github.com/VISTEC-IST-ROBOTICS/brain-web-mujoco}
}
```

If you use the Red Mirror model, please also cite its paper:
Chuthong, Büscher, Gorb and Manoonpong, "Insect-Inspired Resilient Machines",
*Advanced Intelligent Systems* 8(1), 2500270,
[doi:10.1002/aisy.202500270](https://doi.org/10.1002/aisy.202500270).

- **Code:** [MIT License](LICENSE)
- **Robot models, meshes and pictures:** [CC BY-NC 4.0](LICENSE-ASSETS.md) (non-commercial use only),
  © BRAIN Lab, VISTEC. Citing this repository is the credit we ask for.
- The BRAIN and VISTEC logos are not covered by either license.
