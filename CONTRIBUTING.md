# Contributing · 参与项目

English and Chinese are welcome. A small example with an expected value is often the fastest way to improve a scientific tool.

欢迎用中文或英文反馈。数值问题请给出方程、参数、坐标和期望值。画面问题请附浏览器、显示模式和复现步骤。分享场景前请先检查公式、参数和截图中的个人信息。

## Report a problem

- For a numerical issue, include the smallest field that reproduces it, the coordinate system, the time, and the comparison at one point. Explain how you obtained the expected result.
- For a rendering issue, include the browser, operating system, mode and steps. A cropped screenshot or a sanitized scene JSON helps. Use the private route in [SECURITY.md](SECURITY.md) for suspected vulnerabilities.
- For a feature idea, describe the experiment you want to run and where the current interaction gets in the way.

## Develop

Use Node.js 22.12+ and npm. After `npm ci`, use `npm run dev` for the editor. Keep mathematical code independent of the UI, and add a test that would have failed before your fix. Changes to rendering should account for both themes, publication mode, reduced motion and exports.

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium webkit
npm run test:e2e
```

Use `npx playwright test tests/e2e/offline.spec.ts` to focus on offline support. The default port is 4371. Set `PLAYWRIGHT_PORT` to choose another port. Timing checks are sensitive to system load.

Keep changes focused and include the tests you ran. Submit only work you have permission to share under [GPL-3.0-only](LICENSE). Identify third-party assets and preserve their licenses. Mention material AI assistance and check the changes yourself.

<a id="release"></a>
## Release

The normal development build does not copy source files into the site. For a distribution, use a clean Git checkout dedicated to this project. Inspect the tracked files first. The release command includes a ZIP of **all files in the current commit**, without Git history. Never use it on a checkout containing private data. Use `npm run build` for a local preview from a source ZIP.

```sh
npm ci
npm run typecheck
npm test
npm run build:release
python3 scripts/release-v8.py static
npm run preview -- --host 127.0.0.1 --port 4383 --strictPort
```

In a second terminal, from the same directory, run

```sh
python3 scripts/release-v8.py package
python3 scripts/release-v8.py verify
npx playwright install chromium webkit
node scripts/verify-offline.mjs
node scripts/check-portable.mjs chromium webkit
```

If needed, choose a different preview port and pass its URL with `--origin` to both Python commands. On Windows use `py` in place of `python3`. To check the older upgrade path, place the 0.8.1 Web ZIP and its .sha256 file in `artifacts/` and add `--upgrade` to the last command.

Publish the files from `artifacts/` with their SHA-256 sidecars. The **web** ZIP includes the standalone `open-workbench.html`, startup instructions, examples and the app. The **site** ZIP has `index.html` at its root for static hosting. The **source** ZIP matches the current Git commit. Both distributions include that source ZIP next to `legal.html`. Keep the download available alongside the build. Only runtime files and the license page are precached. Check that the source link downloads the matching ZIP after deployment.

正式发布请使用独立且干净的 Git 仓库，先检查所有受版本控制的文件。上面的发行命令会将当前提交的全部文件打成源码包。部署时保留完整站点目录，确保「源码与许可」里的下载链接可用。

## Startup and offline checks · 启动与离线验证

After a production build, run `node scripts/bench-startup.mjs dist 3` with Playwright Chromium installed. This uses SwiftShader, 4× CPU throttling, a 1536 × 864 viewport at DPR 2 and a local server with a 160 ms response delay. The first interactive paint and first sampled workbench frame are browser timing proxies. Compare medians on the same host. Run `python scripts/test-windows.py` on Windows to exercise the packaged launcher.

生产构建后，安装了 Playwright Chromium 即可用上面的命令复测。脚本在本地模拟软件渲染、高分屏、CPU 降速和每次响应 160 毫秒的网络延迟。首屏按钮出现与工作台首次采样为可操作性的近似指标，请在同一台机器上比较多轮中位数。在 Windows 上运行第二条命令可以验证发行包启动器。
