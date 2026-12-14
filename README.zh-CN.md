# 向量场工作台 0.9.0

[English](README.md) · **简体中文**

**[工作台 ↗](https://hanzzza.github.io/vector-field-workbench-open/#workbench)** · [片头](https://hanzzza.github.io/vector-field-workbench-open/?lang=zh) · [离线版](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip) · [中文手册](docs/guide.zh-CN.md)

**输入一个方程，看向量场在平面和空间中动起来。** 跟踪一颗粒子，画一个圆测量穿过它的通量，或让镜头在三维电场中穿行。下面的实验都可以直接打开，计算在本机浏览器中完成。

<p>
<a href="https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_31UbY_aMAz-KyifDlFYKWM6Ie0nIN120r6wQ4oSA9blpUtSaIf477NTGJ3E7Uvr2I8fu87jnkVUB7DyB4SI3olVVYgjwqn2Ia29BrESOzRGFEI6tDJlzFnURjqKpdAA4b1pLJ120kQ6UqxDt79FlW9cEqtFWZaFiDWAFqv5jOwUJBqyC2F9z0tYWweIkTCcaHwg5xEDaozkMbg_pJ73Uoid8SfuxfZt7glFmEgFolht3goRpNPevuaKn-m7AuwggFPwgi0YAi3n5D1Bz0rsDmQgir20VubGjFfvoNdi5RpjCqEtUpfzL2zJlvKrImet2f18tTmwqKg_DS5i6r7fqv5lQcuR67CV90GjkwkiD0AGMlA6akN7RWPl2Z3FCz8StNznUzstZ8vxp2a7mD61k2wftwvOQGlAMSZDqYdvg7wuZ3QfYo905IHfC31QqRgNqMYPuTTs0CHfahwQNqOvo_grpBvxtpp022r80x3vgckg8JD6et0sFe9oPCwMDcrIwPe8eSNILYO0kEjSVJzOCVmeZ3GUpiGjHGj0qtl8seTP1zofCJWyZctXszn3oGl1RVV3aS8uxX-jpEVFDQXJTag2V1Jdfv323hJ69kyFYuoMDBRt_F5kFe_5VENQ9LlIEIIqyVDenTK_TqjTgRerWvKqqkNeHYu69khdPNqm7Hntia610NGIaI1uY0n0a-ColuGdZx_-1fLlD2hIb7Y-BAAA">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/dipole-still.svg">
  <img src="docs/images/dipole-flow.svg" width="100%" alt="电偶极子场中，光点沿电场线从右侧正电荷向左侧负电荷移动。">
</picture>
</a>
</p>

**电偶极子**　从右侧正电荷出发，看光点沿电场线流向左侧负电荷。光点的运动表示方向，颜色表示场强。[打开光迹][trails] · [换成流动粒子][dipole]

[示例](#示例) · [第一个实验](#第一个实验) · [导出中心](#导出中心) · [功能速览](#功能速览) · [快速开始](#快速开始)

## 示例

**点图就能打开对应场景，公式和参数都可以改。** 下面两幅图展示的是 t = 0 时的同一个流场。涡心的水流速度为零，如果把一只小叶轮放在那里，它会转吗？

| [流速 · 变密度箭头][vortex] | [旋度 · 行波涡旋][wave] |
| :---: | :---: |
| [![涡心附近箭头稀疏，相邻涡旋之间箭头密集。](docs/images/vortex-density.webp)][vortex] | [![蓝色和橙色的涡旋交替排列，流线显示相反的旋转方向。](docs/images/traveling-curl.webp)][wave] |
| 探针移到涡心 (0.5, 0.5)，流速为零。再测一下边缘的 (0.5, 0)。 | 同一涡心的旋度却是 **2π**。点「播放」，看整排涡旋向右移动。 |

**叶轮会转。** 轴心处的水静止，叶轮两侧的水却沿相反方向推着叶片。箭头疏密告诉你水流有多快，旋度热力图告诉你局部旋转有多强、方向如何。

打开[行波涡旋][wave]，暂停时间轴，在「分析」里放一颗粒子。比较它的轨迹和流线。流线记录某一瞬间各点的流向，轨迹则跟踪一个点在变化的场中走过的路。

| [螺旋场 · 三维粒子][helix] | [电偶极子 · 切片][slice] |
| :---: | :---: |
| [![粒子一边绕竖轴旋转，一边向上运动。](docs/images/spiral-particles.webp)][helix] | [![电场线在两个带电点之间弯曲，切片平面穿过三维场。](docs/images/dipole-slice.webp)][slice] |
| 拖动旋转视角。沿 Z 轴俯视，螺旋线的投影就变成了圆。 | 在切片上显示箭头，再打开「二维切片图」，观察平面内的向量分量。 |

## 第一个实验

### 水流沿圆周打转，还是穿过圆周？

下面两个场在单位圆上每一点的流速都是 **1**。一个沿圆周流动，另一个沿半径向外流动。点开任意一个场，在「分析 → 曲线积分」中比较环量与通量。

| 向量场 | 逆时针环量 | 向外通量 |
| --- | ---: | ---: |
| [旋转场 (−y, x)][rotation] | **2π** | 0 |
| [径向场 (x, y)][radial] | 0 | **2π** |

[![出版白底下的旋转场与逆时针单位圆。左侧显示环量 6.28318531、通量 0，原点为线性中心。](docs/images/unit-circle-zh.webp)][rotation]

拖动圆周上的控制点，把半径改成 2。**为什么 2π 变成了 8π？** 周长变为原来的两倍，圆周上的流速也变为两倍，积分就变为原来的四倍。再点「反向」看看符号如何变化，或[把圆换成椭圆](docs/guide.zh-CN.md#曲线积分与平衡点)。

## 导出中心

[**查看三维电偶极子运镜样片 ↗**](https://raw.githubusercontent.com/Hanzzza/vector-field-workbench-open/main/docs/media/dipole-orbit.mp4) · MP4 · 4 秒 · 60 帧/秒 · 7.3 MiB

[打开三维电偶极子][studio]，选「导出 → MP4 → 自定义」，在几个时刻分别调好镜头。拖动时间尺上的菱形，就能改变镜头到达每个位置的时间。关闭导出中心，工作台仍保留原来的视角。

[![导出中心的三维电偶极子预览、四个镜头关键帧与 4 秒 H.264 视频设置。](docs/images/camera-editor-zh.webp)](docs/guide.zh-CN.md#制作视频)

- **论文与讲义**　导出可编辑的 SVG 矢量图，或选用超采样的 4K PNG。三维 SVG 保留当前视角下的投影线图，PNG 保留明暗与前后遮挡。
- **课堂与演示**　隐藏坐标轴和图例，制作循环 GIF 或全彩 APNG。浏览器支持相应编码时，还可导出最高 60 帧/秒的无声 MP4 或 WebM 视频。[制作视频](docs/guide.zh-CN.md#制作视频)

## 功能速览

<details>
<summary><strong>输入方程，调节参数，切换坐标系</strong></summary>

- 从 22 个预设中任选一个，在公式上直接编辑，或粘贴纯文本和 LaTeX。可以分量输入、整行输入向量，也可以输入标量势函数，画出它的梯度场。
- 一个中间量只需定义一次，就能在多个分量里引用。拖动滑块改变自由参数，输入时间变量 `t` 即可调出时间轴。
- 支持笛卡尔、极、柱和球坐标系。曲线坐标系下的分量沿当地单位基向量给出。[公式与操作](docs/guide.zh-CN.md#工作台操作)

</details>

<details>
<summary><strong>用箭头、流线、粒子、光迹和标量图层读懂场</strong></summary>

- 箭头网格方便逐点比较方向，箭长可选自适应、真实比例、等长或对数。切换到变密度模式，等长短箭头越密，场就越强。
- 手动放置流线种子，或自动铺满视野。流线疏密随场强变化，直接数线条无法得到通量。
- 对比[流动粒子][dipole]与[光迹][trails]。显示用的粒子可以重生，也可以压缩速度差异。研究真实时间内的运动，请用「含时粒子轨迹」。
- 叠加模长、散度、二维旋度或势函数的热力图与等高线。可查看未定义的采样点、调节色标。[流线与密度](docs/guide.zh-CN.md#流线与密度)

</details>

<details>
<summary><strong>查询数值，沿曲线积分，判断平衡点类型</strong></summary>

- 悬停或输入坐标，读取向量分量、模长、散度和旋度，一键复制完整精度数据。
- 在图上画圆、矩形或线段，也可以输入参数曲线。移动曲线，比较环量、通量和弧长，将结果复制到表格中。
- 查找二维视野中的孤立零点，查看源、汇、鞍点、线性中心等局部分类。使用格林公式前应检查区域内是否有奇点。[测量方法](docs/guide.zh-CN.md#曲线积分与平衡点)

</details>

<details>
<summary><strong>看清三维场内部，播放时变场</strong></summary>

- 淡出或剖去靠近相机的前景，观察中心结构。双击右下角的坐标轴正视相应平面，再次双击翻到背面。双击中心回到等轴视角。
- 沿 X、Y 或 Z 轴放置切片，用探针读取切向分量和带正负号的法向分量。[三维视图与切片](docs/guide.zh-CN.md#三维视图与切片)
- 变密度和流线模式首次播放时并行预计算，随后可直接拖动时间轴查看缓存帧。可选每秒 12、24、30 或 60 帧。大型任务可能减少缓存帧数，保留完整时间区间。[时间轴](docs/guide.zh-CN.md#读懂探针与时间轴)

</details>

<details>
<summary><strong>课堂演示，分享链接，保存可编辑场景</strong></summary>

支持中英文、工业浅色、战术暗色和出版白底。点击「演示」放大画布，按 `?` 查看快捷键。用链接分享公式和视角，或将场景导出为 JSON 离线保存。打开「分析 → 场景文件与 LaTeX → 导入 JSON」即可重新载入。[示例文件](docs/examples/) · [工作区和分享](docs/guide.zh-CN.md#工作区和分享)

</details>

## 快速开始

**在线使用**　[进入工作台](https://hanzzza.github.io/vector-field-workbench-open/#workbench)，点顶栏「中文」切换语言。Windows 用户可在 Edge 或 Chrome 的地址栏安装应用。断网前请等到「离线就绪」。三维视图需要 WebGL 2。

**完全离线**　[下载 Web ZIP](https://github.com/Hanzzza/vector-field-workbench-open/releases/download/v0.9.0/vector-field-workbench-web-0.9.0.zip)，全部解压后双击 **`open-workbench.html`**，无需启动服务器或安装开发工具。[全部下载与校验文件](https://github.com/Hanzzza/vector-field-workbench-open/releases/tag/v0.9.0)

<details>
<summary>桌面安装、离线访问与 Windows 常见问题</summary>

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

</details>

<details>
<summary>开发者命令与从源码运行</summary>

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

## 计算原理

表达式引擎只执行允许的运算，使用自动微分求导。Web Worker 在后台采样并预计算时变序列。流线按弧长积分，含时粒子轨迹按时间积分。详见[数值与复现](docs/guide.zh-CN.md#数值与复现)及源码包中的 `tests/` 目录。

本次发行提供 Web 应用。源码包含供开发者使用的 Tauri 配置，未提供桌面安装包。完整操作步骤见[中文使用手册](docs/guide.zh-CN.md)。

## 作者与许可

由 [Hanzzza](https://github.com/Hanzzza) 创建，AI 辅助实现、设计迭代与测试。欢迎用中文或英文[提出问题和参与开发](CONTRIBUTING.md)。

项目原创内容采用 [GNU GPL 第 3 版（仅此版本）](LICENSE)（`GPL-3.0-only`），不提供担保。详见[项目声明](NOTICE)与[第三方许可清单](THIRD_PARTY_LICENSES.md)。在已构建的发行版中，点击「源码与许可」即可下载对应源码。打包和验证步骤见[发行说明](CONTRIBUTING.md#release)。

[dipole]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_31U244aMQz9FZSnRQx0GEq1QuonIG27Ul_oIkWJAWtzmSaZYaaIf68dhkK1u31hnPjYPrGPOYmoDmDlDwgRvROrqhAtwrH2Ia29BrESOzRGFEI6tDJlzEnURjrypdAA4b1pLJ120kQ6kq9Ht796lW9cEqtFWZaFiDWApiKzx0KkINGI1bwQ1l_yEtbWAWIkDAcaH-iyxYAaozgXYmf8kcvbC7M9OQgYKWcUq81LIYJ02tvnXOQzPSXADgI4BU_YgSHQck63R8D9gTgJgw5koBR7aa3MXIxXr6DXYuUaYwqhLRKx-Re2ZEfxFM5Ra75-HGx2LCrip8FFTP33a9W_WdCyZ-iv8j5odDJB5DfLQAZKRzS0V9RJbtdJPPFPgo55PnTTcrYcf2q2i-lDN8l2u11wBEoDijEZShy-3cX1OaL_ENvSkXt8K_RBpWJ0l2r8bi4NO3TIg4x3CZvR11H8FdI18baa9Ntq_NO1N8fkzvFu6mHcrA7vqD2RUaCMDDznzQtBahmkhUQqpuJ0TsiKPIlWmoaM8k6Wg0zzYOk-j3V-0-acomXHo9mcLqBpNaCqm5oX5-K_XtKiIkJBMgnV5Uqqz5_f3tu8AlQopt7AnaKN34us4j2fagiKnosEIaiSDOV1KfPniDodyJpVS95OdcjbYlHXHonF2wUabp4viYZa6KhFtEbXtiT6N2CvluGVex_-1fL5DwDuPi4xBAAA
[helix]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_6VU3WrbMBR-laKrjWnBcerS-W4PUNa1sJvSgiYdJ4fKkpHkJF7Iu-8c2UkMC9vFCMQ-_9_5-XwQUW-gVT8gRPRO1LdSKKfsEDGK-iCi74MGUQvnHQgpNqCSqFPoQQrtXSJzPMkWtmBJ-iJFp0JCbYGkl9ejFFtv-xY4odpn5UG0SNU-l1K0ai_qktP1jnIvV0f5H9ZXKaJFPdXiJoRvGkK-VbYnbUFB3nBH64BGELYIYE44ffiJiUNhIJeXcrG8l59vF8tKlovijnInFdZAHi-FpF9uDWHX-ZAexqwNWit4htiqlCd6EJ1VNLy6UTbCZRbj0Mg2oFtfZjo2UhUENHYEjYQFdZiCQkvwF1XFHYypyb3tAsRIbhxrfSDlFqkz6pzANdbvGMG85VnHUgTljG-fc51bKhOggQBOwyPu8zKrJWl3gOsNwRIWHahAKdaqbRVBo617_Q7mQdSut1YKk3ezvOM3Xk5F4Rz1wOr76Z0Nq5LwGXAR0_B0qnrOgi1buMcVN-aDQacSn47QA-UwAbXiQRuvaZouL-2R_xLsGWnBNlQWNEtZSfW-zzzCVY8tiTzFs9uHQt4EeVMs7qqPVyMMNOiQFxJnYVddpzXw1ohOLkX2Am1V4PnzPt6pNV7hiILOwyfyo0Sz1Pu38tPwVl6t8DQfAUG-6sQrI1H1ybNIZFUtJGAmH0hOOFL1wpjzkU4nnHdcTPRbzi6Vov9J8NVfKbzKFNYEKCgGofe5kh7y45f37VgmpsHC7LSVUV3CLX-j6KbXrOqAPl00PMvKSOcC-WDbIj92aNImk6tiuupN5k6LpvNIQP6k06R5HhNdqICOBkW8Og0n0feUHYwK72L2Kfzm7HCi-ZlmX0PwuzjFHmeGkQnH32fzuQKgBQAA
[vortex]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_31UTW_bMAz9KwNPbeEGTrK0gW-77BagW4Fdgh4IiUmI6sOQlMRZkP8-0vHSDMt2sSXy8emZfPIRstmQxx-UMscAzaSCHdO-jaksoiVoYMXOQQUY2GPpMUdoHQbJrdBlkoLotv5jK8kDhzU0JW1la-I2FCGu67qC3BJZaMYVlITsoKlHs1kFPp6ZBezbRDkLSCtdTBLccWLLGU4VrFzcqwB_1mYpZC6HLwLOQpyhWb5VkDDY6F_7kz7LByVaUaJg6IU7cgKajSW6J15vRBg4DoRJKNboPfbiXDTvZBfQhK1zFVjP2ppaV9hB8_xU9VULDc-HtSamwjto-oqmqPrx6RL6_lvHhZe9Zoa-mxiT5YCFsnYCkywYgwiz0UiDtYtHeNFHoU6VZw53LT909w8mZl0d7hXN6MhovofJ-d-uah4HqBQN5f8o2tH5Ay6VdzeOqz7d4rtNaGnFgXXQ-Yr1JnQYr7ohBvnwrCgyDpPOdPkmkBYTeiriWyGTfWG14BF26LayqK98OPiyH6LE-xGOr8wo1dhp05fHM-hxMqAmF_tOp6fqv1nxnRFBCVXEzxi9EI8mk_HzfP50eQim6zWYg7zk3FwOjq4MjRbbwjuC3sVrDbWUjLSAnQazQcWLRX3dv_Zsy0akjKYzvaNm098Yz7aNLMr-vkRD5PVM9GF-DtI5tpduFfkt9FcM07uOJP1p3tMvQQ30SzoEAAA
[wave]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_6VVS2_bMAz-K4NObecasmwnTo67B-haYJeiBVSZSYTKkiEprwX57yMVt8mwtD0MBZqQIj9-fGbPglpCJ3-BD9pZNq0zJq00u6ADm-5ZcCuvgE2ZWnnDMrYEGdk0-hVkTDkb8Tm8yQbWYFCaZKyXPmplAKXHp0PG1s6sOiBAuU3KPes0RrsVGevklk0Fwa0sYhflIfuP16eMBaPVEIuSYG4-R-ZraVao5ejkWspo4XXLkFsAaN94Ov-iI7nCDk0ey7zMRF6XWZmPK0SO0i8A3x95hn8pMQ2b3vk4O2LOtaEqSas7GVM996w30uLbXJoAp0oMIj7utF2cSpryEJwjz9AjM0wK43qpDXLP65roH5HRuOs9hIBG5GmcR-VaY1qYNrZDL5ZxCIRM58ZtiM6QfQs26Lj7wc4KkDEvbeu6hxS3wrp6mIMHq-BOb4-9HTcZ28ARGkNYkB4hFrLrZKJqnHqFdsamdmVMxtrUqmJE36hXtciS14zUzfCdHkqBHAdS929RKeXJSIwmoiomTVMU9QgL0OqO7KgGqfXOt9rKSHPFFA4eBC0tkmqdwlLb1M87-hdhS6yDtle9vrna3vJ8dBOvr2-UC6TZXZOXlgYU2SVzZPXzzPd2MD1zHuA-cF6jSI15R7j6JHz27TP8ywFamGuraSTCWZSLpkPraW6cxcLQlLSgjPTUb-r_q7YtDdGRNI6ni2iHQGfQ22fxffcsLka4_4oCjQeKchUdiXgnZAcR6IjsUY76eCVOy_q-IMPCpHniw-YXf23JnLAQqBAcob48NOWnp6RMp0QhopfESG1TWLVLH7-d6zBQXtL9iDsDZ5slW9lHvQaW1mlBqh7wiGIdDSmDkmSPhDuePja6jUtCE-n4qmVa5E63vdNI5dJuJ83DEei0hdpi3fCovdUq4mVPuy79K1Xbn_ZqSJznYlxwPublpK5GTVWJaqgELV4tmpHgVTUux5wXNA24nZjZ7EPXFywe3ZJ_M5b-0s_Jsfp13hS8rkeiaspGjEUzcLig19aCp-AlL8dl1TRVUU-EqOrD4fAHHjaFDcwGAAA
[slice]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_6VUS2_bOBD-KwVPDSK7Iin5BfTQwwJ72GC7LdBLNgEYamwTpUgtRdmWA__3ztCKo22T9tCDLXKeH795PLJWb6FWXyC0xju2khnbedvVwFaPTB2gZavbR1YbVE1Exmp1YCv8at-5yFZcnrLf0N5lrLVGD7kM5mJHhgCU7VCWo4uv8MA2wVTshMYAFQFCvwpca2L_h1MPFiq2WivbQsY21j8o-5dxBFwuCnTy4cFEyuBD3Po_wWy2lH1aLuez-aIsC17MiqWYZaxrPjyDgB4z3_KplMui5DKf5zmXXGaT70VCZj-ISkQYVdgAZrrNs0k5FUu5LMulyNFSzucwQbfZdMbnRVEs87wQhRCcpHcIeWdg3yDcm_Pz18ZaRKScqVVMVXpkjVUOLs9-KtlwRWVv3IatYujgQrjIc6S0bYD44ggwKGOR5mlZEtPnyGhcNwHaFo3I0_qAwp3BCiA1GbNEnzxHRqRr6_cEZ1yo_9UpKFf5-nPKWWDxA6whgNPw0RzAolHJUbofqoLhHaiAITaqrlWCab3-CtUNW7nOWix86ic-oxM1VCmy5HVD4sVwJoUUp0ubfHrKeoliatIMHa-9D5VxKlLXMK0CHoxyCKPyGol1qX8-0l-EA-F8e5ggb1fvuns5eXu4TufdvSQPoyxoskmmiOGfkV-fPPpXbXd4JcafE72SKXszCpW9OabLkS5XLwauYG2coRq3o-jd-_a_EJ9y3IvrHn_He3H1r9s9qa6_U70Yfqg_NY93yBe1SgXaqkCFp0b4NEo7QvtiNCo5XlUXPV0bFVQNEVcUxsB7NOf19LwnLg0_DEDqkXxYOXzU9ej9y6Umf7q2ZFpbGgEFRSD0IWXSffocva_PadrYWxiNhqpUE80OWJqJDYkaCBq5MpaErVZkjw1f5-mzN1Xc0qISJc2-3qZJrE3VeINAXhrOJPl8DoQkblBkHLKEQzmsgojLnpSVCl9ZYjYabaH929n-wt5lRj-E4PftID-NFOldieMpL-bzWc4XgkvJizTNZ8Zm5XTJhRCLnHbfosBsHmcRKbh51fMBOabNMabmdPoGQq0qAqUGAAA
[rotation]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_31UTW8aMRD9K5VPibRB-8GyC8fekdJG6iXKwbEHGMUfW9u7QBH_vWPvBlBEKySwx29mnt88c2Je7EDzX-A8WsNWZcY0cN87YKsT-0Aj2YoJdEIBy5iDgYB0tOHKQ8Y4W73mWf6WsXdaFWl1iAnWP_hHSjjSxqMZNz5wF9gqzxjEsotZ2VZFW1d5UzTLul2c6eB3jwrfHVLl4HpqMSDsO-vC2krqyzaoFJXiBjUPifGJdYqbK6fBql5ft3R4RLP9LCdsb4hDmedEw3cARKTIWHAcFVGb1TUJYMfKBNadA-8JFDOVdRQc0KFETxGF212YGhH3jbL7SEePTCUYj-H4PV6c2ngSiNRx3EirX1LfeRkV3YADI-AZD6AItGzajO1hLE0tDHBHJbZca56oKis-QK7ZyvRKZUxqJKrFIq44aV-XWcpax3A7reNBVRLHidTPz64Uns0L-pT1omnni3lFHSTqCJvsIKx1Eg0P4KMkNELwyA1xklaQ0lHOE3uOXwEOkfTTMR4iVyDiNkWp948byOEuYqBt1PgCe3g6Zt8Oj3fBEjZoME7K32TchU4TieO0hgjH4UkQirs4htc3gnTccQ2B3E3FaB9QpxcwcNVD8uzFSJOxku4UT6oXN26ibH6IYr2eRtBTOaHKi_-q6pz995SsIoiQ45GEOKRO4ph-_lirxzY-HBXcWI5L3gUc0kvlZhtDHThBN8b0fL3gEU8j1nn62aMMO1rNyjq-KbFLDtcoO4tE5J7pU-RlLHS1JxoSCuVFnEB_Kqk9JwJxBO7quOne-WxRN3nZLJdNlbd10SwmHb46MicXd5ZsSzdb_yvznZSLb-z2wufzX22k2tDfBAAA
[radial]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_31UTY_aMBD9K5VPu1KK8kFI4Ng70rYr9YL24LUHGK0_UtsJpIj_3rHJAqpohQT2-M3M85tnTsyLPWj-E5xHa9iqzJgG7nsHbHViH2gkWzGBTihgGXMwEJCOtlx5yBhnq02e5W8Ze6dVkVbHmGD9k3-mhJE2Hs1l4wN3ga3yjEEsu5iVbVW0dZU3RbOs28WZDn71qPDdIVUOrqcWA8Khsy6sraS-bItKUSluUPOQGJ9Yp7i5cRqs6vVtS4cjmt1nOWF7QxzKPCcavgMgIkXGguOoiNqsrkkAe6lMYN058J5AMVNZR8EBHUr0FFG424epEXHfKnuIdPSFqQTjMYzf4sWpjSeBSB3HjbT6NfWdl1HRLTgwAl7wCIpAy6bN2AEupamFAe6oxI5rzRNVZcUHyDVbmV6pjEmNRLVYxBUn7esyS1nrGG6ndTyoSuI4kfrx2ZXCs3lBn7JeNO18Ma-og0QdYZMdhLVOouEBfJSERggeuSFO0gpSOsp5Yi_xK8Axkj7GM-QKRNylILX-focYHyIG2kaJr7CnY_ZlfH6IlbBFg3FO_i7hIXSaRxymNUQ3jk6CUNzFIWzeCNJxxzUE8jYVo31Anfw_cNVDcuzVRpOtkuoUT5oXd16ibH6MUm1OF9DXckKVV_dV1Tn77ykZRRAhxyMJcUydxJh-flurL218GBXcGY5L3gUc0jvlZhdDHThBN8b0eL3gEU8D1nn6OaAMe1rNyjq-KLFP_tYoO4tE5JHlU-T1UuhmTjQkFMqrOIH-UlJ7TgTiCNzNb9O989mibvKyWS6bKm_rollMOvztx5w83FkyLd1s_a_Md1IuvrD7C5_PfwDJlfWT3QQAAA
[studio]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_6VUS2_bOBD-KwVPDSJ7RVLyC-ghhwX20GC7LdBLtgEYamwTpUiVomzLgf97Z2jF1TZJ99CDLXKeH795PLJWb6FWnyG0xju2khnbedvVwFaPTB2gZau7R1YbVE1Exmp1YCv8at-5yFZcnrLf0H7JWGuNHnIZzMX8es0QgrIdSnN08hUe2CaYip3QHKAiSOhZgWtN7P906sFCxVZrZVvI2Mb6B2XfG0fQ5aJAJx8eTKQcPsSt_wvMZkv5p-VyPpsvyrLgxaxYilnGuubmDOOIIKDHzHcTPpVyWZRc5vM855LL7JlIyOyZqESIUYUNYKq7PJuUU7GUy7Jcihwt5XwOE3SbTWd8XhTFMs8LUQjBSfoFMe8M7BvEe3t-_9pYi5CUM7WKqVCPrLHKweXdT1UbrqjsjduwVQwdXDgXeY6ctg0QYRwBBmUs8jwtS6L6HBmN6yZA26IReVofULgzWALkJmOW-JPnyIh0bf2e4Iwr9Z9CBeUqX39KOQusf4A1BHAaPpgDWDQqOUr3Q1kwvAMVMMRG1bVKMK3XX6G6ZSvXWYuVTy3FZ3SinipFlrxuSbwYzqSQ4nTpk49PWS9RTE2aoem196EyTkVqG6ZVwINRDmFUXiOxLjXQB_qLcCCcbw8T5O3qj-5eTt4ertN5dy_JwygLmmySKWL4Z-TXJ4_-VdsdXonxH4leyZS9GYXK3hzT5UiXqxcDV7A2zlCN21H07l37LcSnHPfiusff8V5c_et2T6rrn1Qvhh_qT83jHfJFrVKBtipQ4akRPo7SjtC-GI1KjlfVRU_XRgVVQ8QthTHwHs15Q_1YFJeGHwYg9Ug-bB0-6nr0_t-9Jn-5uWTaXBoBBUUg9CFl0n36HL2vz2na2FsYjYaqVBPNDliaiQ2JGggauTKWhK1WZI8NX-fpszdV3NKmEiXNvt6mSaxN1XiDQF4aziT5dA6EJG5QZByyhEM5rIKI-56UlQpfWWI2Gm2h_dvZ_sLeZUZvQvD7dpCfRor0rsTxlBfz-SznC8Gl5EWa5jNjs3K65EKIRU67b1FgNo-ziBTcvur5gBzT5hhTczp9B-ff5iOoBgAA
[trails]: https://hanzzza.github.io/vector-field-workbench-open/?lang=zh#scene=H4sIAAAAAAAC_31UbY_aMAz-KyifDlFYKWM6Ie0nIN120r6wQ4oSA9blpUtSaIf477NTGJ3E7Uvr2I8fu87jnkVUB7DyB4SI3olVVYgjwqn2Ia29BrESOzRGFEI6tDJlzFnURjqKpdAA4b1pLJ120kQ6UqxDt79FlW9cEqtFWZaFiDWAFqv5jOwUJBqyC2F9z0tYWweIkTCcaHwg5xEDaozkMbg_pJ73Uoid8SfuxfZt7glFmEgFolht3goRpNPevuaKn-m7AuwggFPwgi0YAi3n5D1Bz0rsDmQgir20VubGjFfvoNdi5RpjCqEtUpfzL2zJlvKrImet2f18tTmwqKg_DS5i6r7fqv5lQcuR67CV90GjkwkiD0AGMlA6akN7RWPl2Z3FCz8StNznUzstZ8vxp2a7mD61k2wftwvOQGlAMSZDqYdvg7wuZ3QfYo905IHfC31QqRgNqMYPuTTs0CHfahwQNqOvo_grpBvxtpp022r80x3vgckg8JD6et0sFe9oPCwMDcrIwPe8eSNILYO0kEjSVJzOCVmeZ3GUpiGjHGj0qtl8seTP1zofCJWyZctXszn3oGl1RVV3aS8uxX-jpEVFDQXJTag2V1Jdfv323hJ69kyFYuoMDBRt_F5kFe_5VENQ9LlIEIIqyVDenTK_TqjTgRerWvKqqkNeHYu69khdPNqm7Hntia610NGIaI1uY0n0a-ColuGdZx_-1fLlD2hIb7Y-BAAA

[回到顶部](#向量场工作台-090) · [English](README.md)
