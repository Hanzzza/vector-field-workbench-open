# Vector Field Workbench 0.9.0

**English** · [简体中文](README.zh-CN.md)

**[Open workbench ↗](https://hanzzza.github.io/vector-field-workbench-open/#workbench)** · [Watch intro](https://hanzzza.github.io/vector-field-workbench-open/) · [Offline ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip) · [User guide](docs/guide.md)

**Turn equations into moving 2D and 3D fields.** Trace a particle, measure the flow through a loop, or direct a camera through a field. Run the experiments below in your browser, with all computation on your device.

<p>
<a href="https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_31UbY_aMAz-KyifDlFYKWM6Ie0nIN120r6wQ4oSA9blpUtSaIf477NTGJ3E7Uvr2I8fu87jnkVUB7DyB4SI3olVVYgjwqn2Ia29BrESOzRGFEI6tDJlzFnURjqKpdAA4b1pLJ120kQ6UqxDt79FlW9cEqtFWZaFiDWAFqv5jOwUJBqyC2F9z0tYWweIkTCcaHwg5xEDaozkMbg_pJ73Uoid8SfuxfZt7glFmEgFolht3goRpNPevuaKn-m7AuwggFPwgi0YAi3n5D1Bz0rsDmQgir20VubGjFfvoNdi5RpjCqEtUpfzL2zJlvKrImet2f18tTmwqKg_DS5i6r7fqv5lQcuR67CV90GjkwkiD0AGMlA6akN7RWPl2Z3FCz8StNznUzstZ8vxp2a7mD61k2wftwvOQGlAMSZDqYdvg7wuZ3QfYo905IHfC31QqRgNqMYPuTTs0CHfahwQNqOvo_grpBvxtpp022r80x3vgckg8JD6et0sFe9oPCwMDcrIwPe8eSNILYO0kEjSVJzOCVmeZ3GUpiGjHGj0qtl8seTP1zofCJWyZctXszn3oGl1RVV3aS8uxX-jpEVFDQXJTag2V1Jdfv323hJ69kyFYuoMDBRt_F5kFe_5VENQ9LlIEIIqyVDenTK_TqjTgRerWvKqqkNeHYu69khdPNqm7Hntia610NGIaI1uY0n0a-ColuGdZx_-1fLlD2hIb7Y-BAAA">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/dipole-still.svg">
  <img src="docs/images/dipole-flow.svg" width="100%" alt="Electric dipole with lights following field lines from the positive charge on the right toward the negative charge on the left.">
</picture>
</a>
</p>

**Electric dipole** · Follow the light from the positive charge on the right to the negative charge on the left. Motion shows direction and color shows strength. [Open light trails][trails] · [Switch to particles][dipole]

[Examples](#examples) · [First experiment](#first-experiment) · [Export studio](#export-studio) · [Feature guide](#feature-guide) · [Quick start](#quick-start)

## Examples

**Click a plot to open the editable scene.** The two views below show the same flow at t = 0. Can the water at the center of a vortex be still while a tiny paddle wheel there spins?

| [Speed · Arrow density][vortex] | [Curl · Heatmap][wave] |
| :---: | :---: |
| [![Arrows cluster between vortices and thin out at their centers.](docs/images/vortex-density.webp)][vortex] | [![Blue and orange cells rotate in opposite directions. Streamlines trace the flow.](docs/images/traveling-curl.webp)][wave] |
| Probe the center (0.5, 0.5). The speed is zero. Try the edge at (0.5, 0). | At the same center, the curl is **2π**. Press **Play** to watch the cells move to the right. |

**The wheel spins.** The water at its axle is still, but water on opposite sides of the wheel pushes the blades in opposite directions. The arrows show local speed. The heatmap shows how the flow turns.

In [Traveling vortices][wave], pause the timeline and seed a pathline in **Analysis**. A streamline shows the flow at one instant. A pathline follows a point as the field changes.

| [Helix · 3D particles][helix] | [Dipole · 3D slice][slice] |
| :---: | :---: |
| [![Particles rise in a helical flow around the vertical axis.](docs/images/spiral-particles.webp)][helix] | [![Luminous field lines curve between two charges in a sliced 3D dipole.](docs/images/dipole-slice.webp)][slice] |
| Drag to orbit. Look down the Z axis to see the circles hidden in the helix. | Reveal arrows on the slice, then open **2D map** to study the in-plane field. |

## First experiment

### Around the circle or across it?

Open either field below. Both have speed **1** everywhere on the unit circle. One moves along the rim, the other straight out through it. Compare the readings in **Analysis → Line integral**.

| Field | Circulation ↺ | Outward flux |
| --- | ---: | ---: |
| [Rotation (−y, x)][rotation] | **2π** | 0 |
| [Radial (x, y)][radial] | 0 | **2π** |

[![The rotation field with a counterclockwise unit circle. Analysis reports circulation 6.28318531, zero flux and a linear center at the origin.](docs/images/unit-circle-en.webp)][rotation]

Drag the rim to double the radius. **Why does 2π become 8π?** The circumference doubles and the speed on the new circle doubles too. Choose **Reverse** to change the sign, or [try a parametric ellipse](docs/guide.md#measure-a-path).

## Export studio

[**Watch the dipole camera move ↗**](https://raw.githubusercontent.com/Hanzzza/vector-field-workbench-open/main/docs/media/dipole-orbit.mp4) · MP4 · 4 s · 60 fps · 7.3 MiB

[Open the 3D dipole][studio], choose **Export → MP4 → Custom** and set the camera at a few points in time. Drag the diamonds to change when the camera arrives at each view. The workbench keeps your original viewing angle.

[![Export studio with a dipole preview, four camera keyframes and controls for a four-second H.264 video.](docs/images/camera-editor-en.webp)](docs/guide.md#make-a-video)

- **For a paper** · Export an editable SVG or a supersampled 4K PNG. SVG projects 3D geometry onto the page. PNG retains the shading and occlusion you see on screen.
- **For a presentation** · Hide axes and legends, loop a GIF or full-color APNG, or record silent MP4 and WebM video at up to 60 fps with a compatible browser. [Video guide](docs/guide.md#make-a-video)

## Feature guide

<details>
<summary><strong>Write an equation, define parameters and change coordinates</strong></summary>

- Start from one of 22 presets. Edit a formula visually or paste plain text or LaTeX. Enter components, one vector expression or a scalar potential to plot its gradient.
- Name intermediate expressions once and reuse them. Change a free parameter with a slider or add `t` to reveal the timeline.
- Work in Cartesian, polar, cylindrical or spherical coordinates. Curvilinear components use the local unit vectors. [Equation examples](docs/guide.md#equations)

</details>

<details>
<summary><strong>Read a field with arrows, streamlines, particles, light trails and scalar layers</strong></summary>

- Use grid arrows to compare directions. Choose adaptive, proportional, unit or logarithmic lengths. Switch to equal-length density arrows to encode strength by spacing.
- Place a streamline seed or fill the plot automatically. Line density varies with field strength. Counting lines does not measure flux.
- Compare [particles][dipole] with [light trails][trails]. Display particles can respawn and use compressed speeds. Use a pathline for motion in physical time.
- Overlay magnitude, divergence, scalar curl or potential as a heatmap or contours. Inspect undefined samples and adjust the color scale. [Reading the plot](docs/guide.md#see-direction-and-strength)

</details>

<details>
<summary><strong>Probe a point, integrate a path and classify equilibria</strong></summary>

- Hover or enter coordinates to read vector components, magnitude, divergence and curl. Copy the full-precision readings.
- Draw a circle, rectangle or segment, or enter a parametric curve. Move it and compare circulation, flux and length. Copy the results into a spreadsheet.
- Find isolated zeros in a 2D view and inspect the local linear classification, including sources, sinks, saddles and centers. Check for singularities before applying Green’s theorem. [Measurement guide](docs/guide.md#measure-a-path)

</details>

<details>
<summary><strong>Look inside a volume and play a changing field</strong></summary>

- Fade or peel back nearby layers to see the core. Double-click a compass axis to align with it and again to see the opposite side. Double-click the center to reset.
- Place a plane along X, Y or Z. Inspect the tangential components and the signed normal component with the probe. [3D controls](docs/guide.md#explore-a-volume)
- For density and streamline playback, workers prepare frames in parallel and cache them for scrubbing. Choose 12, 24, 30 or 60 fps. Large jobs may cache fewer frames over the same time interval. [Time and shortcuts](docs/guide.md#time-and-shortcuts)

</details>

<details>
<summary><strong>Present a scene, share a link or keep an offline copy</strong></summary>

Choose English or Chinese and a light, dark or paper theme. Use presentation mode to enlarge the plot. Press `?` for shortcuts. Share the equations and view by link, or export a scene as JSON to reopen it offline. To load a file, use **Analysis → Scene files & LaTeX → Import JSON**. [Scene files](docs/examples/) · [Sharing guide](docs/guide.md#save-and-share)

</details>

## Quick start

**Online** · [Open the workbench](https://hanzzza.github.io/vector-field-workbench-open/#workbench). In Edge or Chrome on Windows, you can install it from the address bar. Wait for **Offline ready** before disconnecting. 3D needs WebGL 2.

**Fully offline** · [Download the Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip), extract the entire folder and double-click **`open-workbench.html`**. No server or developer tools required. [All downloads and checksums](https://github.com/Hanzzza/vector-field-workbench-open/releases/tag/v0.9.0)

<details>
<summary>Installation, offline access and Windows troubleshooting</summary>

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

</details>

<details>
<summary>Developer commands and source builds</summary>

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

## How it works

The expression engine evaluates a restricted set of operations and uses automatic differentiation. Web Workers sample the field and prepare time sequences. Streamlines are integrated by arc length and pathlines by time. See the [numerical notes](docs/guide.md#numerical-notes) and the tests under `tests/` in the source package.

This release supports the Web app. The source includes Tauri configuration for developers. No native installer is supplied.

## Credits and license

Created by [Hanzzza](https://github.com/Hanzzza) with AI assistance in implementation, design iteration and testing. [Questions and contributions](CONTRIBUTING.md) are welcome in English or Chinese.

The original project is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`) and comes without warranty. See the [project notice](NOTICE) and [third-party notices](THIRD_PARTY_LICENSES.md). Download the corresponding source under **Source & license** in the compiled release. See the [release instructions](CONTRIBUTING.md#release) for packaging and verification.

[dipole]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_31U244aMQz9FZSnRQx0GEq1QuonIG27Ul_oIkWJAWtzmSaZYaaIf68dhkK1u31hnPjYPrGPOYmoDmDlDwgRvROrqhAtwrH2Ia29BrESOzRGFEI6tDJlzEnURjrypdAA4b1pLJ120kQ6kq9Ht796lW9cEqtFWZaFiDWApiKzx0KkINGI1bwQ1l_yEtbWAWIkDAcaH-iyxYAaozgXYmf8kcvbC7M9OQgYKWcUq81LIYJ02tvnXOQzPSXADgI4BU_YgSHQck63R8D9gTgJgw5koBR7aa3MXIxXr6DXYuUaYwqhLRKx-Re2ZEfxFM5Ra75-HGx2LCrip8FFTP33a9W_WdCyZ-iv8j5odDJB5DfLQAZKRzS0V9RJbtdJPPFPgo55PnTTcrYcf2q2i-lDN8l2u11wBEoDijEZShy-3cX1OaL_ENvSkXt8K_RBpWJ0l2r8bi4NO3TIg4x3CZvR11H8FdI18baa9Ntq_NO1N8fkzvFu6mHcrA7vqD2RUaCMDDznzQtBahmkhUQqpuJ0TsiKPIlWmoaM8k6Wg0zzYOk-j3V-0-acomXHo9mcLqBpNaCqm5oX5-K_XtKiIkJBMgnV5Uqqz5_f3tu8AlQopt7AnaKN34us4j2fagiKnosEIaiSDOV1KfPniDodyJpVS95OdcjbYlHXHonF2wUabp4viYZa6KhFtEbXtiT6N2CvluGVex_-1fL5DwDuPi4xBAAA
[helix]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_6VU3WrbMBR-laKrjWnBcerS-W4PUNa1sJvSgiYdJ4fKkpHkJF7Iu-8c2UkMC9vFCMQ-_9_5-XwQUW-gVT8gRPRO1LdSKKfsEDGK-iCi74MGUQvnHQgpNqCSqFPoQQrtXSJzPMkWtmBJ-iJFp0JCbYGkl9ejFFtv-xY4odpn5UG0SNU-l1K0ai_qktP1jnIvV0f5H9ZXKaJFPdXiJoRvGkK-VbYnbUFB3nBH64BGELYIYE44ffiJiUNhIJeXcrG8l59vF8tKlovijnInFdZAHi-FpF9uDWHX-ZAexqwNWit4htiqlCd6EJ1VNLy6UTbCZRbj0Mg2oFtfZjo2UhUENHYEjYQFdZiCQkvwF1XFHYypyb3tAsRIbhxrfSDlFqkz6pzANdbvGMG85VnHUgTljG-fc51bKhOggQBOwyPu8zKrJWl3gOsNwRIWHahAKdaqbRVBo617_Q7mQdSut1YKk3ezvOM3Xk5F4Rz1wOr76Z0Nq5LwGXAR0_B0qnrOgi1buMcVN-aDQacSn47QA-UwAbXiQRuvaZouL-2R_xLsGWnBNlQWNEtZSfW-zzzCVY8tiTzFs9uHQt4EeVMs7qqPVyMMNOiQFxJnYVddpzXw1ohOLkX2Am1V4PnzPt6pNV7hiILOwyfyo0Sz1Pu38tPwVl6t8DQfAUG-6sQrI1H1ybNIZFUtJGAmH0hOOFL1wpjzkU4nnHdcTPRbzi6Vov9J8NVfKbzKFNYEKCgGofe5kh7y45f37VgmpsHC7LSVUV3CLX-j6KbXrOqAPl00PMvKSOcC-WDbIj92aNImk6tiuupN5k6LpvNIQP6k06R5HhNdqICOBkW8Og0n0feUHYwK72L2Kfzm7HCi-ZlmX0PwuzjFHmeGkQnH32fzuQKgBQAA
[vortex]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_31UTW_bMAz9KwNPbeEGTrK0gW-77BagW4Fdgh4IiUmI6sOQlMRZkP8-0vHSDMt2sSXy8emZfPIRstmQxx-UMscAzaSCHdO-jaksoiVoYMXOQQUY2GPpMUdoHQbJrdBlkoLotv5jK8kDhzU0JW1la-I2FCGu67qC3BJZaMYVlITsoKlHs1kFPp6ZBezbRDkLSCtdTBLccWLLGU4VrFzcqwB_1mYpZC6HLwLOQpyhWb5VkDDY6F_7kz7LByVaUaJg6IU7cgKajSW6J15vRBg4DoRJKNboPfbiXDTvZBfQhK1zFVjP2ppaV9hB8_xU9VULDc-HtSamwjto-oqmqPrx6RL6_lvHhZe9Zoa-mxiT5YCFsnYCkywYgwiz0UiDtYtHeNFHoU6VZw53LT909w8mZl0d7hXN6MhovofJ-d-uah4HqBQN5f8o2tH5Ay6VdzeOqz7d4rtNaGnFgXXQ-Yr1JnQYr7ohBvnwrCgyDpPOdPkmkBYTeiriWyGTfWG14BF26LayqK98OPiyH6LE-xGOr8wo1dhp05fHM-hxMqAmF_tOp6fqv1nxnRFBCVXEzxi9EI8mk_HzfP50eQim6zWYg7zk3FwOjq4MjRbbwjuC3sVrDbWUjLSAnQazQcWLRX3dv_Zsy0akjKYzvaNm098Yz7aNLMr-vkRD5PVM9GF-DtI5tpduFfkt9FcM07uOJP1p3tMvQQ30SzoEAAA
[wave]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_6VVS2_bMAz-K4NObecasmwnTo67B-haYJeiBVSZSYTKkiEprwX57yMVt8mwtD0MBZqQIj9-fGbPglpCJ3-BD9pZNq0zJq00u6ADm-5ZcCuvgE2ZWnnDMrYEGdk0-hVkTDkb8Tm8yQbWYFCaZKyXPmplAKXHp0PG1s6sOiBAuU3KPes0RrsVGevklk0Fwa0sYhflIfuP16eMBaPVEIuSYG4-R-ZraVao5ejkWspo4XXLkFsAaN94Ov-iI7nCDk0ey7zMRF6XWZmPK0SO0i8A3x95hn8pMQ2b3vk4O2LOtaEqSas7GVM996w30uLbXJoAp0oMIj7utF2cSpryEJwjz9AjM0wK43qpDXLP65roH5HRuOs9hIBG5GmcR-VaY1qYNrZDL5ZxCIRM58ZtiM6QfQs26Lj7wc4KkDEvbeu6hxS3wrp6mIMHq-BOb4-9HTcZ28ARGkNYkB4hFrLrZKJqnHqFdsamdmVMxtrUqmJE36hXtciS14zUzfCdHkqBHAdS929RKeXJSIwmoiomTVMU9QgL0OqO7KgGqfXOt9rKSHPFFA4eBC0tkmqdwlLb1M87-hdhS6yDtle9vrna3vJ8dBOvr2-UC6TZXZOXlgYU2SVzZPXzzPd2MD1zHuA-cF6jSI15R7j6JHz27TP8ywFamGuraSTCWZSLpkPraW6cxcLQlLSgjPTUb-r_q7YtDdGRNI6ni2iHQGfQ22fxffcsLka4_4oCjQeKchUdiXgnZAcR6IjsUY76eCVOy_q-IMPCpHniw-YXf23JnLAQqBAcob48NOWnp6RMp0QhopfESG1TWLVLH7-d6zBQXtL9iDsDZ5slW9lHvQaW1mlBqh7wiGIdDSmDkmSPhDuePja6jUtCE-n4qmVa5E63vdNI5dJuJ83DEei0hdpi3fCovdUq4mVPuy79K1Xbn_ZqSJznYlxwPublpK5GTVWJaqgELV4tmpHgVTUux5wXNA24nZjZ7EPXFywe3ZJ_M5b-0s_Jsfp13hS8rkeiaspGjEUzcLig19aCp-AlL8dl1TRVUU-EqOrD4fAHHjaFDcwGAAA
[slice]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_6VUS2_bOBD-KwVPDSK7Iin5BfTQwwJ72GC7LdBLNgEYamwTpUgtRdmWA__3ztCKo22T9tCDLXKeH795PLJWb6FWXyC0xju2khnbedvVwFaPTB2gZavbR1YbVE1Exmp1YCv8at-5yFZcnrLf0N5lrLVGD7kM5mJHhgCU7VCWo4uv8MA2wVTshMYAFQFCvwpca2L_h1MPFiq2WivbQsY21j8o-5dxBFwuCnTy4cFEyuBD3Po_wWy2lH1aLuez-aIsC17MiqWYZaxrPjyDgB4z3_KplMui5DKf5zmXXGaT70VCZj-ISkQYVdgAZrrNs0k5FUu5LMulyNFSzucwQbfZdMbnRVEs87wQhRCcpHcIeWdg3yDcm_Pz18ZaRKScqVVMVXpkjVUOLs9-KtlwRWVv3IatYujgQrjIc6S0bYD44ggwKGOR5mlZEtPnyGhcNwHaFo3I0_qAwp3BCiA1GbNEnzxHRqRr6_cEZ1yo_9UpKFf5-nPKWWDxA6whgNPw0RzAolHJUbofqoLhHaiAITaqrlWCab3-CtUNW7nOWix86ic-oxM1VCmy5HVD4sVwJoUUp0ubfHrKeoliatIMHa-9D5VxKlLXMK0CHoxyCKPyGol1qX8-0l-EA-F8e5ggb1fvuns5eXu4TufdvSQPoyxoskmmiOGfkV-fPPpXbXd4JcafE72SKXszCpW9OabLkS5XLwauYG2coRq3o-jd-_a_EJ9y3IvrHn_He3H1r9s9qa6_U70Yfqg_NY93yBe1SgXaqkCFp0b4NEo7QvtiNCo5XlUXPV0bFVQNEVcUxsB7NOf19LwnLg0_DEDqkXxYOXzU9ej9y6Umf7q2ZFpbGgEFRSD0IWXSffocva_PadrYWxiNhqpUE80OWJqJDYkaCBq5MpaErVZkjw1f5-mzN1Xc0qISJc2-3qZJrE3VeINAXhrOJPl8DoQkblBkHLKEQzmsgojLnpSVCl9ZYjYabaH929n-wt5lRj-E4PftID-NFOldieMpL-bzWc4XgkvJizTNZ8Zm5XTJhRCLnHbfosBsHmcRKbh51fMBOabNMabmdPoGQq0qAqUGAAA
[rotation]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_31UTW8aMRD9K5VPibRB-8GyC8fekdJG6iXKwbEHGMUfW9u7QBH_vWPvBlBEKySwx29mnt88c2Je7EDzX-A8WsNWZcY0cN87YKsT-0Aj2YoJdEIBy5iDgYB0tOHKQ8Y4W73mWf6WsXdaFWl1iAnWP_hHSjjSxqMZNz5wF9gqzxjEsotZ2VZFW1d5UzTLul2c6eB3jwrfHVLl4HpqMSDsO-vC2krqyzaoFJXiBjUPifGJdYqbK6fBql5ft3R4RLP9LCdsb4hDmedEw3cARKTIWHAcFVGb1TUJYMfKBNadA-8JFDOVdRQc0KFETxGF212YGhH3jbL7SEePTCUYj-H4PV6c2ngSiNRx3EirX1LfeRkV3YADI-AZD6AItGzajO1hLE0tDHBHJbZca56oKis-QK7ZyvRKZUxqJKrFIq44aV-XWcpax3A7reNBVRLHidTPz64Uns0L-pT1omnni3lFHSTqCJvsIKx1Eg0P4KMkNELwyA1xklaQ0lHOE3uOXwEOkfTTMR4iVyDiNkWp948byOEuYqBt1PgCe3g6Zt8Oj3fBEjZoME7K32TchU4TieO0hgjH4UkQirs4htc3gnTccQ2B3E3FaB9QpxcwcNVD8uzFSJOxku4UT6oXN26ibH6IYr2eRtBTOaHKi_-q6pz995SsIoiQ45GEOKRO4ph-_lirxzY-HBXcWI5L3gUc0kvlZhtDHThBN8b0fL3gEU8j1nn62aMMO1rNyjq-KbFLDtcoO4tE5J7pU-RlLHS1JxoSCuVFnEB_Kqk9JwJxBO7quOne-WxRN3nZLJdNlbd10SwmHb46MicXd5ZsSzdb_yvznZSLb-z2wufzX22k2tDfBAAA
[radial]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_31UTY_aMBD9K5VPu1KK8kFI4Ng70rYr9YL24LUHGK0_UtsJpIj_3rHJAqpohQT2-M3M85tnTsyLPWj-E5xHa9iqzJgG7nsHbHViH2gkWzGBTihgGXMwEJCOtlx5yBhnq02e5W8Ze6dVkVbHmGD9k3-mhJE2Hs1l4wN3ga3yjEEsu5iVbVW0dZU3RbOs28WZDn71qPDdIVUOrqcWA8Khsy6sraS-bItKUSluUPOQGJ9Yp7i5cRqs6vVtS4cjmt1nOWF7QxzKPCcavgMgIkXGguOoiNqsrkkAe6lMYN058J5AMVNZR8EBHUr0FFG424epEXHfKnuIdPSFqQTjMYzf4sWpjSeBSB3HjbT6NfWdl1HRLTgwAl7wCIpAy6bN2AEupamFAe6oxI5rzRNVZcUHyDVbmV6pjEmNRLVYxBUn7esyS1nrGG6ndTyoSuI4kfrx2ZXCs3lBn7JeNO18Ma-og0QdYZMdhLVOouEBfJSERggeuSFO0gpSOsp5Yi_xK8Axkj7GM-QKRNylILX-focYHyIG2kaJr7CnY_ZlfH6IlbBFg3FO_i7hIXSaRxymNUQ3jk6CUNzFIWzeCNJxxzUE8jYVo31Anfw_cNVDcuzVRpOtkuoUT5oXd16ibH6MUm1OF9DXckKVV_dV1Tn77ykZRRAhxyMJcUydxJh-flurL218GBXcGY5L3gUc0jvlZhdDHThBN8b0eL3gEU8D1nn6OaAMe1rNyjq-KLFP_tYoO4tE5JHlU-T1UuhmTjQkFMqrOIH-UlJ7TgTiCNzNb9O989mibvKyWS6bKm_rollMOvztx5w83FkyLd1s_a_Md1IuvrD7C5_PfwDJlfWT3QQAAA
[studio]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_6VUS2_bOBD-KwVPDSJ7RVLyC-ghhwX20GC7LdBLtgEYamwTpUiVomzLgf97Z2jF1TZJ99CDLXKeH795PLJWb6FWnyG0xju2khnbedvVwFaPTB2gZau7R1YbVE1Exmp1YCv8at-5yFZcnrLf0H7JWGuNHnIZzMX8es0QgrIdSnN08hUe2CaYip3QHKAiSOhZgWtN7P906sFCxVZrZVvI2Mb6B2XfG0fQ5aJAJx8eTKQcPsSt_wvMZkv5p-VyPpsvyrLgxaxYilnGuubmDOOIIKDHzHcTPpVyWZRc5vM855LL7JlIyOyZqESIUYUNYKq7PJuUU7GUy7Jcihwt5XwOE3SbTWd8XhTFMs8LUQjBSfoFMe8M7BvEe3t-_9pYi5CUM7WKqVCPrLHKweXdT1UbrqjsjduwVQwdXDgXeY6ctg0QYRwBBmUs8jwtS6L6HBmN6yZA26IReVofULgzWALkJmOW-JPnyIh0bf2e4Iwr9Z9CBeUqX39KOQusf4A1BHAaPpgDWDQqOUr3Q1kwvAMVMMRG1bVKMK3XX6G6ZSvXWYuVTy3FZ3SinipFlrxuSbwYzqSQ4nTpk49PWS9RTE2aoem196EyTkVqG6ZVwINRDmFUXiOxLjXQB_qLcCCcbw8T5O3qj-5eTt4ertN5dy_JwygLmmySKWL4Z-TXJ4_-VdsdXonxH4leyZS9GYXK3hzT5UiXqxcDV7A2zlCN21H07l37LcSnHPfiusff8V5c_et2T6rrn1Qvhh_qT83jHfJFrVKBtipQ4akRPo7SjtC-GI1KjlfVRU_XRgVVQ8QthTHwHs15Q_1YFJeGHwYg9Ug-bB0-6nr0_t-9Jn-5uWTaXBoBBUUg9CFl0n36HL2vz2na2FsYjYaqVBPNDliaiQ2JGggauTKWhK1WZI8NX-fpszdV3NKmEiXNvt6mSaxN1XiDQF4aziT5dA6EJG5QZByyhEM5rIKI-56UlQpfWWI2Gm2h_dvZ_sLeZUZvQvD7dpCfRor0rsTxlBfz-SznC8Gl5EWa5jNjs3K65EKIRU67b1FgNo-ziBTcvur5gBzT5hhTczp9B-ff5iOoBgAA
[trails]: https://hanzzza.github.io/vector-field-workbench-open/?lang=en#scene=H4sIAAAAAAAC_31UbY_aMAz-KyifDlFYKWM6Ie0nIN120r6wQ4oSA9blpUtSaIf477NTGJ3E7Uvr2I8fu87jnkVUB7DyB4SI3olVVYgjwqn2Ia29BrESOzRGFEI6tDJlzFnURjqKpdAA4b1pLJ120kQ6UqxDt79FlW9cEqtFWZaFiDWAFqv5jOwUJBqyC2F9z0tYWweIkTCcaHwg5xEDaozkMbg_pJ73Uoid8SfuxfZt7glFmEgFolht3goRpNPevuaKn-m7AuwggFPwgi0YAi3n5D1Bz0rsDmQgir20VubGjFfvoNdi5RpjCqEtUpfzL2zJlvKrImet2f18tTmwqKg_DS5i6r7fqv5lQcuR67CV90GjkwkiD0AGMlA6akN7RWPl2Z3FCz8StNznUzstZ8vxp2a7mD61k2wftwvOQGlAMSZDqYdvg7wuZ3QfYo905IHfC31QqRgNqMYPuTTs0CHfahwQNqOvo_grpBvxtpp022r80x3vgckg8JD6et0sFe9oPCwMDcrIwPe8eSNILYO0kEjSVJzOCVmeZ3GUpiGjHGj0qtl8seTP1zofCJWyZctXszn3oGl1RVV3aS8uxX-jpEVFDQXJTag2V1Jdfv323hJ69kyFYuoMDBRt_F5kFe_5VENQ9LlIEIIqyVDenTK_TqjTgRerWvKqqkNeHYu69khdPNqm7Hntia610NGIaI1uY0n0a-ColuGdZx_-1fLlD2hIb7Y-BAAA

[Back to top](#vector-field-workbench-090) · [简体中文](README.zh-CN.md)
