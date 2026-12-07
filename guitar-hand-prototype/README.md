# Guitar Hand Prototype

把 Guitar Pro 六线谱直接变成 Blender 左手按弦与换把演示。alphaTab 读取原谱的弦、品位、节拍和手指标注，Blender 生成琴颈、带关节的左手和动画，FFmpeg 将画面与合成拨弦声合成 MP4。全部在本地运行。

## 渲染示例

需要 Node.js 22 或更新版本、Blender 4.5 LTS 和带 libx264 的 FFmpeg。在此目录运行：

```sh
npm ci
npm run render -- examples/position-shifts.gp5
```

在 Skill Gallery 工作区内会优先使用已有的便携版 Blender。独立使用时从 PATH 查找。用 `--blender /path/to/Blender` 或 `BLENDER_PATH` 指定其他可执行文件。FFmpeg 可通过 PATH 或 `FFMPEG_PATH` 指定。

输出到 `output/`：

- `demo.mp4`：1920 × 1080、30 fps，带合成拨弦声和逐音弦号、品位、手指提示。
- `scene.blend`：可编辑的琴颈、骨骼、手部网格、逐帧关键帧、相机和灯光。
- `timeline.json`：从原谱读出的事件与最终选定的指法。1 弦为高音 E。品位为 0 时是空弦。手指 1 到 4 分别为食指、中指、无名指和小指。
- `contacts.json`：每个按弦音符的落点帧及指尖到目标的毫米距离。

导入自己的谱可以指定轨道和小节，两者从 1 开始，小节范围包含首尾。需要快速检查时，`--preview` 会在 `output/preview/` 保存场景和固定时间点的预览图。

```sh
npm run render -- "my-score.gp" --track 1 --bars 2:5 --out output/my-clip
npm run render -- examples/position-shifts.gp5 --preview
```

## 原型范围

接受 `.gp`、`.gp5`、`.gpx`。首版演示标准调弦六弦吉他、固定速度、单声部的普通单音、空弦和休止。已经标注的左手指法优先保留，其余根据整段选指。和弦、横按、滑音、推弦、连奏、反复及变速等超出范围的内容会报出小节。手部是程序生成的简化解剖模型，采用逆向运动学。渲染会检测超出这套骨骼可达范围的按弦。

`npm test` 验证 GP5 和现代 GP 的读谱结果、节奏、选指、截取范围及错误提示。原创示例已随源码附带。要重新生成该 GP5，可在 Python 虚拟环境中装 `PyGuitarPro==0.11`，再运行 `python examples/make_sample.py`。这项依赖仅用于生成样谱。

本项目源码与原创示例使用 [MIT 许可证](./LICENSE)。[alphaTab](https://github.com/CoderLine/alphaTab) 以 MPL-2.0 独立提供。
