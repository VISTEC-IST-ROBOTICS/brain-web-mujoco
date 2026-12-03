# MuJoCo Web Simulator

https://vistec-ist-robotics.github.io/brain-web-mujoco/

A browser-based MuJoCo simulator for legged robots. MuJoCo compiled to
WebAssembly runs the physics entirely client-side and Three.js renders it,
so there is no backend: the site is static files.

Robot controllers are written in **Python**. The page runs them in the
browser with [Pyodide](https://pyodide.org), and the same file runs on the
desktop with native MuJoCo for debugging. Adding a robot needs no
JavaScript: **one MJCF model plus one Python file**.

Besides a page per robot, the site has two pages for all the robots at
once: the **Robot Zoo**, where they walk around one pen together, and
**Robot Summon**, where you open boxes to collect them in colour variants.

![The robot menu](docs/images/menu.jpg)

| Robot Zoo | Robot Summon |
| --- | --- |
| ![The robots walking around the Robot Zoo](docs/images/zoo.gif) | ![Four Legendary robots summoned at once](docs/images/summon.gif) |
| Every robot walking around one pen on its own ([more](#robot-zoo)) | Open boxes to collect the robots in colour variants ([more](#robot-summon)) |

## Robots

| Gecko | MORF | Red Mirror | MILLIS |
| --- | --- | --- | --- |
| ![Gecko walking in the web page](docs/images/gecko.jpg) | ![MORF walking in the web page](docs/images/morf.jpg) | ![Red Mirror walking in the web page](docs/images/red_mirror.jpg) | ![MILLIS on its menu card](public/assets/thumbs/millis8seg.png) |

| Robot | Link | Brought in from |
| --- | --- | --- |
| Gecko, a quadruped with a bending spine | `?robot=gecko` | Isaac Sim USD |
| MORF hexapod | `?robot=morf` | CoppeliaSim scene |
| Red Mirror, a stick-insect hexapod | `?robot=red_mirror` | CoppeliaSim scene |
| MILLIS, an eight-segment millipede | `?robot=millis8seg` | The MILLIS project (model and ROS 2 controller) |
| Unitree B1 quadruped (hidden, work in progress) | `?robot=b1` | URDF |

Each can be driven with the keyboard, a gamepad or a touch joystick, or
left to walk on its own in Watch mode.

## Robot Zoo

`zoo.html` (the **Robot Zoo** card on the menu) puts every robot in one
fenced pen, walking around on its own. Each robot runs its full simulation
and Python controller, as on its own page. A small "brain" stands in for
the joystick: it walks the robot to random spots, rests now and then, and
steers it around the others and away from the fence. You can orbit and
zoom the view, put everyone back with **Reset**, and click a robot's name
tag to open its page. New robots join the zoo automatically once they're on
the menu. The zoo also runs on phones, with a lighter rendering mode.
See [docs/zoo.md](docs/zoo.md).

## Robot Summon

`summon.html` (the **Robot Summon** card) is a gacha-style collection game:
open a box to get a random robot in one of 16 colour variants across four
tiers, from Common to Legendary, with a pity counter. Catches fill the
**Robodex**, saved in the browser. You can save a screenshot card of a
catch, or **take it for a walk** to open it in the simulator in that colour
(`?robot=<name>&variant=<id>`, a link you can share). See
[docs/summon.md](docs/summon.md).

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
| [docs/zoo.md](docs/zoo.md) | The Robot Zoo page: every robot wandering one pen, and the brain that steers them |
