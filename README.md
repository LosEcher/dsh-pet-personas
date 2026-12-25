# dsh-pet-personas

> **非官方**：个人桌宠形象实验，不含任何厂商官方素材，也不代表其立场。
> 参考原图（`ref/`）**刻意不入库**，原因见 [ASSETS.md](ASSETS.md)。

DSH 助手形象（persona pack）的**唯一真源**：SVG 形象 + 状态映射 + 浏览器 demo。

`demo.html` 可以直接预览 SVG 和 PNG 图集。`dsh-os-seams` 的 `/os-seams/pet-atlas` 路由读取 WebP 和 JSON，Web 浮层通过 `scripts/gen-persona-assets.mjs` 内嵌同一套图集。改图后先跑 `npm run atlas:all` 和 `npm test`，再跑 `npm run gen`，最后在 `dsh-os-seams` 里跑 `npm run build`。

## 布局

```
avatar-state.mjs        状态 → 表情/姿态/class 的唯一映射（纯函数，9 用例）
personas/*.svg          2 个形象，每个 120×120，含 happy/worry/confused/focused 四表情组
personas/index.json     形象包注册表（label / parts / motion / voice / ipNote）
pixel/art/*-sheet.*     tools/draw-pets.py 从 SVG 分层生成的六态业务图集
pixel/art/cat-behavior.* tools/draw-cat-behavior.py 生成的原创动作候选图集
persona.css             demo 用样式（浮层里有自己的等价样式）
src/pet-motion.mjs      空闲动作调度、折返逗猫、SVG 视线弹簧（GAZE / gazeAim / createGaze / followCat）
src/pet-stroke.mjs      指针笔划 → 情绪动作（createStroke / strokeAllowed；事件 pet.dizzy / pet.purr）
src/sprite-player.mjs   图集播放器（区间栈 + oneshot + sticky；oneshot 含 pet.poke / pet.dizzy / pet.purr）
demo.html               本地预览：像素图集 / SVG、状态模拟与尺寸切换
test/*.test.mjs         映射/结构/注册表 + 状态图守卫 + 闸门 + 帧节奏/像素 + CSS 契约 + 语气/事实
preview-*.png           浏览器实测截图
```

## 形象清单

[查看鲸尾少女和黑猫栗子的同屏动画](pixel/art/pets.preview.gif)

| id | 形象 | 特征 |
|---|---|---|
| `cat` | [黑猫栗子](pixel/art/cat-sheet.preview.png) | Cindy 聊天黑猫，白眼、红项圈、银铃和下垂弯尾，29 帧 |
| `whale-maid` | [鲸尾少女 · DeepSeek 娘](pixel/art/whale-maid-sheet.preview.png) | 半身坐姿、白褶发箍、蓝色卷发、侧鳍与右侧分叉鲸尾，抱鲸入眠，24 帧 |

