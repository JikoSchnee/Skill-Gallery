export interface GalleryEntry {
  id: string; number: string; skill: string; source: string; title: string;
  summary: string; description: string; model: string | null; date: string;
  tags: string[]; cover?: string; artwork: string; config: string;
  results: { title: string; url: string; kind: 'image' | 'link' | 'demo' | 'remotion' | 'video' }[];
  process: { title: string; text: string }[]; reflection: string | null;
}
export const assetUrl = (path: string) => path.startsWith('/') ? `${import.meta.env.BASE_URL}${path.slice(1)}` : path;
export const entries: GalleryEntry[] = [{
  id: 'holo-forge-001', number: '001', skill: 'holo-card-studio',
  source: 'https://github.com/EverettFish/holo-card-studio', title: '将灵感，铸成光。',
  summary: '一次关于材质、光线与想象力的探索。',
  description: '用 holo-card-studio 将黑金工坊的想象，转化为一张可以转动、随视角流光的全息收藏卡。这也是 Skill Gallery 的第一件藏品：用制作卡片的 Skill，记录制作卡片这件事。',
  model: 'GPT-6 Astra Medium', date: '2026-10-21', tags: ['3D 全息', '图像生成', '创意编程'],
  cover: '/cards/holo-forge/cover.svg', artwork: '/cards/holo-minimal/preview.png', config: '/cards/holo-minimal/card-config.json',
  results: [
    { title: '简约全息卡片', url: '/cards/holo-minimal/preview.png', kind: 'image' },
    { title: '下载简约版 Blender 工程', url: '/cards/holo-minimal/card.blend', kind: 'link' },
    { title: '正面预览', url: '/cards/holo-forge/preview.png', kind: 'image' },
    { title: 'Blender 渲染', url: '/cards/holo-forge/hero.png', kind: 'image' },
    { title: '下载 Blender 工程', url: '/cards/holo-forge/card.blend', kind: 'link' },
    { title: '下载 3D 模型', url: '/cards/holo-forge/card.glb', kind: 'link' },
  ],
  process: [
    { title: '构思 · 全息锻造工坊', text: '以黑曜石、黄铜结构和悬浮卡片为视觉线索，生成环境与透明主体两层插画。' },
    { title: '制作 · 为光赋予层次', text: '使用 holo-card-studio 的分层流程组织背景、主体、线稿与文字，生成 Blender 场景和网页模型。' },
    { title: '呈现 · 收藏一次探索', text: '将原项目的 Three.js 全息着色器接入展柜，保留视差、流光与闪烁细节。' },
  ], reflection: null,
}, {
  id: 'anatomy-sr6-002', number: '002', skill: 'anatomy',
  source: 'https://github.com/wheresryan22/anatomy', title: '拆开想象，看见运转。',
  summary: '从青蓝外壳到绿色核心，一次可交互的机械解剖。',
  description: '用 anatomy 探索虚构缩小射线装置：从青蓝外壳深入核心、能量匣与光学组件，让半剖观察、机械联动和爆炸视图成为理解结构的入口。',
  model: 'GPT-6 Astra Medium', date: '2026-10-23', tags: ['三维交互', '机械联动', '爆炸视图'],
  cover: '/cards/anatomy-sr6/cover.png?v=2', artwork: '/cards/anatomy-sr6/cover.png?v=2', config: '',
  results: [
    { title: '打开三维交互演示', url: '/demos/anatomy-sr6/index.html', kind: 'demo' },
    { title: '半剖结构 · 重新取景', url: '/cards/anatomy-sr6/cover.png?v=2', kind: 'image' },
  ],
  process: [
    { title: '造型 · 从外壳到内部', text: '围绕虚构缩小射线装置建立青蓝外壳、贯通风扇壳体、尾部能量匣与中央核心，逐步确认内部布局。' },
    { title: '联动 · 让结构动起来', text: '区分充能射击与能量匣替换，加入风扇同步旋转、尾盖开合、绿色核心发光和组件爆炸展开。' },
    { title: '观察 · 把控制权交给观看者', text: '加入三档外壳、深浅主题、随视角转动的三维坐标轴，以及可拖动收起的操作窗。封面取自实际运行的半剖模型。' },
  ], reflection: '逐步确认外观、内部布局和动作，比一次性堆叠功能更容易发现穿模与联动问题。这里的内部机构是用于交互展示的原创虚构设计，并非电影官方结构。',
}, {
  id: 'anatomy-leica-m3-006', number: '006', skill: 'anatomy',
  source: 'https://github.com/wheresryan22/anatomy', title: '一帧之间，机械运转。',
  summary: '用纯线条拆解一台徕卡 M3 胶片相机。',
  description: '以单次过片 Leica M3 与 50mm Summicron 为原型，透过可旋转的三维线稿观察机身、镜头和内部组件，体验过片、快门与倒片的联动。',
  model: 'GPT-6 Astra Medium', date: '2026-10-23', tags: ['三维线稿', '相机结构', '机械联动'],
  cover: '/cards/anatomy-leica-m3/cover.png', artwork: '/cards/anatomy-leica-m3/cover.png', config: '',
  results: [
    { title: '打开相机交互演示', url: '/demos/leica-m3/index.html', kind: 'demo' },
    { title: '相机线稿', url: '/cards/anatomy-leica-m3/cover.png', kind: 'image' },
  ],
  process: [
    { title: '外观 · 线条勾勒机身', text: '以单次过片机型及 Summicron 50mm 镜头为参考，建立可旋转的黑白三维线稿。' },
    { title: '内部 · 观察组件布局', text: '补建胶片通道、布帘快门、过片机构、测距组件和镜头，并支持半剖与分组观察。' },
    { title: '动作 · 串联机械过程', text: '以慢放展示过片上弦、双帘释放和倒片收回，支持暂停与视角保持。' },
  ],
  reflection: '内部结构和运动为便于观察的近似演示，并非工厂级机械图纸。',
}, {
  id: 'remotion-guide-003', number: '003', skill: 'remotion-best-practices',
  source: 'https://github.com/remotion-dev/skills', title: '让一个想法，动起来。',
  summary: '用代码制作视频，用动画展示技能。',
  description: '一支 44 秒的 Remotion 教程：从安装、需求和分镜，到图片运镜、动态标题、镜头转场、音乐字幕与画幅适配。每段 4 秒，直接播放可编辑的 React 动画。',
  model: 'GPT-6 Astra Medium', date: '2026-10-26', tags: ['代码视频', '动态图形', '音乐与字幕'],
  cover: '/cards/remotion-guide/cover.png', artwork: '/cards/remotion-guide/cover.png', config: '',
  results: [{title: '独立打开动画播放器', url: '?video=remotion-guide', kind: 'remotion'}],
  process: [
    {title: '安装 · 把制作规范带进项目', text: '安装项目级 remotion-best-practices，建立独立 Remotion 工程与中文分步教程。'},
    {title: '迭代 · 从文字卡片到动画演示', text: '加入山景视差、推近镜头、动态标题、城市转场、节拍图形、逐词高亮字幕和画幅变化，并将每段统一为 4 秒。'},
    {title: '接入 · 在画廊里播放代码', text: '使用 Remotion Player 直接加载同一套 React 视频源码，支持播放、进度拖动、音量、全屏和章节跳转。'},
  ],
  reflection: '只有文字切换容易像幻灯片。让用途成为实际动画，再用节奏、音乐和音效串联，才能清楚展示这个技能可以做什么。',
}, {
  id: 'algorithmic-art-004', number: '004', skill: 'algorithmic-art',
  source: 'https://github.com/anthropics/skills/tree/main/skills/algorithmic-art', title: '让规则，生长成风景。',
  summary: '三种算法，三幅可以交互的生成艺术。',
  description: '用 algorithmic-art 探索流动的粒子、相遇的波与递归生长的植物。切换作品，调整参数和色彩，让每一次运算生成不同的风景。',
  model: 'GPT-6 Astra High', date: '2026-10-28', tags: ['生成艺术', '交互实验', '创意编程'],
  cover: '/cards/algorithmic-art/cover.png', artwork: '/cards/algorithmic-art/cover.png', config: '',
  results: [
    { title: '打开三个交互作品', url: '/demos/algorithmic-art/index.html?piece=flow', kind: 'demo' },
    { title: '流绸 · 粒子流场', url: '/cards/algorithmic-art/cover.png', kind: 'image' },
  ],
  process: [
    { title: '流绸 · 看见流动', text: '将粒子放入不断变化的向量场，用细线累积流动的轨迹；按住画面可拨动附近流线。' },
    { title: '相织 · 波的相遇', text: '用多个波源的相位叠加生成干涉纹样，调整波源数量、间距、频率与颜色。' },
    { title: '枝语 · 递归生长', text: '让枝条逐层分裂、生长和长叶，种子与分枝参数共同决定每棵植物的形态。' },
  ],
  reflection: '同一组规则可以生成许多不同的作品。保留种子与参数，让喜欢的结果可以重现，也让探索过程成为作品的一部分。',
}, {
  id: 'chimera-bohemian-005', number: '005', skill: 'CHIMERA',
  source: 'https://github.com/jamesondh/chimera-vocal-synth', title: '让声带，被看见。',
  summary: '四声部的物理建模人声，和一张能看见口腔的 3D 脸。',
  description: '把 CHIMERA 的 HumanFrame 与原始 anatomy3d.ts 接起来，渲染《波西米亚狂想曲》51 秒四声部段落：四个头各自按歌词与节奏摇摆，演唱时以口腔为中心放大，休止时缩回。成片 1080×1920、60 fps，并配套 9:16 / 3:4 / 4:3 封面。',
  model: 'DeepSeek-V4.1-Flash High', date: '2026-11-20', tags: ['物理建模', '3D 解剖', '人声可视化', '代码视频'],
  cover: '/cards/chimera-bohemian/cover.png', artwork: '/cards/chimera-bohemian/cover.png', config: '',
  results: [
    { title: '千本樱 · CHIMERA 初音风格调音', url: '/demos/chimera-miku/senbonzakura/preview.html', kind: 'demo' },
    { title: '下载千本樱口型动作', url: '/demos/chimera-miku/senbonzakura/yyb-mouth.vmd', kind: 'link' },
    { title: '下载 YYB 十周年初音口型动作', url: '/demos/chimera-miku/yyb-10th-mouth.vmd', kind: 'link' },
    { title: '播放 3D 人声可视化', url: '/cards/chimera-bohemian/video.mp4', kind: 'video' },
    { title: '9:16 封面', url: '/cards/chimera-bohemian/poster-9x16.png', kind: 'image' },
    { title: '3:4 封面', url: '/cards/chimera-bohemian/poster-3x4.png', kind: 'image' },
    { title: '4:3 封面', url: '/cards/chimera-bohemian/poster-4x3.png', kind: 'image' },
    { title: '下载 1080p60 MP4', url: '/cards/chimera-bohemian/video.mp4', kind: 'link' },
  ],
  process: [
    { title: '解剖 · 从 HumanFrame 到原版 anatomy3d', text: '把 CLI 导出的 100 Hz 几何、17 个 articulator 与 rest 姿态接进原版 anatomy3d.ts，让气道、舌、唇和声带按真实发声数据扫成 3D。' },
    { title: '动作 · 每个声部唱自己的词', text: '用 syllables 把歌词对到音符，再按词首、延音、重音、时值和休止生成每个声部独立的 nod/tilt；不是共享的节拍正弦。' },
    { title: '呈现 · 竖屏四卡片与三种封面', text: '排成头1 头2 / 数据1 数据2 / 头3 头4 / 数据3 数据4 的竖屏卡片，演唱时缓入缓出放大口腔，停止缩回；再用代码生成 9:16、3:4、4:3 封面。' },
  ],
  reflection: '把一段歌拆成几何、遥测、动作和排版后，最容易忽略的是“停”的时刻：休止时缩回全头，反而让下一次开口更有重量。',
}] satisfies GalleryEntry[];
entries.sort((a, b) => {
  const position = (entry: GalleryEntry) => entry.id === 'anatomy-leica-m3-006' ? 2.5 : Number(entry.number);
  return position(a) - position(b);
});
