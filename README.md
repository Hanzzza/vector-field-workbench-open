# Vector Field Workbench 0.9.0

**English** · [简体中文](README.zh-CN.md)

**[Try it online](https://hanzzza.github.io/vector-field-workbench-open/)　·　[Open the workbench directly](https://hanzzza.github.io/vector-field-workbench-open/#workbench)**

**Windows 10/11** · In Edge or Chrome, click **Install app** in the address bar and choose a desktop shortcut if offered. Open the workbench and wait for **Offline ready** before disconnecting. No ZIP, commands, Python or Node.js required.

**Fully offline** · [Get the Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip), extract it and double-click **`open-workbench.html`**. No installation, server or port required.

**What does a vector field look like in motion?** Enter an equation, follow the flow in 2D or 3D, then click a point to measure the field strength, divergence and curl. Everything runs locally in your browser.

[Quick start](#quick-start) · [User guide](docs/guide.md) · [Examples](#examples) · [First experiment](#first-experiment) · [Contribute](CONTRIBUTING.md) · [GPLv3](LICENSE)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/dipole-still.svg">
  <img src="docs/images/dipole-flow.svg" width="100%" alt="Electric dipole with lights following field lines from the positive charge on the right toward the negative charge on the left.">
</picture>

**Electric dipole** · The lights show direction along the field lines. Color encodes field strength. [View the particles](docs/images/dipole-particles.webp) · [Open the scene](docs/examples/dipole-particles.json)

## Examples

| Periodic vortices · Variable-density arrows | Helical flow · 3D particles |
| :---: | :---: |
| [![Arrows crowd together where the flow is strongest.](docs/images/vortex-density.webp)](docs/images/vortex-density.webp) | [![Particles spiral upward around the vertical axis.](docs/images/spiral-particles.webp)](docs/images/spiral-particles.webp) |
| [Open the vortex scene](docs/examples/vortex-density.json) | [Open the helix scene](docs/examples/spiral-particles.json) |

Save a scene as raw JSON, or use the examples in `docs/examples/` in the Web package. Choose **Analysis → Scene files & LaTeX → Import JSON**. Try changing one component of the equation and watch how the flow responds.

## Quick start

### 1. Open online or install once

Use the [direct link](https://hanzzza.github.io/vector-field-workbench-open/#workbench) to skip the intro. Switch languages in the top bar. If the installation icon is missing, check the Apps menu in [Edge](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/ux) or **Cast, save, and share** in [Chrome](https://support.google.com/chrome/answer/9658361?hl=en). You can pin the installed app from Start. A bookmark in the same browser profile works offline too. On narrow screens, hover over the status dot. Clearing site data requires a new online visit. 3D requires WebGL 2.

### 2. Open the offline copy

Transfer the [Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip), choose **Extract All**, then double-click **`open-workbench.html`** in the top folder. It opens directly in the workbench, even without internet. Use a recent Edge or Chrome. The file copy stays on this version. Save your scene as JSON before upgrading and keep the folder together for access to source and license files.

| If you see… | Try this |
| --- | --- |
| No offline entry | Choose the ZIP with `-web-` in its name. The site package is for hosting. The source archives are for development. |
| Code instead of the app | Extract first, then right-click the HTML file and choose **Open with → Edge** or **Chrome**. |
| Local HTML is restricted | On Windows, double-click `start-windows.bat`. It chooses a free port. Keep the window open while working. |
| Cannot find `dist` | Extract the entire Web ZIP and keep the two launchers together with `dist`. |
| SmartScreen or PowerShell blocks the launcher | Keep system protections enabled. Use the web installation or ask your administrator to verify the official ZIP and checksum. |
| Port busy, or `py` or `python3` missing | Open `open-workbench.html`. It needs neither a port nor Python. |

<details>
<summary>3. Optional developer commands and source builds</summary>

In Explorer, go to the folder containing `dist`. Type `cmd` in the address bar and press Enter, or right-click **Open in Terminal**. Pick one command.

| Environment | Command |
| --- | --- |
| Windows PowerShell | `.\start-windows.bat` |
| Windows with Python 3 | `py -m http.server 0 --bind 127.0.0.1 --directory dist` |
| macOS / Linux with Python 3 | `python3 -m http.server 0 --bind 127.0.0.1 --directory dist` |
| Node.js 22.12+ with npm (first use may download Vite) | `npx vite@7.3.8 preview --host 127.0.0.1 --port 0` |

Port `0` requests an available port. Copy the actual URL printed by the terminal. It may change between sessions. Press Ctrl+C to stop the server.

**Run from source.** With Node.js 22.12+ and npm installed, run these commands in the directory containing `package.json`.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Choose **Skip intro** and **Open workbench**. Use the top bar to switch languages. To preview a production build, run `npm run build` and then `npm run preview`.

</details>

## First experiment

In the rotation field **F(x, y) = (−y, x)**, probe **(1, 0)** and **(2, 0)**. Both vectors point up, but the second is twice as long. The divergence stays at **0** and the scalar curl stays at **2**. Switch to **Streamlines** to see the concentric circles. Each vector is tangent to the circle through its point.

**Measure it.** In **Analysis → Line integral**, choose a circle centered at the origin with radius 1. The counterclockwise circulation is **2π** and the outward flux is **0**. Double the radius and the circulation quadruples. Switch on **Equilibria** to inspect the center.

## What you can explore

- **Direction and strength.** Switch between a grid, variable-density arrows, streamlines, particles and trails. Rotate a 3D field or inspect a slice. Double-click an axis in the lower right to align the view, then double-click again to flip it. Double-click the center to return to the isometric view.
- **Slices.** **3D plane** toggles a plane in the volume. In light trails, the plane starts as an outline. Use the badge on the plot to show slice arrows or remove the plane. **2D map** opens a separate flat view.
- **Time.** Play a changing field at 12, 24, 30 or 60 fps in the precomputed modes. Streamlines hold time fixed. Seed a pathline to follow a point through a changing field. Display particles can respawn and use compressed speeds.
- **Equations.** Double-click any component, definition or potential to edit the math. On touchscreens, tap once. On a keyboard, press Enter. Renaming a definition updates its references together. Choose **Source** to paste plain text, LaTeX or several definitions at once. Probe individual points and inspect undefined samples.
- **Measurements.** Draw circles, rectangles and segments on the plot or enter a parametric path. Reverse it to see both signed integrals change sign. Press `/` for shortcuts.
- **Export.** Open **Export studio** for PNG, SVG, GIF, APNG and silent MP4 or WebM. Extend open field lines for a still, or [direct a 3D camera move](docs/guide.md#make-a-video) with editable keyframes. Video encoding depends on browser support.
- **Sharing.** Save an editable scene as JSON. Scene links include equations and parameters. Review them before sharing and use a host your recipient can reach.

## How it works

The expression engine evaluates a restricted set of operations and uses automatic differentiation. Web Workers sample the field and prepare time sequences. Streamlines are integrated by arc length and pathlines by time. See the [numerical notes](docs/guide.md#numerical-notes) and the tests under `tests/` in the source package.

This release supports the Web app. The source includes Tauri configuration for developers. No native installer is supplied.

## Credits and license

Created by [Hanzzza](https://github.com/Hanzzza) with AI assistance in implementation, design iteration and testing. [Questions and contributions](CONTRIBUTING.md) are welcome in English or Chinese.

The original project is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`) and comes without warranty. See the [project notice](NOTICE) and [third-party notices](THIRD_PARTY_LICENSES.md). Download the corresponding source under **Source & license** in the compiled release. See the [release instructions](CONTRIBUTING.md#release) for packaging and verification.

[Back to top](#vector-field-workbench-090) · [简体中文](README.zh-CN.md)