鲸尾少女按本地 `ref/DeepSeek Whale Maid Character Sheet.png` 的 Q 版设定和 `ref/Pixel Whale Maid Sprite Sheet.png` 的待机首帧重绘。半身动作构图参考 [GHSYES](https://github.com/GHSYES/dsh-whale-girl-pet)，双手收在下巴下方，尾鳍从右侧伸出。栗子使用 Cindy 聊天输入框上方的 WinterCatArt 原画，改编说明见 [素材授权](ASSETS.md)。两套图集各有 4 个空闲动作和 4 个互动动作。

鲸尾少女沿用 `whale-maid`。造型参考社区公开设定集 [DeepSeek Whale-chan](https://github.com/Neko3000/deepseek-whalechan)（深海蓝→青渐变卷发、鲸鳍耳、呆毛、海军蓝女仆装、白围裙鲸纹、金线装饰、鲸尾）；仅引用设定特征并自绘，未复用其图片资产（其第三方素材说明明确不授权把参考图提交给生成服务）。也参考了 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 的发色与侧鳍方向，以及 [AI 娘设定图集第 03 号](https://github.com/lmy414/ai-chan-sheets/tree/HEAD/设定图/03_DeepSeek娘_鲸鱼娘) 的尾鳍轮廓。角色非 DeepSeek 官方形象；仅作个人非商业使用。

两款角色都从本仓分层 SVG 生成透明图集。`dsh-os-seams` 每次显示一个角色，气泡使用本地文案。`dsh-pet` 支持多个实例各自播放 WebM，按实例设置自动碎碎念。

### 栗子的冬装和互动

在 `dsh-os-seams` Web 浮层双击打开宠物设置。栗子可选自动（本地 12 月）、日常或圣诞。空闲时栗子会跟随指针转动视线，轻触可摸头、蹭脸或踩奶。鼠标在栗子身上左右折返会逗它出爪，拖动时会蹬腿，松开后回弹。空闲入睡前会打哈欠，鼠标进入挂件会叫醒它。圣诞期间还会接雪花，睡着时头顶和背上积雪，醒来时抖落。

`npm run atlas:all` 从同一份栗子原画生成 `cat-sheet.reactions.webp` 和 `cat-sheet.winter.webp`。前者存放扑爪、悬空、哈欠和伸展，后者按业务、空闲和互动三组逐帧对齐。偏移记录在 `cat-sheet.atlas.json` 的 `winter` 中。[查看冬装和互动帧](pixel/art/cat-sheet.winter.preview.png)。

DSH OS 桌面和同源 Web 浮层共享栗子的装扮偏好。按 Shift 点击桌面伙伴可切换形象。

### 指针互动：弹簧视线与笔划动作

- **视线/次级运动（`src/pet-motion.mjs`）**：`followCat(svg)` 保持原签名（返回 stop），内部用 `createGaze()` 的弹簧机替换一次性的 tanh 写入——头部/眼组一阶弹簧 τ≈55ms，头身/躯干二阶弹簧（稍欠阻尼、滞后），耳/尾由「头–躯干时差」再过一阶低通跟摆；近场（精灵面部附近）偏转增益更大。指针静止后自动停表；`prefers-reduced-motion` 下完全不驱动（保持静态）。纯函数 `GAZE / gazeAim / createGaze` 可单测。
- **笔划识别（`src/pet-stroke.mjs`）**：纯函数 `createStroke().add(x, y, t)` 吃指针采样，识别两类折返：快速笔直乱划 → `pet.dizzy`，慢速带弧度画弧 → `pet.purr`。自带安静期（360ms 断链）、冷却（1600ms）、采样步长/时间倒流保护。`strokeAllowed(status, {reduced})` 只在 `health=ok` 且未 reduce-motion、挂件可见时受理。
- **接入**：两类事件写在 `src/sprite-player.mjs` 的 `DEFAULT_TABLES.oneshot`（`pet.dizzy → alert` 行、`pet.purr → happy` 行，借现有行放一次就回落，不进区间栈、不改 sticky、不加图集行）；`avatar-state.mjs` 的 `deriveAvatar(status, { stroke })` 只多返回 `petAction`，不改 health/activity/approval 与表情。
- **接线层（`src/pet-stroke.mjs` 的 `createStrokeBinding`）**：把 pointermove（passive、只读）→ 过滤（只认 mouse、未按键、页面可见、`canFire()` 门槛）→ 喂 `createStroke` → `onEvent` 这段写成一份可单测的绑定；`stop()` 幂等移除监听并重置。
  - Web 浮层 `dsh-os-seams/src/client/useSpritePet.mjs`：每个 player 挂一次，门槛 = 挂件可见、`health=ok`、非 reduce-motion、未拖拽/未开面板/未在输入、未睡；触发时清掉当前 idle 小动作/反应后 `player.applyEvent(event)`，卸载/换 player 时 `stop()`。
  - DSH OS 桌面 `dsfolder/dsh-os/js/pet-sprite.js`（浏览器全局副本 `js/pet-stroke.js` / `js/pet-motion.js`）：只在 `idle + 可动 + 可见 + 非 reduce-motion + 无弹窗` 时受理，触发后借现有图集行 `flash` 放一次再回当前状态；全局 pointermove 同时驱动弹簧视线（精灵 ±1.2px 轻微倾斜，rAF 收敛自停，隐藏/减少动效/拖动/弹窗时复位）。
- **demo 怎么验**：`python3 -m http.server 8791` 打开 `demo.html`。像素模式在页面上快速来回乱划 → 状态变成「需留意」约 1 秒后回落「空闲」；慢速画弧 → 「开心」。切到 SVG 模式选黑猫栗子，移动指针看视线/躯干/耳尾的滞后跟随；勾「减少动态效果」或系统 reduce-motion 后两者都不再驱动。

### Windows 圣诞栗子候选包

运行 `npm run cat:winter:dsh`，用 rsvg-convert 和 Pillow 按 512 像素渲染分层原画和冬装，再用 FFmpeg 生成 14 段透明 VP9 WebM。将 [配置](pixel/art/cat-winter-dsh/cat-winter-config.json) 和同目录的 `cat-winter-animation/` 平铺到 `DSH_HOME/dsh-pet/pet/`，重载 dsh-pet 后可在设置里切换。默认 `display: none`，仅在 Windows 桌面使用时选 `desktop`。点击、拖动和菜单睡眠分别使用扑爪或开心、悬空、哈欠→睡觉→伸展。工作联动默认关闭，待确认帧作为备用素材保留。

## 原创行为猫

`pixel/art/cat-behavior.*` 是一套独立的动作候选素材，不替换现有 `cat-sheet` 的业务状态契约。
它只用 Pillow 基础图元重绘，包含 `idle`、`walk`、`run`、`crouch`、`stretch`、`groom`、
`sleep`、`pounce`、`alert`、`yawn`、`knead`、`tail-flick` 十二种动作，透明像素图集和逐帧时长都由
`tools/draw-cat-behavior.py` 生成。动作类别和节奏参考桌宠常见行为与公开项目的状态机思路，
没有复制 CatSet、VS Code Pets 或其他第三方图片。

先看 [窗台散步](pixel/art/cat-behavior.window.gif)，再用 [十二种关键姿态](pixel/art/cat-behavior.preview.png) 或 [逐帧动画](pixel/art/cat-behavior.preview.gif) 校对素材。
窗台是离线编排的循环预览，背景不写入透明图集。`WINDOW_SEQUENCE` 的正数代表向左播放的次数，负数代表镜像向右。
`states.*.advance[i]` 是第 `i` 帧结束后的前进量，按 `显示宽度 / motion.unitsPerCell` 缩放；默认朝左时减去位移，镜像时加上。
`motion.ground` 是从格顶算起的落脚基线，单位同上。弹跳高度已画在帧里，不再平移整张图。
最后一行依次展示张嘴再收回的哈欠、两只前爪交替下压的踩奶和尾尖上挑再回落的甩尾。
安装 uv 后可运行以下命令；已有 Pillow 的环境可直接用 `python tools/draw-cat-behavior.py`。

```bash
npm run cat:behavior
npm run cat:behavior -- --coat mist --output cat-preview
npm run cat:behavior:dsh
node --test test/cat-behavior.test.mjs
```

`--coat` 可选 `honey`（默认蜜橘）、`mist`（雾蓝）、`cocoa`（可可）。后两种会在文件名中追加毛色，
不覆盖默认图集。修改 `COATS` 调色、`TIMINGS` 调整毫秒时长，动作几何由 `cat_frame` 绘制。
这套图集先用于动作预览；DSH 候选包另行保持隐藏，不会覆盖 Windows 上现有的 `maodie` 橘猫。

`npm run cat:behavior:dsh` 需要 `ffmpeg`（支持 libvpx-vp9）和 `ffprobe`。导出器按原稿累计时间
生成 25 fps 透明 WebM，检查每个动作时长误差不超过 20 ms，并逐帧解码检查透明背景与不透明主体。
`pixel/art/cat-behavior-dsh/` 中的 manifest 记录原画帧数和毫秒时长，不是编码帧数。
安装时把 `cat-behavior-config.json` 和 `cat-behavior-animation/` 平铺到 `DSH_HOME/dsh-pet/pet/`。
蜜糖默认 `display: none`；不覆盖 `maodie`，人工预览后再决定是否切换。

旧角色偏好回退到鲸尾少女。
挂件使用 96×96 的图集单帧，按 48 CSS 像素显示时适配 2× 屏幕。

## 复跑

```bash
npm test
python3 -m http.server 8791        # 然后开 http://127.0.0.1:8791/demo.html
```

预览页使用模拟值，不连接桌面浮层。像素模式按图集的 `cell`、`row` 和 `durations` 裁帧，
可切换尺寸、预览睡眠；点舞台上的宠物可看交互反馈。切到 SVG 后可对照注册表中的形象和输入表情。
系统或页面开启减少动态效果时，图集停在当前状态首帧，SVG 保留静态姿态。

## 约定

- 表情只能由 `health` 决定：`ok→happy / attention→worry / unknown→confused`；
  **unknown 永不 happy**（点一下也不行），缺字段一律 unknown。
- **「判不了」在播放器里是一层常驻覆盖**（`status.unknown` → `sticky`），不是一次性动作：
  否则没有任何事件能进入 atlas 的 `unknown` 行，宠物会画成 idle 的"睁眼在岗"。
  `test/state-graph.test.mjs` 用纯数据守住四件事：表引用的 state 在图集里、每个 state 都可达、
  每个 opener 都被 close 收、sticky 一定有清空入口。
- 交互只改表现：hover 抬升、点击气泡、`prefers-reduced-motion` 下无位移。
- **帧节奏有唯一真源**（`pixel/art/pet-cadence.json`）：`tools/draw-pets.py` 把时长写进
  `*.atlas.json`。鲸尾少女的待机、打字、警示、睡眠、开心和未知分别有 8、4、2、4、5、1 帧。
- **引用的帧必须非空**（`test/atlas-cadence.test.mjs` + `test/png-alpha.mjs`）：零依赖读 PNG alpha，
  断言①每状态引用的列非空、②非空列必须被引用。起因是 `unknown` 第二格 α=0 而 durations 走了两帧 ⇒
  宠物在"判不了"状态下**每 1.94 秒消失 140ms**。读像素用自带的 Node 解码器，不依赖本机装了哪个 venv。
- **动效属性归属表**（`persona.css` 顶部注释 + `test/persona-css.test.mjs`）：pop 只动 `scale/opacity`，
  状态动效只动 `translate/rotate`，朝向只动 `transform`。旧写法里 `[data-state] .av-sprite` 的
  `animation` 把 `.av-sprite` 的 pop **整条覆盖**（4 个状态从来没有过渡动画），现在每个状态规则都必须
  带 `var(--av-pop)`，且由测试机械咬住。
- **朝向**：拖拽时按水平位移方向写 `--av-face:-1`，`.av-sprite { transform: scaleX(var(--av-face,1)) }`
  （照 vscode-pets 的 faceLeft/faceRight；带 6px 死区，手抖不翻身）。
- **语气层与事实层分开**（`src/pet-voice.mjs`）：状态 → 宠物口吻的句子，但**句子里出现的数字/工具名/次数
  必须来自传入的 `facts`**（`tools` / `runningSessions` / `failingRuns` / `sustainedMs` / `approvalPending` /
  `night`）；事实缺席就整段去掉，不留"手上是 "这种空壳，也绝不猜一个数填上。unknown 永远不许安慰。
  - **风格**：`persona` 决定用词习惯（鲸尾少女和黑猫）；**语气档** `tone` 三档
    `auto`（跟形象）/`plain`（只报事实、不演）/`playful`（加称呼与语气词）。任何档位下**事实不变**。
  - 轮换靠 `seq` 不靠随机 ⇒ 可断言（给定 seq 得到确定句子）。
- **播报只说此刻的事，不滚累计账单**（2026-12-16，参考 `PC2005-cloud/dsh-pet` 的工作状态行/通知）：
  常驻标题讲现在哪一段没过、哪个任务在跑、在用什么工具（如「正在跑 bash」「机队 1 台版本不对」）；
  「已 N 天没有一次通过」「其中 M 次没判成」进 detail / 面板；完成与出错是一次性播报；
  要人拍板的（审批/等待回应）排第一；没有事实就闭嘴，不编数字。
- **警示与打字**：`alert` 两格表示不同严重度（`！`/`！！`），按事实选列；`busy` 四帧是连续打字动作，循环播放。
- **闸门只管一次性动作，不改事实**（`src/pet-gates.mjs`）：
  `admitsAlert` 要求"这次失败站够久"（默认 2 分钟；拿不到时长则要求连续两条）才配弹
  ——单次采样不足以下结论；`createReactionGate` 让相邻反应有间隔、同一动作有冷却。
  **区间事件（task.start/task.end…）永不过滤**：漏一条 task.end，状态栈就再也弹不回去。
- **栗子动画**：从 `personas/cat.svg` 取头、尾、双爪与表情，合成待机 10 帧、敲键 4 帧、警示 2 帧、
  趴睡 6 帧、开心 6 帧和未知 1 帧。节奏取 `pet-cadence.json` 中的 `catDurations`，未指定时用通用 `durations`。
  安装 Pillow 和 `rsvg-convert` 后跑 `npm run atlas:all`，再跑 `npm test` 验证节奏、空帧与体积。
- 新增形象 = 加一个 `personas/<id>.svg` + `index.json` 一条 + `avatar-state.mjs` 的 `PERSONAS`；
  `index.json` 与 SVG 不一致会让**插件生成期**直接失败（这是刻意的）。
