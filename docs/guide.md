# Vector Field Workbench user guide

[简体中文](guide.zh-CN.md) · [Project overview](../README.md) · [Open the workbench](https://hanzzza.github.io/vector-field-workbench-open/#workbench)

[First experiment](#first-experiment) · [Equations](#equations) · [Measurements](#measure-a-path) · [3D](#explore-a-volume) · [Video](#make-a-video) · [Numerics](#numerical-notes)

## Start online or offline

Use **Scroll to explore** on the [home page](https://hanzzza.github.io/vector-field-workbench-open/) to try a live field. Drag the probe, choose a display mode, then open that point in the workbench. The intro can be skipped with Esc. If the browser blocks audio, replay with sound. Click the title to return home. The language button switches between English and Simplified Chinese on both screens.

- **Install once.** Open the site in Edge or Chrome, choose Install app and wait for **Offline ready**. If an update is ready, save a JSON copy of anything important, then use **Update now**. The current tab restores the draft, accepted field and camera.
- **Take a copy with you.** On a connected computer download the [Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip), transfer and extract it. Double-click **open-workbench.html**. It includes the fonts, workers and rendering code. It needs no service or port. WebGL 2 is needed for the full 3D view. This copy does not auto-update.
- **If a managed browser restricts local files**, Windows users can double-click **start-windows.bat**. It serves only on loopback, with an OS-assigned port if the preferred one is busy. Leave its window open until finished. Keep system protections on. See [Quick start](../README.md#quick-start) for troubleshooting, other platforms and optional commands.

## First experiment

1. Select **Rotation**, with `P = -y` and `Q = x`. Probe (1, 0), then (2, 0). The vectors are (0, 1) and (0, 2). The scalar curl is 2 at both points and the divergence is zero. Click a point to lock it, copy full-precision values or return to hover.
2. Choose **Streamlines**. Each trajectory is tangent to a circle about the origin. Turn on **Analysis → Line integral**. Enter center (0, 0) and radius 1. Compare the circulation with the area of the disk times its curl.
3. Select **Helical flow** and drag to rotate. Double-click the X, Y or Z ball in the lower-right compass, then double-click again for the opposite side. Double-click the center to go back to an isometric view.

## Equations

Choose vector components, a single vector expression or a scalar potential. A potential draws its gradient. In auto mode, a third component or a reachable use of z activates 3D. An empty R in explicit 3D means zero. Polar, cylindrical and spherical inputs use physical unit-vector components. The workbench evaluates in the selected basis and plots in Cartesian space.

Double-click a formula card, press Enter on the focused card or tap it on a touchscreen. Edit visually, or choose **Source** to type plain math or LaTeX. The source editor recognizes the syntax. Definitions can refer to later rows. Rename a definition to update its references together. Paste multiple definitions in the definition source editor. A syntax error retains the draft and highlights its location. The plot and probe keep the last accepted field. Expand the formula above the plot to inspect the accepted definitions. The arrows at the top of the sidebar collapse it or open a wider focus view.

Try `r = sqrt(x^2+y^2)`, `P = -y/r`, `Q = x/r`. Probe (3, 4) for (−0.8, 0.6), then check the origin for division by zero. Use radians for angles. Both `log` and `ln` use base e. Use `log10` for base 10. A free single-letter parameter creates a slider. Declare longer names explicitly. Edit range, step or value in the expression panel.

## See direction and strength

- **Grid.** Adaptive lengths use the 5th and 95th percentiles of positive magnitudes. At the default scale, the longest arrow uses 82% of the shortest cell spacing. Adaptive and true lengths are capped at 85%. Unit and logarithmic lengths are available. Adjust the grid with the density slider or set each axis separately.
- **Density.** Short equal arrows pack more tightly where the field is strong. The reference strength and minimum spacing limit crowding. Adjust overall density or expand the spacing controls.
- **Streamlines.** Each curve holds field time fixed. The three legend samples refer to 5%, 50% and 100% of the reference magnitude. A line does not represent a fixed amount of flux. To trace a particular streamline, switch to the arrow grid, enable seed placement and click the plot. Seeds remember position and time.
- **Particles.** Each step uses the field at the particle. Compressed speed and respawning help explain motion. For a physical pathline, set a seed and initial time in Analysis. The pathline example follows (t, t²/2), reaching (1.8, 1.62) at 1.8 s.
- **Trails.** Moving lights show direction along field lines. Their speed and glow are illustrative. Read field strength from the legend or probe. Nearby strand cores can obscure those behind them. Use the depth controls to look into the volume.

In 2D, drag to pan, scroll about the pointer and double-click to reset. A margin of about 30% on each side lets you move without immediately resampling. Matching portions of accepted trajectories can be reused. The plot retains real geometry while the worker finishes filling the entering edges. For a fixed sample area, change the viewport setting or enter explicit axis bounds.

**Analysis** can show a heatmap or contours of magnitude, divergence, scalar curl or potential. With magnitude as the background, the high-contrast outline keeps streamlines visible. Changing these layers preserves the vector geometry on a stationary plot. The probe displays five significant figures. Hover for additional precision. Probe decorations and the 3D compass are interaction aids and stay out of the exported figure.

## Measure a path

Open a 2D scene and turn on **Analysis → Line integral**. Choose a circle, rectangle or segment. Click **Draw on plot** and drag from center to rim, from one corner to its opposite or from start to end. Esc cancels drawing. Drag a grip to reshape the path or drag the curve to translate it. You can also enter exact coordinates. **Fit to view** places a fresh shape in the current window.

- Circulation integrates **P dx + Q dy**. Flux integrates **P dy − Q dx** using the right normal. The right side is outward on a counterclockwise loop. The short arrow shows this normal. **Reverse** negates both signed integrals.
- **Parametric curve** accepts x(s), y(s), start and end values. You can use t and active field parameters. Local s takes precedence over a parameter named s. For the rotation field, use `2 cos(s)` and `sin(s)` over 0 to 2π. Circulation is 4π and flux is 0. With the field (x, y), the same ellipse gives circulation 0 and flux 4π.
- Use the copy icon beside the path length to paste the field time, length, circulation and flux into a spreadsheet at full precision. If clipboard access is unavailable, copy the selected table manually.
- A singular sample, undefined tangent or failure to converge produces a diagnostic. Finite sampling cannot exclude every singularity. Check the whole enclosed region for holes or poles before applying Green’s theorem.

Enable **Equilibria** to search the view for isolated zeros. Click a result to inspect it with the probe. The Jacobian’s trace, determinant and discriminant separate sources, sinks, spiral points and saddles. Pure imaginary eigenvalues give a *linear center*. The nonlinear system may behave differently. The bounded search shows up to 64 results and can miss degenerate, non-isolated or unresolved zeros.

## Explore a volume

Drag to orbit, right-drag to pan and use the wheel to zoom. XY, XZ and YZ are orthographic views. Click an arrow to inspect its sample. With a slice active, the probe uses the ray’s intersection with the plane.

**3D plane** adds or removes a plane in the volume. Trails initially show its outline. The slice badge lets you show the tangential vectors or remove the plane. **2D map** opens the flat projection. Check the probe for the tangential components and the signed component along the positive normal axis.

Line counts adapt to grid resolution and volume proportions. Use the **Line density** or **Trail density** slider for finer control. In a symmetric field the sampler proposes related seeds together and integrates each using the actual equation. Pure flow displays omit the grid's zero-vector markers. You can opt into reference arrows. Perspective particle tails retain up to 12 positions, with depth measured separately for each particle.

## Time and shortcuts

The variable t reveals the timeline. Set its interval within 0–10 s in the expression panel. Play, pause, reset, scrub or change speed. Field time and animated particles can run independently. Try **Traveling vortices** to see a flow move through the view.

Density and streamline modes prepare frames in parallel on first play. Choose 12, 24, 30 or 60 fps. Ten seconds at 60 fps requests 600 frames. Hardware determines display cadence. The bounded cache may reduce frame count on large tasks. It retains the interval endpoints and individual frame quality. Cancel during preparation or clear the cache from the timeline. Scrubbing a cached field selects the nearest frame for the plot, probe and export.

| Key | Action |
| --- | --- |
| R | Reset the view |
| Space | Play or pause trails, particles or the field timeline |
| Esc | End drawing or seeding, dismiss a layer or leave focus mode |
| / or ? | Show or hide keyboard help |

Typing in an editor, input or menu keeps its normal shortcuts. Use the presentation control for a larger plot and Esc to return.

## Export an image

The header and the Analysis panel lead to **Export studio**. Width and height follow the plot by default. Unlock the chain to set them independently, or choose **4K UHD**. A different aspect ratio fits the view with margins.

- **PNG** preserves shading and occlusion. Optional supersampling sharpens thin strokes. Use **Artwork only** to hide guides and legends.
- **SVG** stores editable vector paths and text. In 3D this is a projected technical drawing. In 2D, light trails can loop when viewed in a browser.
- For open paths in a still, **Extend field lines** reintegrates from the existing seeds in a larger region. It keeps the original framing and stops at singularities, closed orbits and numerical limits. It does not modify your scene. A fully closed periodic tile needs no extension.

## Make a video

MP4 uses H.264. WebM uses VP8 or VP9. Both produce silent files and need a supported WebCodecs encoder. Choose 2, 4, 6, 10 or 15 seconds, up to 60 fps. Video dimensions must be even. If an encoder cannot handle your settings, try 960 px at 24 fps or another format.

1. For 2D, start particles, trails or the timeline. A stationary 3D scene can use **Orbit**, **Dolly** or **Custom**. For an animated 3D field you can also use a fixed camera.
2. Choose **Custom**, scrub to a time and press **+** to insert a keyframe. At an existing key, the next interval is normally split in half. Keep 2–8 keys. Select one, drag the preview to rotate, Shift-drag to pan and adjust the zoom, angles and position with the sliders.
3. Drag the interior diamonds along the ruler or adjust **Time**. The first and last keys stay at the endpoints. Preview and export. Cancel discards partial output. The camera path lives in this dialog and leaves the workbench camera unchanged.

GIF is limited to 256 colors. APNG preserves full color and fine lines. Both support up to 60 fps, though some GIF viewers slow down short frames. A light-trail cycle spans the selected duration. Timeline footage follows field time and uses the nearest available cached frame. Encoders work locally, frame by frame. Each canvas dimension is 64–8192 px, up to 32 Mi pixels total. Large jobs show a memory estimate. Save a JSON copy first.

## Save and share

Use **Analysis → Scene files & LaTeX** for JSON and equation export. Keep JSON to exchange offline scenes. The workbench reads scene versions 1–5, up to 1 MiB. It recomputes trajectories when reopened. A link contains the accepted equations, parameters, view and settings in its URL fragment. Review them before sharing. The portable HTML generates links to the public website.

Old fixed counts (36, 60, 96) map to the nearest current rate for that interval. The compatible v5 field `time.frames` stores a ten-second reference count of 120, 240, 300 or 600 for a chosen rate. Scenes can retain measurement paths and the equilibrium switch. No frame buffer or video is stored in a scene.

## Numerical notes

The parser accepts a restricted math language. The evaluator uses double-precision registers, keeps domain errors such as x/x at zero and computes derivatives by forward automatic differentiation. Potentials also use the Hessian. Divergence and curl suppress cancellation noise relative to local derivative scale. Writing `sin(pi*x)` preserves exact integer roots where possible. Trigonometric inputs use radians.

Streamlines use arc length. Pathlines use time. Both use adaptive Dormand–Prince 5(4) integration. Scalar interpolation skips a cell with any undefined corner. The wide-view periodic renderer checks the expression for compatible harmonics, integrates nested closed curves over one full period, checks closure and repeats the oriented geometry. The legend identifies this case. The scalar grid also covers the full period. Other fields use spatially distributed seeds and bounded refinement.

Path measurements use automatic differentiation for custom tangents, adaptive Gauss–Kronrod 7/15 quadrature and extra domain checks. The equilibrium finder refines candidates with Newton steps and checks the residual. Always interpret classifications locally.

See [development and release checks](../CONTRIBUTING.md), the [project notice](../NOTICE) and the [license](../LICENSE). The distributed application runs in the browser. The Tauri files are developer scaffolding.
