# 向量场工作台 0.8.0

[English](README.md) · **简体中文**

**向量场动起来是什么样？** 输入公式，在平面或三维空间中观察流动，点一下就能读出场强、散度和旋度。所有计算都在本机浏览器里完成。

[快速开始](#快速开始) · [示例](#示例) · [第一个实验](#第一个实验) · [使用手册](docs/guide.zh-CN.md) · [参与项目](CONTRIBUTING.md) · [GPLv3](LICENSE)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/dipole-still.svg">
  <img src="docs/images/dipole-flow.svg" width="100%" alt="电偶极子场中，光点沿电场线从右侧正电荷向左侧负电荷移动。">
</picture>

**电偶极子** · 光点沿电场线移动，表示场的方向。颜色表示场强。[查看粒子效果](docs/images/dipole-particles.png) · [打开场景](docs/examples/dipole-particles.json)

## 示例

| 周期涡旋 · 变密度箭头 | 螺旋涡管 · 三维流动粒子 |
| :---: | :---: |
| [![场强越大，箭头排列越密。](docs/images/vortex-density.png)](docs/images/vortex-density.png) | [![粒子绕竖直轴螺旋上升。](docs/images/spiral-particles.png)](docs/images/spiral-particles.png) |
| [打开涡旋场景](docs/examples/vortex-density.json) | [打开螺旋场景](docs/examples/spiral-particles.json) |

将场景的原始 JSON 文件保存到本机，或直接使用 Web 包中 `docs/examples/` 里的示例。在「分析 → 场景文件与 LaTeX → 导入 JSON」中打开文件，试着改动一个分量，观察流场怎样变化。

## 快速开始

**直接运行 Web 版。** 从 GitHub Releases 下载 `vector-field-workbench-web-0.8.0.zip`，解压后在包含 `dist` 的目录中打开终端，用 Python 3 启动本地服务。

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Windows 下把 `python3` 换成 `py`。在浏览器中[打开工作台](http://127.0.0.1:8080/#workbench)，点顶栏「中文」切换语言。三维视图需要 WebGL 2。看到「离线就绪」后，即使关闭本地服务，也可以在同一浏览器中重新打开这个地址。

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

[回到顶部](#向量场工作台-080) · [English](README.md)
