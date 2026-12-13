# 向量场工作台 0.9.0

[English](README.md) · **简体中文**

**[立即在线体验](https://hanzzza.github.io/vector-field-workbench-open/)　·　[直接进入工作台](https://hanzzza.github.io/vector-field-workbench-open/#workbench)**

**Windows 10/11 推荐用 Edge 或 Chrome。** 点击地址栏右侧的「安装应用」，按提示创建桌面快捷方式。进入工作台，看到顶栏「离线就绪」后就能断网使用。无需下载 ZIP、敲命令或安装 Python、Node.js。

**完全离线**　[下载 Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip)，全部解压，双击 **`open-workbench.html`**。无需安装、命令或端口。

**向量场动起来是什么样？** 输入公式，在平面或三维空间中观察流动，点一下就能读出场强、散度和旋度。所有计算都在本机浏览器里完成。

[快速开始](#快速开始) · [示例](#示例) · [第一个实验](#第一个实验) · [使用手册](docs/guide.zh-CN.md) · [参与项目](CONTRIBUTING.md) · [GPLv3](LICENSE)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/dipole-still.svg">
  <img src="docs/images/dipole-flow.svg" width="100%" alt="电偶极子场中，光点沿电场线从右侧正电荷向左侧负电荷移动。">
</picture>

**电偶极子** · 光点沿电场线移动，表示场的方向。颜色表示场强。[查看粒子效果](docs/images/dipole-particles.webp) · [打开场景](docs/examples/dipole-particles.json)

## 示例

| 周期涡旋 · 变密度箭头 | 螺旋涡管 · 三维流动粒子 |
| :---: | :---: |
| [![场强越大，箭头排列越密。](docs/images/vortex-density.webp)](docs/images/vortex-density.webp) | [![粒子绕竖直轴螺旋上升。](docs/images/spiral-particles.webp)](docs/images/spiral-particles.webp) |
| [打开涡旋场景](docs/examples/vortex-density.json) | [打开螺旋场景](docs/examples/spiral-particles.json) |

将场景的原始 JSON 文件保存到本机，或直接使用 Web 包中 `docs/examples/` 里的示例。在「分析 → 场景文件与 LaTeX → 导入 JSON」中打开文件，试着改动一个分量，观察流场怎样变化。

## 快速开始

### 方式一　在线直用或安装到桌面

[直达工作台](https://hanzzza.github.io/vector-field-workbench-open/#workbench) 可以跳过片头。首次访问默认为英文，点顶栏「中文」切换。若没有安装图标，在 [Edge](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/ux) 的「应用」或 [Chrome](https://support.google.com/chrome/answer/9658361?hl=zh-Hans) 的「投放、保存和分享」菜单里找安装选项。安装后可从开始菜单固定到任务栏。窄屏下把鼠标移到站名旁的状态圆点，等到 **Offline ready（离线就绪）**，同一浏览器配置下的书签也能离线打开。清除站点数据后需重新联网缓存。三维视图需要 WebGL 2。

### 方式二　离线双击打开

把 [Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip) 拷到电脑上，选择「全部解压」，在解压后的顶层文件夹双击 **`open-workbench.html`**。直接进入工作台，可断网使用。建议用新版 Edge 或 Chrome。文件版不会自动更新，升级前请导出场景 JSON，并保留完整目录以供查看源码和许可。

| 遇到的问题 | 处理方法 |
| --- | --- |
| 找不到入口 | 选择文件名含 `-web-` 的 ZIP。`site` 用于部署，`source` 和 GitHub 的 Source code 用于开发。 |
| 双击打开的是代码 | 右键「打开方式」，选 Edge 或 Chrome。请先解压，别在压缩包预览窗口里打开。 |
| 浏览器限制本地 HTML | Windows 可双击 `start-windows.bat`。启动器会自动选取可用端口，使用时保持窗口开启。 |
| 找不到 `dist` | 重新完整解压 Web ZIP，保留两个启动脚本和 `dist` 的相对位置。 |
| SmartScreen 或 PowerShell 拦截 | 请保留系统防护，使用网页安装，或联系管理员核验官方 ZIP 与 SHA-256。 |
| 端口被占用，或者找不到 `py`、`python3` | 直接打开 `open-workbench.html`，无需端口或 Python。 |

<details>
<summary>方式三　开发者命令与从源码运行</summary>

在含 `dist` 的目录中，用资源管理器地址栏输入 `cmd` 后回车，或右键「在终端中打开」。任选一条命令。

| 环境 | 命令 |
| --- | --- |
| Windows PowerShell | `.\start-windows.bat` |
| Windows + Python 3 | `py -m http.server 0 --bind 127.0.0.1 --directory dist` |
| macOS / Linux + Python 3 | `python3 -m http.server 0 --bind 127.0.0.1 --directory dist` |
| Node.js 22.12+ 与 npm，首次可能联网下载 Vite | `npx vite@7.3.8 preview --host 127.0.0.1 --port 0` |

端口参数 `0` 表示自动选择。复制终端打印的实际网址到浏览器。下次启动地址可能变化，完成后按 Ctrl+C 停服。

**从源码运行。** 安装 Node.js 22.12 或更高版本及 npm，在包含 `package.json` 的目录中运行下面两条命令。

```sh
npm ci
npm run dev
```

打开 Vite 显示的地址。点「中文」，再点「跳过片头」和「进入工作台」。要预览生产版，依次运行 `npm run build` 和 `npm run preview`。

</details>

## 第一个实验

在旋转场 **F(x, y) = (−y, x)** 中，分别查询 **(1, 0)** 和 **(2, 0)**。两个向量都向上，后者的模长是前者的两倍。两点的散度都是 **0**，二维旋度都是 **2**。切换到「流线」，就能看到一圈圈同心圆。每个向量都沿着所在圆的切线方向。

**动手测量。** 在「分析 → 曲线积分」中，选取以原点为圆心、半径为 1 的圆。逆时针环量为 **2π**，向外通量为 **0**。把半径扩大一倍，环量变成原来的四倍。打开「平衡点分析」还可以查看圆心处的分类。

## 功能速览

- **观察方向和场强。** 在箭头网格、变密度、流线、流动粒子和光迹之间切换。三维场可旋转和切片。双击右下角的轴球可对齐视角，再双击翻转。双击中心回到等轴视角。
- **查看切片。** 「3D 切片」开关空间中的平面。在光迹模式下默认只显示轮廓，可在画布上的切片标签里显示切片箭头或移除平面。「二维切片图」单独打开平面视图。
- **观察随时间变化的场。** 预计算模式可选每秒 12、24、30 或 60 帧。流线反映某一时刻的场。要追踪一个点随时间怎样移动，可以放置含时粒子轨迹。演示用的流动粒子可重生，也可以压缩速度差异。
- **输入与测量。** 双击分量、势函数或中间变量的公式卡片即可编辑。触屏轻触一次，键盘按 Enter。改名会同步更新引用。点「源码」可粘贴纯文本、LaTeX 或多行定义。点探针可读取局部数值，检查无定义的采样点。
- **曲线积分。** 在图上画圆、矩形或线段，或输入参数曲线。点「反向」观察两个积分如何变号。按 `/` 查看快捷键。
- **导出。** 「导出中心」支持 PNG、SVG、GIF、APNG 和无声 MP4、WebM。可以为静图补全开放场线，也可以用关键帧[设计三维运镜](docs/guide.zh-CN.md#制作视频)。视频编码依赖浏览器支持。
- **分享。** 将可编辑场景保存为 JSON。分享链接包含方程和参数，请先检查内容，并确保对方能访问所用网址。

## 计算原理

表达式引擎只执行允许的运算，使用自动微分求导。Web Worker 在后台采样并预计算时变序列。流线按弧长积分，含时粒子轨迹按时间积分。详见[数值与复现](docs/guide.zh-CN.md#数值与复现)及源码包中的 `tests/` 目录。

本次发行提供 Web 应用。源码包含供开发者使用的 Tauri 配置，未提供桌面安装包。完整操作步骤见[中文使用手册](docs/guide.zh-CN.md)。

## 作者与许可

由 [Hanzzza](https://github.com/Hanzzza) 创建，AI 辅助实现、设计迭代与测试。欢迎用中文或英文[提出问题和参与开发](CONTRIBUTING.md)。

项目原创内容采用 [GNU GPL 第 3 版（仅此版本）](LICENSE)（`GPL-3.0-only`），不提供担保。详见[项目声明](NOTICE)与[第三方许可清单](THIRD_PARTY_LICENSES.md)。在已构建的发行版中，点击「源码与许可」即可下载对应源码。打包和验证步骤见[发行说明](CONTRIBUTING.md#release)。

[回到顶部](#向量场工作台-090) · [English](README.md)
