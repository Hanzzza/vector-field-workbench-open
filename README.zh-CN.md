# 向量场工作台 0.8.1

[English](README.md) · **简体中文**

**[立即在线体验](https://hanzzza.github.io/vector-field-workbench-open/)　·　[直接进入工作台](https://hanzzza.github.io/vector-field-workbench-open/#workbench)**

**Windows 10/11 推荐用 Edge 或 Chrome。** 点击地址栏右侧的「安装应用」，按提示创建桌面快捷方式。进入工作台，看到顶栏「离线就绪」后就能断网使用。无需下载 ZIP、敲命令或安装 Python、Node.js。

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

### 方式二　把 Web 包带到没联网的电脑

在联网设备上[下载 Windows 可直接运行的 Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.8.1/vector-field-workbench-web-0.8.1.zip)，拷贝到目标电脑。右键选择「全部解压」，进入解压后的文件夹，双击 **`start-windows.bat`**。启动器调用系统自带的 Windows PowerShell，只在本机提供服务，自动打开默认浏览器。使用期间保持启动窗口开启，关闭窗口就会停止服务。请把两个启动文件和 `dist` 放在一起。GitHub 自动生成的 **Source code** 压缩包需要自行构建。

| 遇到的问题 | 处理方法 |
| --- | --- |
| `py` 或 `python3` 不是内部或外部命令 | 直接双击启动器即可，Python 只供手动启动时选用。 |
| 找不到 `dist` | 完整解压 Web ZIP。若有多层同名文件夹，进入同时包含两个启动文件和 `dist` 的那层。不要双击 `index.html`。 |
| SmartScreen 或 PowerShell 执行策略拦截 | 保持系统防护开启。优先用方式一，或请管理员核验官方压缩包及 SHA-256 校验值。 |
| 8080 端口被占用 | 启动器会从 8081 继续尝试，使用窗口显示的网址。手动启动时同步更改命令和网址中的端口。 |

### 方式三　可选的命令行启动

在文件资源管理器中进入能看到 `dist` 的文件夹，地址栏输入 `cmd` 并按回车，或右键选择「在终端中打开」。根据已有环境任选一条命令。

| 环境 | 命令 |
| --- | --- |
| Windows PowerShell | `.\start-windows.bat` |
| 已装 Python 3 的 Windows | `py -m http.server 8080 --bind 127.0.0.1 --directory dist` |
| 已装 Python 3 的 macOS / Linux | `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist` |
| Node.js 与 npm（首次可能需要联网下载服务程序） | `npx http-server@14.1.1 dist -a 127.0.0.1 -p 8080 -c-1` |

手动启动后[打开本机工作台](http://127.0.0.1:8080/#workbench)。请给本应用保留独立端口，完成后按 Ctrl+C 停服。

**从源码运行。** 安装 Node.js 22.12 或更高版本及 npm，在包含 `package.json` 的目录中运行下面两条命令。

```sh
npm ci
npm run dev
```

打开 Vite 显示的地址。点「中文」，再点「跳过片头」和「进入工作台」。要预览生产版，依次运行 `npm run build` 和 `npm run preview`。

## 第一个实验

在旋转场 **F(x, y) = (−y, x)** 中，分别查询 **(1, 0)** 和 **(2, 0)**。两个向量都向上，后者的模长是前者的两倍。两点的散度都是 **0**，二维旋度都是 **2**。切换到「流线」，就能看到一圈圈同心圆。每个向量都沿着所在圆的切线方向。

## 功能速览

- **观察方向和场强。** 在箭头网格、变密度、流线、流动粒子和光迹之间切换。三维场可以自由旋转，也能沿指定平面切片。
- **观察随时间变化的场。** 流线反映某一时刻的场。要追踪一个点随时间怎样移动，可以放置含时粒子轨迹。演示用的流动粒子可重生，也可以压缩速度差异。
- **输入与测量。** 用纯文本或 LaTeX 输入向量分量或势函数。点探针可读取局部数值，检查无定义的采样点。
- **导出与分享。** 将可编辑场景保存为 JSON，导出 PNG、SVG 图片或 GIF、APNG 动图。分享链接包含方程和参数，请先检查内容，并确保对方能访问所用网址。

## 计算原理

表达式引擎只执行允许的运算，使用自动微分求导。Web Worker 在后台采样并预计算时变序列。流线按弧长积分，含时粒子轨迹按时间积分。详见[数值与复现](docs/guide.zh-CN.md#数值与复现)及源码包中的 `tests/` 目录。

本次发行提供 Web 应用。源码包含供开发者使用的 Tauri 配置，未提供桌面安装包。完整操作步骤见[中文使用手册](docs/guide.zh-CN.md)。

## 作者与许可

由 [Hanzzza](https://github.com/Hanzzza) 创建，AI 辅助实现、设计迭代与测试。欢迎用中文或英文[提出问题和参与开发](CONTRIBUTING.md)。

项目原创内容采用 [GNU GPL 第 3 版（仅此版本）](LICENSE)（`GPL-3.0-only`），不提供担保。详见[项目声明](NOTICE)与[第三方许可清单](THIRD_PARTY_LICENSES.md)。在已构建的发行版中，点击「源码与许可」即可下载对应源码。打包和验证步骤见[发行说明](CONTRIBUTING.md#release)。

[回到顶部](#向量场工作台-081) · [English](README.md)
