# Ape Synth 放屁动画任务（工作目录）

把简谱旋律用 [Ape Synth](https://github.com/AbyssShadows/ape-synth) 渲染成「放屁演奏 + X-ray 解剖动画」的一次完整作业。
最终成品在仓库根目录的 `output/`，完整说明见 `output/render_report.txt`。

## 目录内容（参与提交的部分）

| 路径 | 说明 |
| --- | --- |
| `song/fart_melody_100bpm.json` | 由简谱转写的曲谱（100 BPM、四小节、下划线=八分音符、`'`=高八度、`#`=升号） |
| `char/build_ape.py` | 从零构建替身猿：Y-up/厘米骨架、Advanced Skeleton 骨骼命名、躯干/头/口腔/眼球网格、口型形态键 |
| `char/proc_ape.json` | 该角色的 Ape Synth profile（复制自 `ape_synth/profiles/`，供他人复用） |
| `char/ape.blend` | 构建产物：可直接交给 Ape Synth 的角色文件 |
| `char/stage.py` | 把引擎的 1080×1080 构图重定向为 1920×1080 / 30 fps，并逐帧渲染 PNG |
| `char/preview.py` / `char/diag.py` / `char/verify.py` | 预览、体内穿插诊断、MP4 校验工具 |
| `char/mux.py` | 用 Blender VSE 封装音视频的备用方案（实际使用 ffmpeg） |
| `net.py` | 直连代理下载 Blender 的小工具（本机 schannel 异常时的绕行方案） |

以下内容**不提交**（`.gitignore` 已排除，均可用上述脚本重新生成）：
Blender 便携版（913 MB）、`frames*/` 帧序列（约 715 MB）、`preview*/` 预览图、`run*/` 中间产物、`tmp/`、上游 `ape-synth/` 克隆。

## 复现

```powershell
# 0) 项目与本机工具
git clone https://github.com/AbyssShadows/ape-synth.git work/ape-synth
#    Blender 5.2.4 便携版 + imageio-ffmpeg（提供 ffmpeg）见 render_report.txt 第 2 节

# 1) 建角色（约 2 秒）
blender -b --factory-startup --python work/char/build_ape.py

# 2) 引擎构建场景：Farts Only + X-ray
blender -b work/char/ape.blend --python work/ape-synth/ape_synth/engine/cli.py -- `
  --song work/song/fart_melody_100bpm.json --mode farts --look xray --profile proc_ape `
  --out work/run2 --cfg '{\"toot_pop\": 1.8, \"fart_kick\": 1.6}'

# 3) 1920×1080 逐帧渲染
blender -b "work/run2/fart_melody_100bpm_fartsonly_xray/ape_fart_melody_100bpm_fartsonly_xray.blend" `
  --python work/char/stage.py -- frames work/frames_final

# 4) 封装 H.264 + AAC
ffmpeg -framerate 30 -i work/frames_final/frame_%04d.png -i output/fart_melody_100bpm.wav `
  -c:v libx264 -preset medium -crf 16 -pix_fmt yuv420p -profile:v high `
  -c:a aac -b:a 192k -ar 48000 -movflags +faststart output/fart_melody_100bpm.mp4
```

> 项目本身不提供角色 `.blend`，`char/ape.blend` 是按项目角色契约自建的替身猿；换成你自己的 BAYC 角色时把 `--profile proc_ape` 改为 `--profile bayc` 即可。
