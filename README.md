# Vector Field Workbench 0.8.0

**English** · [简体中文](README.zh-CN.md)

**What does a vector field look like in motion?** Enter an equation, follow the flow in 2D or 3D, then click a point to measure the field strength, divergence and curl. Everything runs locally in your browser.

[Quick start](#quick-start) · [Examples](#examples) · [First experiment](#first-experiment) · [Contribute](CONTRIBUTING.md) · [GPLv3](LICENSE)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/dipole-still.svg">
  <img src="docs/images/dipole-flow.svg" width="100%" alt="Electric dipole with lights following field lines from the positive charge on the right toward the negative charge on the left.">
</picture>

**Electric dipole** · The lights show direction along the field lines. Color encodes field strength. [View the particles](docs/images/dipole-particles.png) · [Open the scene](docs/examples/dipole-particles.json)

## Examples

| Periodic vortices · Variable-density arrows | Helical flow · 3D particles |
| :---: | :---: |
| [![Arrows crowd together where the flow is strongest.](docs/images/vortex-density.png)](docs/images/vortex-density.png) | [![Particles spiral upward around the vertical axis.](docs/images/spiral-particles.png)](docs/images/spiral-particles.png) |
| [Open the vortex scene](docs/examples/vortex-density.json) | [Open the helix scene](docs/examples/spiral-particles.json) |

Save a scene as raw JSON, or use the examples in `docs/examples/` in the Web package. Choose **Analysis → Scene files & LaTeX → Import JSON**. Try changing one component of the equation and watch how the flow responds.

## Quick start

**Run the Web package.** Download `vector-field-workbench-web-0.8.0.zip` from GitHub Releases. Extract it, open a terminal in the folder containing `dist` and start a local server with Python 3.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

On Windows use `py` in place of `python3`. [Open the workbench](http://127.0.0.1:8080/#workbench) in a browser with WebGL 2 for 3D. Once **Offline ready** appears, you can stop the server and reopen the same address in that browser.

**Run from source.** With Node.js 22.12+ and npm installed, run these commands in the directory containing `package.json`.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Choose **Skip intro** and **Open workbench**. Use the top bar to switch languages. To preview a production build, run `npm run build` and then `npm run preview`.

## First experiment

In the rotation field **F(x, y) = (−y, x)**, probe **(1, 0)** and **(2, 0)**. Both vectors point up, but the second is twice as long. The divergence stays at **0** and the scalar curl stays at **2**. Switch to **Streamlines** to see the concentric circles. Each vector is tangent to the circle through its point.

## What you can explore

- **Direction and strength.** Switch between a grid, variable-density arrows, streamlines, particles and trails. Rotate a 3D field or inspect a slice.
- **Time.** Streamlines hold time fixed. Seed a pathline to follow a point through a changing field. Display particles can respawn and use compressed speeds.
- **Equations.** Enter components or a scalar potential in plain text or LaTeX. Probe individual points and inspect undefined samples.
- **Export and sharing.** Save an editable scene as JSON, export PNG or SVG, or make a GIF or APNG. Scene links include equations and parameters. Review them before sharing and use a host your recipient can reach.

## How it works

The expression engine evaluates a restricted set of operations and uses automatic differentiation. Web Workers sample the field and prepare time sequences. Streamlines are integrated by arc length and pathlines by time. See the [numerical notes in Chinese](docs/guide.zh-CN.md#数值与复现) and the tests under `tests/` in the source package.

This release supports the Web app. The source includes Tauri configuration for developers. No native installer is supplied.

## Credits and license

Created by [Hanzzza](https://github.com/Hanzzza) with AI assistance in implementation, design iteration and testing. [Questions and contributions](CONTRIBUTING.md) are welcome in English or Chinese.

The original project is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`) and comes without warranty. See the [project notice](NOTICE) and [third-party notices](THIRD_PARTY_LICENSES.md). Download the corresponding source under **Source & license** in the compiled release. See the [release instructions](CONTRIBUTING.md#release) for packaging and verification.

[Back to top](#vector-field-workbench-080) · [简体中文](README.zh-CN.md)
