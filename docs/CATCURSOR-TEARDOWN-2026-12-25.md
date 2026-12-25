# Cat cursor（catcursor.space）动画实现拆解与桌宠复用清单

- 日期：2026-12-25
- 范围：只读拆解 https://www.catcursor.space 与子站 playground（https://cat-cursor-xi.vercel.app/），对照本机 `dsh-pet-personas`、`dsh-family`（vendored `dsh-pet` 0.4.14）、`vscode-pets`、`dsplugins/dsh-os-seams`、`dsfolder/dsh-os/js/pet-sprite.js`。
- 性质：学习参考。**未**购买/下载/运行对方的 Windows/Mac 安装包，**未**复制其代码或美术素材进本仓库。站点 footer 与 app.js 头部均声明 © 2026 Bitan，禁止复制、转售、分发。下文只引用为分析所需的少量标识符与数值。

## 0. TL;DR

1. catcursor.space 是**营销页 + 网页 demo**，产品本体是 $5 一次性买断的 Windows/Mac 原生桌面应用（Polar 结账链接）。网页 demo 把同一只猫做成**光标替身**：网页内 `cursor:none`，一个 440×440 透明 Canvas 跟着指针走，猫按指针速度/停留/点击/滚轮/笔划自动在 16 个状态间切换。
2. 它的动画**完全程序化、零素材**：无 fetch、无图片、无图集、无视频、无第三方库。架构是自研的**3D 骨架姿态 → 22° 仰角投影 → Canvas 2D 绘制**，躯干用 SDF 标量场 + marching squares 取等值线（先取外扩轮廓填白贴纸描边，再取本体轮廓填毛色），眼/嘴/耳/须/条纹作为投影贴花画在上面。所有动作是 `duration + 帧数 + 纯函数 pose(t)` 定义的 16 段 clip，不是关键帧文件。
3. 物理与手感的关键不是"攻击性"的弹簧，而是**分层时间常数**：位置指数逼近（τ=0.1s，限速）+ 头部/视线弹簧（τ≈55ms）+ 躯干二次弹簧（k=300, c=17）+ 步态相位（步幅随速度拉伸 1.32–1.8、run 有腾空期）+ 腿的落步预测/摆动 + 速度滞回状态机（walkOn 20 / walkOff 9 / runOn 185 / runOff 130）。
4. 对我们最有用的不是它的渲染器，而是：**光标跟随的分层弹簧/视线映射**、**速度驱动的步态滞回 + 步幅拉伸**、**笔划手势识别→情绪动作**、**随机 idle 调度表**、**拖拽/悬空/回落**的交互时序。我们的 `dsh-pet` Electron 运行时已经解决了 native 桌宠壳的难点（整窗穿透 + 命中区翻转、多屏 hull、DPI 线性化、置顶看门狗、位置 `instant/spring/line` 与抛掷协议），缺的是连续/参数化动作与"跟指针走"这一层。

## 1. 取证方式与证据边界

| 证据 | 内容 |
|---|---|
| HTTP | `GET https://www.catcursor.space` → 200，`server: Vercel`，`content-length: 52132`，单文件 HTML（内联 34 KB CSS，含 base64 woff2 字体），仅 1 个外链脚本 `app.js`（88469 B）；`favicon.svg` 778 B；`og:image` `share.png` 47026 B |
| 页面源码 | `<canvas id="big">`（主演示）、`<canvas id="cursor" hidden>`（光标猫，`position:fixed;width:440px;height:440px;z-index:10;will-change:transform`）、`<div id="dot" hidden>`（16px 白环黑点，替代系统光标）、`html.live *{cursor:none!important}`、`canvas{pointer-events:none}`、`#cursor{transition:opacity .12s}`、`:is(#cursor,#dot).shy{opacity:0}` |
| 外链 | 下载按钮 → `buy.polar.sh/polar_cl_…`（Windows / Mac 两个 checkout）；「Playground」→ `cat-cursor-xi.vercel.app`；打赏 → buymeacoffee；作者 X `@bitan_builds` |
| 子站 | `cat-cursor-xi.vercel.app` 也是 `app.js`（706 KB，多出 sound 合成 AudioContext×2、Sprite sheet 视图、8 方向、逐帧 scrub、速度档、`Show bones` 骨骼调试、Mechanism 标签页） |
| 实测渲染 | macOS headless Chrome `--screenshot` 打开营销页：`#big` 画布画出黑猫（圆黄眼、白色贴纸描边、长尾），页面布局与源码一致（截图留在本机临时目录，未入库） |
| 静态取证 | `app.js` 中 `fetch(` / `XMLHttpRequest` / `new Image` / `createImageBitmap` / `decodeAudio` 出现次数均为 **0**；营销页 `AudioContext` 0 次、playground 2 次 |
| 边界（推断，未证实） | 原生安装包内部实现（是否 Electron/Tauri、是否同一个 `CatController`、系统级改光标方式、多屏/DPI 策略）**未取证**。站点公开的 `CatController.create().attach(window).setBounds(w,h)` API 以 `window`/`document` 为参数，说明这套控制器设计上可被浏览器或内嵌 webview 复用，但原生壳的具体选型只能算推断。 |

## 2. 它到底是什么

- **营销页**：纯静态（Vercel）。页脚声明名称/应用/美术/动画/代码归 Bitan。$5、pay once、no subscription；功能文案：walks / swats / rolls / naps / meows、可改毛色和尺寸、可选音效、可暂停。
- **Playground**：同一引擎的展示工坊，能看 Sprite sheet（同一套 rig 程序化渲染出来的逐帧"图集"，可按 8 方向、改速度、逐帧拖动、叠加骨骼点），说明对方产品管线是「参数化 rig → 预渲染/实时渲染」双形态。
- **原生 app**：从两个 Polar 结账链接看是 Win/Mac 桌面程序，打开后替换系统指针。本站网页 demo 是它的"网页版试玩"，不是 app 本体，也**不会**写到操作系统光标层。

## 3. 渲染管线（全部已证实）

### 3.1 模块切分（`app.js` 暴露在 `globalThis` 的五个模块，均带 `module.exports`，可被 Node 单独加载）

| 模块 | 职责 |
|---|---|
| `CatPose` | 姿态数据结构 `make/rest/merge/lerp/wrap`。21 组通道：`root{x,y,z,yaw,pitch,roll,pivotY,squash}`、`pelvis/chest/head{x,y,z,roll,…}`、`earL/earR{pitch,splay}`、`legFL/FR/BL/BR{x,y,z,curl}`、`tail{lift,side,curlUp,curlSide,wave,phase,ground}`、`eyes{open,lookX,lookY,happy,dizzy,phase}`、`mouth{open}`、`spinner{alpha,phase}`、`shadow{alpha,scale}`、`fx{zzz,hearts,stars,impactL,impactR,purr,meow,loud,boil,phase}` |
| `CatRig` | 软件渲染器。`draw(ctx, pose, opts)`，固定仰角 `elev:22°`，`head:0.8, headPull:0.85`；对骨架做投影后画椭圆/贝塞尔；输出白描边 + 毛色两遍轮廓 + 条纹/rim 光/眼睛/嘴/胡须/道具/浮字；`project/addAnimal/ANIMALS/COATS/COLORS/solve/drawFx` 也被导出 |
| `CatClips` | 16 段动画 clip（表见 §4.1），每段 `{label,duration,loop,frames,pose(t, dir)}`，`pose` 是纯函数 |
| `CatController` | 状态机 + 物理 + 输入（`create(opts)`，返回 `attach/update/pointerMove/press/scroll/meow/grab/drop/trigger/setBounds/setScale/setReducedMotion/setLoading/on/state`）；`TUNE` 是一张手感参数表 |
| 页面胶水（IIFE 尾部） | 两个画布的 rAF 循环、DPR 处理、`prefers-reduced-motion` / `hover:none` 闸门、pointermove 桥接、resize |

### 3.2 姿态插值

- `CatPose.lerp(a, b, t)` 逐通道线性插值；只有 5 个通道被标为**周期量**用最短弧 wrap：`root.yaw, root.roll, root.pitch, head.yaw, tail.phase`。相位/眩晕/旋转类通道（`eyes.phase, fx.phase, spinner.*`）不参与插值。
- 状态切入时有过渡：clip 切换用 `easing` 时长（0.10–0.34s），`t = min(1, t + dt/0.2)` 的 smoothstep 混入；同时记录 `prevPose`，避免跳帧。
- 角度量在叠加时 clamp：`head.yaw += w * clamp(...)`；`eyes.lookX/Y` 夹在 [-1,1]。

### 3.3 轮廓：SDF + 等值线

- 身体（骨盆→胸→颈→头）由一串**胶囊/椭球 SDF 并集**构成 3D 标量场；腿、耳、尾则是独立的 3D 链段。
- 每帧只在实际着色范围内采样：网格步长自适应（`scale > 3 ? .55 : clamp(3.2/scale, 1, 1.25)`），缓冲用 `Float32Array` 复用，不每帧分配。
- 用 marching squares 在屏幕上取两条等值线：
  1. `Ee.outline`（≈3.1）外轮廓 → 填**贴纸白** `#F6F6F3`（视觉上的粗白描边）；
  2. `0` 等值线本体 → 填毛色（黑 `#050505`，橘 `#EE8E35`，条纹 `#C55F14`）。
- 再用 `ctx.clip()` 限制条纹/高光/阴影的绘制范围；之后按深度顺序画眼睛、嘴、胡须、耳内、尾巴、道具、FX（前后两层 `layer:'back'|'front'`）。
- 线条自带**手绘抖动**：`inkLine` 沿路径按 `fx.phase`/`fx.boil` 做正弦抖动，半径受线宽调制（"手绘 boil"）。这是它看起来像动画贴纸而不是矢量图的主要原因之一。
- 光源：`rim` 边缘光来自 `#414141`，阴影投在 22° 地平面上的椭圆，`shadow.alpha/scale` 随跳起衰减（`alpha*=.985` 等）。

### 3.4 画布与 DPI/性能

- 两个 canvas 都 `pointer-events:none`，用 `getContext('2d')`。
- DPR 封顶：`Math.min(devicePixelRatio || 1, 2)`，`ctx.setTransform(dpr,0,0,dpr,0,0)`，`width/height` 设为 `round(clientWidth*dpr)`；尺寸不变时不重设。
- `#cursor` 画布固定 440×440 CSS px（覆盖猫+阴影+气泡+FX 的活动范围），每帧只重绘这一块；位置用 `translate3d(round(x)-220, round(y)-300, 0)`，`will-change:transform` 交给合成器。画布本身不移动，只平移。
- `#big` 画布高度 `clamp(300px, 64vh, 680px)`，是同一套 `CatRig.draw` 的静态展示（每帧按 `min(1-exp(-dt/0.1))` 追踪指针做头/眼偏转 + 随机段落调度）。
- 单 rAF 全局循环驱动两个画布；`dt = Math.min(0.05, (now - last)/1000 || 0.016)`。
- 事件全部 `{passive:true}`；`pointermove` 用 `getCoalescedEvents()` 逐点喂历史；历史缓冲上限 400 点（超限切掉前半）。
- 停用条件：`prefers-reduced-motion: reduce` → 不建控制器、只画静态猫；`hover:none`（触屏）→ 不接管；页面 `hidden`/`blur`/`pointercancel`/`pointerleave` 重置手势与控制器；链接 hover 时 `#cursor` 透明（把系统手型指针交还给浏览器）。
- 多屏/DPI：网页端只做视口内 `clamp(0..innerWidth/innerHeight)`；`setBounds(w,h)` + `setScale(s)` 是留给宿主（例如原生壳）的接口，网页 demo 未用。

## 4. 动画、物理与交互（已证实）

### 4.1 Clip 表（16 段，全部程序化 pose）

| clip | 时长 | loop | frames | 触发 |
|---|---|---|---|---|
| `idle` | 4.0s | ✓ | 32 | 默认；静止/慢速 |
| `walk` | 0.72s | ✓ | 16 | 速度 > walkOn(20) 且 < runOn(185)；带 `strideLength` |
| `run` | 0.44s | ✓ | 12 | 速度 > runOn 持续 ~70ms 且非拖拽；带 `strideLength` |
| `sit` | 4.0s | ✓ | 32 | 空闲 1.0s 后；loading 结束时复位 |
| `loading` | 3.2s | ✓ | 32 | 宿主可 `setLoading(true)`（加载旋转题花 + spinner） |
| `lieDown` | 2.1s | ✗ | 32 | `sit` 后 2.2s → 自动接 `sleep` |
| `sleep` | 3.6s | ✓ | 32 | lieDown 完成 |
| `wake` | 2.8s | ✗ | 42 | 指针靠近/移动超过 wakePx；有 `riseAt=.35` 提前结束点 |
| `pawLeft` / `pawRight` / `pawBoth` | .42/.42/.52s | ✗ | 16/16/20 | 左键 / 右键(或 Ctrl+点击) / 中键；有 `hit` 命中时刻 + `reach` 前扑偏移 |
| `spinFall` | 3.6s | ✗ | 48 | 笔划识别为 "hard"（快速直线往复） |
| `purr360` | 2.6s | ✗ | 40 | 笔划识别为 "soft"（慢速弧线往复） |
| `stretch` | 2.8s | ✓ | 24 | 宿主 `trigger('stretch')` |
| `meow` | 1.1s | ✗ | 28 | 宿主 `trigger('meow')` / 公开 `meow(loud)` API / 键盘音量加键（`VolumeUp`） |
| `roll` | 0.64s | ✓ | 24 | 滚轮或触摸滚动（非 ctrl 的 wheel）；方向与速率由滚动量累积 |

随机 idle 调度（仅在控制器 `sit/idle` 且无输入时）：从 `Jn` 表里连续抽样（避开上一项；表内有 `pawLeft/pawRight`、`pawBoth`、`roll`、`purr360`、`spinFall`、`stretch`、`meow`、`lieDown→sleep→wake` 序列），每段 `idle` 时长在 `(1.5+rand*2)/duration` 之间随机（即 1.5–3.5s）。表中的第二个数字（如 `roll` 旁的 3）是写法上保留的权重位，抽样代码未使用。

### 4.2 跟随物理（`CatController` 的 TUNE 关键值）

```
tow .026   towMax 34   back 200   backLag .06   lead [.045,.115]   look .12
turn 21    turnMax 17  dash .3    jumpPx 150
walkOn 20  walkOff 9   runOn 185  runOff 130   walkRate 3.5  runRate 4.6
stretch [1.32,1.8]     ease {walk:2.4, run:2.9}
stepAt 9   stepMax 17  settleAt 2.2
sitAfter 1 sleepAfter 2.2 faceAfter .5  wakePx 5  runWakePx 26  fastWake .26
roll {rate:[1.15,3], px:[250,4500], quiet:.16, finish:3.3, up:.9, demo:1.6}
touchLift 44  tapMs 260  longPressMs 480  slop 10   // tapMs 定义未使用（调参残留）
```

- **坐标**：指针 (x,y) 被映射为屏幕空间 `(x, y)`；猫本体位置 `Le`、速度 `Te`；朝向 `n`（yaw，弧度）、角速度 `s`。身体/头部/脚的 3D 姿态再叠加 yaw。
- **位置跟随**（分三段）：
  - 远距离（> 半径 Q）：`C = clamp(dist*exp(-dt/tow), 0, towMax)` 的指数趋近，`Le` 沿指向指针方向走 `dist - C`；
  - 近处（dist ≤ Q）：`back` 项是**从指针处被推开的软边**，系数含 `backLag`（0.06s 一阶延迟）与朝向对齐项（背对时力更大）、`0.92*ke(260,700,a)` 高速时衰减，属于"指针靠近会被顶着走"的手感；
  - 被拖拽/`grab` 时直接切换为被抓位置，带 0.3s 平滑跟随（`ne` 的角速度限幅）。
- **朝向**：目标 yaw = 指向指针的方向（滞后 `lead` 0.045–0.115s，速度越高前瞻越远）；`turn` 是二阶弹簧（`A = X*X*U - 2*X*s`，X=21，限幅 ±17 rad/s），跨 ±π 用最短弧；方向反转时有"反向刹车"（`ge(U)>2.4 && v && sign(U)!==v` 加一圈回正）。
- **速度与步态**：平滑速度 `st += (proj_in_forward - st)*(1-exp(-dt/.045))`；`idle → walk → run` 滞回状态机（见上阈值），转向时用 `ke(150,420,a)` 压低步幅；`Tt` 是步态相位，`xe = st/(stride*ease)` 是步频系数（clamp 1..stretch），`run` 时 `Fn` 控制腾空（`airAt(Tt)`）并可把频率放大到 2.7×。
- **步幅相位映射到 pose**：`walk/run` 的 `pose(t)` 查表式参数函数，`xe > 1` 时把腿的 z 偏移往中位压缩，避免大步幅穿模。
- **脚**：4 只脚有各自的支撑点 `Ht[leg]`：`{x,z,y,rx,rz,h,step,down}`。每帧把"脚的实际位置"与当前期望位置比较，若偏移超过 `stepAt(9)`/`stepMax(17)`（跑动 ×1.4）且另一侧无摆动，则起一步：`step = {u, dur, x, z, h}`，摆动用 `h = step.h*sin(π*u)`、落点按身体速度预判（`vel*dur*0.6`，±14 限幅），落定用三次 smoothstep；奔跑时按 `Fn` 指数回缩。这是"滑步"的替代物——猫确实在迈步。
- **次级运动**：`Xn` 是位置滞后弹簧 `{vx,vz,tx,tz,ax,az}`（k=300, c=17，按 4 子步积分），输出给 `pelvis/chest/head` 的 z/e、head.pitch、双耳 pitch；`Ot` 是头部朝向/视线弹簧（`τ=0.055s`）驱动 `head.yaw/roll` 与 `eyes.lookX/Y`；`Mn` 是独立滚转振子（k=210, c=13）驱动 `tail.side/curlSide/curlUp` 与耳朵。
- **尾巴**：12 段链（`tailN:12, tailLen:52, tailR0 4.5 → tailR1 1.7`），`tail` 参数 → 逐段角度偏移 + `wave*sin(phase - 3.6*k)` 沿段递增的行波；`ground` 控制落地贴合；尾巴/耳朵在身体摆动时被 `Xn` 反推。
- **跳跃/瞬移**：指针瞬移超过 `jumpPx(150)` 且时间间隔够 → 重置历史 + 冲击 `Kn()`（dash 速度上限 500–9000）或 `Me` 抛物线跳跃（`x,z` 沿方向 yaw 做圆弧抛物线）；`j(…)` 里还有垂直弹跳 `vt = x * sin(...)`。
- **子步积分**：`update` 把 dt 切成 `ceil(dt/.006)` 个 ≤6ms 的微步，循环调用 `M()` 做位移/角速度积分，避免高速瞬移时穿透或抖动。

### 4.3 交互映射（指针事件）

| 输入 | 动作 |
|---|---|
| pointermove | 更新指针位置与 400 点历史；指针到「触发行走」；瞬移过远触发 dash/跳跃 |
| 左键按下 | `press('left')` → `pawLeft`（向指针方向伸爪），`hit` 时刻发 `hit` 事件 + `impactL` |
| 右键 / Ctrl+左键 | `press('right')` → `pawRight` |
| 中键 | `press('both')` → `pawBoth` |
| 触摸轻点 | 按下 <480ms 且未拖动 → `press('left')` → `pawLeft`（触摸点在 `clientY-44`，即 `touchLift` 44px 的指尖偏移） |
| 触摸长按 | 按住 160ms 后先把指针移到触摸点触发笔划采样；满 `longPressMs`(480ms) 未拖动 → `fe()` → `press('right')` → `pawRight` |
| 触摸拖拽 | 滑移超 `slop`(10px) → 拖拽，按 `touchLift` 补偿喂 `pointerMove`（`grab`），松手 `drop`（腿下垂、影子缩小） |
| 触摸双指 / 三指轻点 | 两指在 300ms 内按下并轻点 → `press('right')`；三指 → `press('both')`（`pawBoth`） |
| 滚轮 / 触摸滚动（非 ctrl） | 累积方向与强度 → `roll`（旋转速率 1.15–3 rad/s 随滚动速度缩放，靠 `quiet` 0.16s 收尾） |
| 键盘 VolumeUp / VolumeDown | `VolumeUp` → `meow(1)`；`VolumeDown/Mute` → `meow(0)`（`loud` 取 0/1，小声版）；面向带音量键的设备 |
| 链接 hover | `#cursor` 变透明，把指针交还系统（不覆盖可点击元素） |
| 页面离开 / 失焦 / 隐藏 | 清理触摸状态、重置手势 |

**笔划识别**（`St.add/read`）：以 2.5px 为最小采样，把指针轨迹分成段（`{len, dur, path, ux, uy}`），只保留折返点；`chain()` 从最新段往前按"长度≥下限、单向性 `path/len ≤ 1.27 + …`、相邻段方向点积 < -0.78、段间 ≤ 60ms"回卷；满足阈值出两类：
- `hard`：≥4 段、总时长 ≤1s、平均长度 ≥55、均速 ≥1100 px/s、每段速度 ≥420、均匀度 ≥0.25 → `spinFall`（转圈摔倒）；
- `soft`：≥3 段、距首次 ≤2.6s、每段 7–200px、单段 ≤360ms、平均速度 40–1100、均匀度 ≥0.3 → `purr360`（呼噜打转）。
识别结果只在"安静期"（`quiet` 0.35s）后才受理，冷却 1.2s；`hard` 需要 `Jt`（未被最近的其它动作打断）。**这是一套把"无意义鼠标乱划"翻译成宠物情绪的输入层——与手势/点击解耦，纯函数可测。**

### 4.4 事件/扩展接口（对你有用）

`CatController.create({x,y,scale,reducedMotion})` 返回对象暴露：
`attach(windowOrElement)`（自动绑定 pointer/键盘/滚动/可见性）、`update(dt)`（返回 `{pose, x, y, scale, state, hotspot, grip, away}`）、`pointerMove(x,y,t)`、`press(side,x,y,t)`、`scroll(dx,dy,t)`、`meow(loud)`、`grab({x,z,g})`、`drop()`、`trigger(name)`（`walk/run/roll/sleep/wake/stretch/meow/loading/sit/spinFall/purr360`）、`setBounds(w,h)`、`setScale(s)`、`setReducedMotion(bool)`、`setLoading(bool)`、`on(event, cb)`（`state` / `hit`）、`state` getter。也就是说它设计成可嵌任意宿主（浏览器、Electron/Tauri 窗口、Canvas 游戏）——这一点让它与"猫是桌面上一枚独立窗口"的架构不同。

## 5. 对照我们已有项目

### 5.1 dsh-pet-personas（真源：SVG 形象 + 状态映射 + 图集）

| 维度 | 现状（有证据） | 与 catcursor 的差距 |
|---|---|---|
| 形象 | `personas/cat.svg`（120×120，4 表情组 happy/worry/confused/focused，分层部件 + `.cat-pose`、`.winter-pupil`、`[data-depth]`）；`whale-maid.svg` | — |
| 状态契约 | `avatar-state.mjs`：三事实 health/activity/approval → face/body/mark/classes，unknown 压过 happy，`reduceMotion` 关位移；`sprite-player.mjs`：区间栈 + oneshot + sticky + 逐帧 durations，`validateTables` 自检 | catcursor 是**动作**状态机（游走/坐/睡/跑/滚/笔划），我们是**业务**状态机。两者可叠加：业务层决定"为什么"，动作层决定"怎么动"；目前 `cat-behavior` 的 12 动作没有进入业务表（README 明确"不替换 cat-sheet 的业务状态契约"） |
| 动画 | 六态图集 `cat-sheet.atlas.webp`（96×96 cell，960×576，逐帧 ms durations；idle/busy/alert/sleep/happy/unknown）；`cat-behavior` 12 动作（含 `advance` 位移 + `motion.ground` 落脚基线、逐帧 durations、`coats honey/mist/cocoa`）；`cat-winter-dsh` 14 段 VP9-alpha WebM，25fps、逐帧透明校验 | 全部是**离散帧**。位移是"每帧 advance[i] 按显示宽度/unitsPerCell 累加"的解析铺排；没有速度反馈、滞回、步幅拉伸、弹簧、脚落点、朝向惯性。姿态间没有参数化插值 |
| 跟随/视线 | `src/pet-motion.mjs`：`followCat(svg)` 用 `tanh(dx/57..110)` 把指针映射为 `[data-depth]` 的 `translateX/scaleX` 与瞳孔 `cx/cy`（每帧 rAF 一次）；`petCat()` 用 WAAPI 做摸头/蹭脸/踩奶局部关键帧；`createLure()` 在精灵宽度折叠 .22/.12 阈值识别"折返逗猫" | 是**位置映射**，不是弹簧/滞后；无头部延迟、耳/尾次级运动，无"指针离得越近动作越大"的非线性；`lure` 只在折返时出一次爪 |
| 手势 | `pet-gesture.mjs`：`classifyGesture` 轻点/拖动/press（220ms, 4px） | 没有笔划轨迹分类（只有单点手势）；可增 `pet-stroke.mjs` |
| 偏好 | `pet-prefs.mjs`：persona/size/idleMs/chatter/voice/idleMotion/outfit/corner/offset，白名单+clamp+版本 | 无"跟随程度/灵敏度"类偏好 |
| 图集管线 | `tools/draw-pets.py`、`tools/draw-cat-behavior.py`（Pillow 重绘）、`tools/export-dsh-pet.py`（WebM）、`atlas-webp.py`、`compose-atlas.mjs`、`slice-sprite-sheet.py`、`refs-scan.py` | 生成管线是资产化的强项；可加"步态循环按速度参数化导出"的思路（把 stride/duration 作为参数） |
| 消费端 | `dsh-os-seams` 浮层、`dsh-os/js/pet-sprite.js`、`dsh-pet`（WebM） | 见下 |

### 5.2 dsh-family（家人机 Windows 工作台 + 桌宠打包）

- `build-family-pet.mjs`：以 vendored `dsh-pet` 0.4.14 为源，**校验 3 个 runtime helper 与 manifest 的 sha256**（`sprite/menu`、`sprite/input`、`main/ipc`），再替换菜单文案/行为，输出新目录。菜单：打开画室 / 打开 DSH；「逗它玩」洗脸、伸懒腰、打哈欠、踩奶、甩尾、扑跃；睡觉/叫醒；自由走动 ↔ 原地休息；回到角落；暂时隐藏。**含义：这个包是被 hash 钉死的 vendor 补丁，任何对 dsh-pet 的改动必须走上游发布或另立包，不能悄悄改 vendor。**
- 当前家人机桌宠 = `cat-behavior`（蜜桃）+ `cat-behavior-dsh` 的 WebM（`cat-behavior-config.json` + `cat-behavior-animation/` 平铺进 `DSH_HOME/dsh-pet/pet/`），显示为唯一桌宠；`fixedEnabled` 时固定原地。
- `media-board.mjs` 是画室 relay 客户端（生图/预算/报价），与动画无关。
- `vendor/pet`（dsh-pet 0.4.14）已具备的桌面能力（对我们价值最高）：
  - `runtime/electron-helper/pointer-target.js`：整窗默认穿透（`setIgnoreMouseEvents`），**60ms 轮询真实光标**在 `HIT_BOX(200,50,440,335)/(640×360)` 映射的屏幕矩形内/余量区/外部，按分区翻转窗口可交互；余量区停留超 400ms 恢复穿透。原因是 Windows 上 Electron 的 `forward` 鼠标钩子会静默失效。
  - `desktop-geometry.js`：多显示器 `bounds/workArea` 汇总成 hull + 逐屏区域 + `scaleSeamsOf`（异缩放相邻屏的竖直接缝），macOS 放开菜单栏条带但保留 Dock 排除。
  - `dpi-linearization.js`：跨不同缩放显示器时把窗口坐标线性化，避免来回"跳一屏"。
  - `topmost-watchdog.js` / `host-liveness.js` / `tray-platform.js` / `taskbar-watchdog.js` / `x11-pointer.js`（Linux）等。
  - `sprite.js`：640×360 舞台、脚底 `FEET_Y=330`、帧调度（与 WebM 源）。
  - Host 侧 `motion-cue.ts`：`POST /dsh-pet-7340/position` 的三种模式 `instant | spring | line`（x,y 是宠物中心归一化坐标）+ `POST /throw` 抛掷参数；`/anim` 触发动作；`fixedEnabled` 原地模式。**没有 cursor-follow 模式**：宠物只在桌面游走 / 被指令搬到某处，不会"贴在指针上"。
- 边界：WebM 是固定帧率视频，不能随速度变相位，也不能"半途切换动作"（只在 loop/结束时换）；改成参数化动画要另起渲染路径。

### 5.3 vscode-pets 1.36.0（MIT）

- `src/panel/states.ts`：`enum States` 18 态（sitIdle, walkRight/Left, runRight/Left, lie, wallHangLeft, wallDigLeft, wallNap, climbWallLeft, jumpDownLeft, land, swipe, idleWithBall, chase, chaseFriend, standRight, standLeft）；`IState` 的 `nextFrame()` 返回 `FrameResult`（stateContinue/stateComplete/stateCancel），`resolveState()` 把状态名映射到 class。
- `src/panel/basepettype.ts`：`sequence: ISequenceTree` = `{startingState, sequenceStates: [{state, possibleNextStates, weight}]}`——**带权随机游走的状态机**，状态有 hold 状态与恢复；`initSprite` 用 `<img src="..._8fps.gif">` 或雪碧图 PNG 的 `background-position` 切帧；每状态自己的 `speed/climbSpeed/fallSpeed`。
- `src/extension/extension.ts`：`setInterval` 向 webview 发 `tick`；webview `main.ts` 的 `onTick` 调所有宠物 `nextFrame()`（不是 rAF）；粒子特效（雪花/落叶/星星）自己用 `requestAnimationFrame` 画在附加 canvas；`ball.ts` 用 rAF 模拟抛球；`themes.ts` 主题背景。
- 边界：**只在 VS Code webview 内**（panel），不是桌面；帧率依赖定时器；没有指针跟随物理；但有**成熟的随机行为树 + 宠物间互动（friend/chase）+ 抛球/挥爪**。它的"权重随机转移"恰好补我们 `sprite-player` 只做确定性状态栈的缺口（可作为"空闲走神"的随机层）。

### 5.4 其他本机 DSH 桌宠/浮层

- `dsplugins/dsh-os-seams`：`shell.overlay` 挂件 `PetStatusOverlay.tsx` + `SpritePet.tsx` + `useSpritePet.mjs`；`pet-status` 轮询（预算/策略可算）、`avatar-state` 投影、`pet-motion`（followCat/lure）、`pet-gesture`、`pet-prefs-store`、`pet-voice`、`pet-gates`、`petApprovalStore`。`GET /os-seams/pet-atlas?persona=&kind=webp|json` 投影图集；`scripts/gen-persona-assets.mjs` 把图集内嵌进 Web（同一套图集双消费）。边界：Web DOM 内 ~48px 小挂件，无自由位移，跟随只是视线。
- `dsfolder/dsh-os/js/pet-sprite.js`（481 行）：DSH OS 桌面上的精灵挂件；`setInterval(guarded, POLL_MS)` 轮询 `pet-status`、`pointermove` 上的 `tease` 与 `lure.reset`、`data-pet-sprite=live|loading|unavailable` 状态可观测；有 golden 截图测试。边界：状态图集 + 轻互动，没有运动学。
- `dsh-family/vendor/pet` 已见 5.2。另 `~/.agents/skills/verify-los` 等与本任务无关，未纳入。

### 5.5 能力对照矩阵

| 能力 | catcursor | dsh-pet 0.4.14（Electron） | dsh-os-seams Web 浮层 / dsh-os 桌面 | vscode-pets |
|---|---|---|---|---|
| 连续鼠标跟随 | ✅ 指数逼近+限速+滞回 | ❌（仅位置/抛掷/桌面游走） | ⚠️ 仅视线+`lure` | ❌ |
| 速度驱动步态 | ✅ 步幅/步频/腾空 | ❌ 固定 WebM 循环 | ❌ 图集逐帧定时 | ⚠️ 状态固定速度 |
| 弹簧/滞后/次级运动 | ✅ 4 组弹簧 | ❌ | ❌ | ❌ |
| 程序化渲染（任意角度/尺寸） | ✅ SDF+Canvas2D | ❌ 预渲染 WebM | ❌ 预渲染 WebP | ❌ GIF/PNG |
| 图集生成管线 | ✅（rig 出 sheet） | — | ✅ draw-pets/draw-cat-behavior | 第三方 |
| 业务状态→动画 | 无（纯行为） | 有（host 状态/菜单/对话） | ✅ 三事实 + 栈式状态机 | 无 |
| 透明穿透/多屏/DPI/置顶 | 未知（原生端未取证） | ✅ 全部有 | ❌ 浏览器内 | ❌ |
| 点击/拖拽/滚轮/笔划 | ✅ 全部 | ✅ 拖拽/抛掷/菜单 | ⚠️ 点击/拖动/折返 | ✅ 挥爪/抛球 |
| 空闲随机行为 | ✅ 随机段落表 | ✅ 碎碎念/走动 | ✅ 闲置动作（冷却） | ✅ 权重状态机 |

## 6. 可落地的优化/复用清单（按 收益/成本/风险 排序）

> 统一前提：**只借鉴思路，不复用对方代码或素材**。所有新资产继续走 `tools/draw-*.py` 自产，新逻辑写成纯函数 + `node --test`。

| # | 放在哪 | 做什么 | 复用现有 | 收益/成本/风险 | 建议 |
|---|---|---|---|---|---|
| 1 | `dsh-pet-personas/src/pet-motion.mjs`（+ 消费端 `dsh-os-seams`/`dsfolder/dsh-os`） | **视线跟随升级为弹簧**：把 `followCat` 的 `tanh` 位置映射保留，但加 `Ot` 式头部滞后（τ≈55ms）与 `Xn` 式二次运动（k=300,c=17）驱动耳/尾；新增"指针在精灵附近时放大偏转"的近场增益（catcursor 的 near 57/110 分段思路） | 现有 `[data-depth]` 层与 `.winter-pupil`；`pet-motion.mjs` 纯函数 + 现有 `test/prefs-gesture.test.mjs` 模式 | 收益高（立刻"活"起来）/ 成本低（1 个纯函数模块 + 1 组单测 + 消费端一行调用）/ 风险低 | **做** |
| 2 | `dsh-pet-personas/src/pet-stroke.mjs`（新纯函数） | **指针笔划识别 → 情绪动作**：移植 catcursor 的思路（折返段切分、单向性、速度、均匀度），但阈值用**我们自己的**（例如 4 段/0.9s/900px/s → `spin/晕`；3 段弧线 → `purr/转圈`），输出事件名接入 `sprite-player` 的 `oneshot` 表（如 `pet.poke` 旁加 `pet.dizzy`、`pet.purr`）；同时接 `avatar-state` 的 `interaction` 入参 | 现有 `pet-gesture.mjs` 的纯函数风格；`sprite-player` 的 `oneshot`/`events` 契约；`cat-behavior` 已有 `pounce/alert` 可用作 `spin` 的落点素材 | 收益中高（互动趣味，覆盖"乱划鼠标"）/ 成本低 / 风险低（纯函数可单测；只在 `health=ok, activity=idle` 时生效，不污染事实） | **做（与 1 一起作为下一步）** |
| 3 | `dsh-pet-personas/tools/draw-cat-behavior.py` + `export-dsh-pet.py` | **给 `walk/run` 增加速度参数化**：导出时除固定 25fps 循环外，额外产出"步频档"（slow/normal/fast 三组 durations）或把 `advance` 明确成"每周期位移"，供 `dsh-pet` 的 `setAnim`/播放速率按速度选档；非破坏性新增字段（不升 `cat-behavior` 现有契约） | 现有 `TIMINGS/COATS/cat_frame`、`advance`、dsh export 的 manifest/透明校验；`pixel/art/pet-cadence.json` 单一真源习惯 | 收益中（让"跑"看起来真的在跑）/ 成本中（改生成脚本 + 校验）/ 风险低（新增档位不改旧字段） | 可做，但需先确认真实桌面端是 25fps WebM 还是图集渲染（见 5.2 结论：WebM） |
| 4 | `dsh-pet-personas`（`cat-behavior` → `dsh-pet` 的 `cat-behavior-config.json`） | **补齐交互状态时序**：把 `sit → lieDown → sleep → wake` 的"入睡时长/醒来阈值"做成配置（类似 catcursor 的 `sitAfter 1 / sleepAfter 2.2 / wakePx 5 / runWakePx 26 / riseAt .35`），给 `dsh-pet` 的 `fixedEnabled` 桌宠用"指针靠近唤醒"或"长时间无输入自动睡" | `cat-behavior` 已有 `sleep/yawn/stretch`；`dsh-pet` 已有 `sleep/wake` 菜单动作与 host 事件；`pet-prefs.idleMs` 已有阈值入口 | 收益中 / 成本低-中（多一个时长表 + 2 个事件）/ 风险低 | 可做（仅当要改 family 桌宠行为时） |
| 5 | `dsh-pet-personas`（图集层） | **手绘 boil 抖动 / 贴纸描边**：在 `draw-cat-behavior.py` 里给线条加 ±0.5px 低频抖动（每 N 帧循环）与统一白描边，让像素猫更有"贴纸感"；不搬 catcursor 的 SDF，只搬"描边+抖动"两个视觉 tricks | Pillow 绘制的 `cat_frame`；现有 `outline` 风格可调 `COATS` 表 | 收益中（观感提升）/ 成本低 / 风险低（自产像素素材，无版权风险） | 可做 |
| 6 | `dsh-pet`（vendor 外的新模式/上游 issue） | **"跟指针走"模式**（不是替换系统光标）：在 Electron 主进程加一个 `cursor-follow` 状态，用已有 `screen.getCursorScreenPoint()`（`pointer-target.js` 已在用）每帧/每 16ms 拿指针 DIP，喂给"目标点 = 指针 ± 偏移"的位置控制器，走 `motion-cue` 的 `spring` 模式 + 现有穿透/多屏/DPI 逻辑；动作按"接近/并排/被抓/丢下"映射到现有 WebM 动画（`walk/run` 循环播放率随距离或速度切档——若 WebM 播放器支持 playbackRate，否则退化为按距离选档） | `pointer-target.js` 的轮询与 DIP 坐标、`desktop-geometry.js`、`motion-cue.ts` 的 spring 模式、`sprite.js` 舞台；**必须作为独立插件包或上游 PR，不能改 `dsh-family/vendor/pet`**（`build-family-pet.mjs` 会因 sha256 不符拒绝） | 收益高（最接近 catcursor 的体验）/ 成本中-高（要维护 Electron 侧新代码 + WebM 表达力有限）/ 风险中（改第三方运行时，需要上游同意或 fork 发布；多一个每 16ms 的轮询） | **需用户决定**（见 §7） |
| 7 | 自建小 Electron 壳（仅当 6 不可行） | 复用 dsh-pet 的 `electron-helper` 几何/穿透思路，但用**参数化 Canvas2D 渲染**（我们的 SVG 分层 for 头部/眼/耳/尾，或 rig→图集预渲染）替代 WebM，从而拿到"任意动作混合 + 速度变相位"的自由度；这是 catcursor 的真正架构优势 | `dsh-pet-personas` 的 SVG 分层（`cat.svg` 已有部件 class）、`followCat` 思路；Electron `BrowserWindow{transparent:true,alwaysOnTop:true,skipTaskbar:true}` + `setIgnoreMouseEvents` | 收益高（可玩性上限最高）/ 成本高（新壳、打包、签名、多平台）/ 风险高（维护面扩大、OS 权限/签名/杀软） | **不建议现在做**；先把 1–4 做完，验证需求再评估 |
| 8 | 渲染器借鉴（不做） | 照搬 SDF+marching squares 软件渲染器 | — | 收益低（我们的资产是像素/矢量图集，不需要每帧重算轮廓）/ 成本高（CPU 每帧 + 美术调参）/ 风险中（踩到对方"技术表达"边界，且没必要） | **不做**；只留作知识储备 |
| 9 | VS Code 扩展 | 把桌宠做成 vscode-pets 的替代/皮肤 | — | 收益低（主战场是 DSH OS 桌面与 Web overlay；`vscode-pets` 已成熟）/ 成本高 | **不做**；仅借鉴其 `ISequenceTree` 的**权重随机转移**补进我们的 idle 调度 |
| 10 | 版权/素材纪律 | 报告与任何新素材都不引用对方原图/动画/代码；新代码只写思路注释并注明 "inspiration: catcursor.space (© Bitan), 未复用任何代码/素材" | — | — | **必须** |

## 7. 建议下一步 + 需用户决定

**建议下一步（低风险、可逆、有测试）**
1. 在 `dsh-pet-personas` 新增 `src/pet-motion.mjs` 的弹簧视线（改造 `followCat` 内部实现，保持导出签名），并加单测（收敛性、最大偏转、`reduceMotion` 时不动）。
2. 新增 `src/pet-stroke.mjs`（笔划识别纯函数）+ 事件接到 `sprite-player` 的 `oneshot`（`pet.dizzy` / `pet.purr`），消费端只在 Web 浮层/OS 桌面开启；不动 `avatar-state` 的事实逻辑。
3. 用 `demo.html` 录一段前后对比 GIF 作证据，`npm test` 全绿后再考虑桌面端。

**需要用户决定**
- **D1｜要不要做 native 桌宠"跟指针走"模式？** 三个选项：(a) 只做 Web 浮层里的体验（成本最低）；(b) 给 `dsh-pet` 上游提 issue/PR，等上游接受再进 family 包；(c) 自建独立 Electron 壳 + 参数化渲染（成本/风险最高）。推荐先 a，再 b。
- **D2｜family 桌宠要不要换成 `cat-behavior` 的 6 动作菜单之外的连续步态？** 这要求绕开 `build-family-pet.mjs` 的 sha256 钉扎（只能等上游发新版或另立包），需要你点头才动。
- **D3｜是否允许把本报告放入公开仓库 `docs/`？** 报告里有少量对方参数数值（分析用途）；若仓库可能公开，建议只保留"技术思路 + 我们的数值"，或移到 `deliverables/`（未跟踪）。

## 8. 证据索引

| 项 | 位置/值 |
|---|---|
| 营销页 HTML | `https://www.catcursor.space`（52,132 B，内联 CSS + `app.js`） |
| 营销页 JS | `https://www.catcursor.space/app.js`（88,469 B；5 个 `module.exports` 模块在同一 IIFE 内） |
| Playground | `https://cat-cursor-xi.vercel.app/`（30,783 B HTML；`app.js` 706,326 B，含 AudioContext、Sprite sheet 视图、`Show bones`、8 方向、scrub、速度档） |
| 下载 | `https://buy.polar.sh/polar_cl_8Tc4x6YEuyjWrdbliFYnAOBD3V1zatmMcJNg80ZAyIY`（Windows）、`…_uMZ3SCiCNKdRoL65U8yq0AYoYWL8Io92jzKmR0xoACQ`（Mac）；均未访问结账 |
| 关键源码标识（分析引用） | `CatPose.rest`, `CatRig.draw`, `CatClips.clips`, `CatController.TUNE`, `St.add/read/chain`, `followCat`（我们的）, `createLure`（我们的） |
| 我们侧关键文件 | `dsh-pet-personas/avatar-state.mjs`、`src/sprite-player.mjs`、`src/pet-motion.mjs`、`src/pet-gesture.mjs`、`src/pet-prefs.mjs`、`pixel/art/cat-sheet.atlas.json`、`pixel/art/cat-behavior.atlas.json`、`pixel/art/pet-cadence.json`、`tools/draw-cat-behavior.py`、`tools/export-dsh-pet.py`、`tools/draw-pets.py` |
| 我们侧关键文件 | `dsh-family/build-family-pet.mjs`、`dsh-family/vendor/pet/{package.json,runtime/electron-helper/{pointer-target,desktop-geometry,dpi-linearization,topmost-watchdog,sprite}.js,src/host/motion-cue.ts}` |
| 我们侧关键文件 | `vscode-pets/src/panel/{states,basepettype,main}.ts`、`src/extension/extension.ts`；`dsplugins/dsh-os-seams/README.md`、`src/client/{PetStatusOverlay,SpritePet}.tsx`、`src/client/pet-motion.mjs`、`scripts/gen-persona-assets.mjs`；`dsfolder/dsh-os/js/pet-sprite.js` |

## 9. 落地记录（2026-12-25，第一轮）

已按 §6 的 Top 1/Top 2 落到 `dsh-pet-personas`（只借鉴思路，未复制 catcursor 代码/参数表）：

- `src/pet-motion.mjs`：新增纯函数 `GAZE` / `gazeAim` / `createGaze`（头/眼一阶弹簧 τ≈55ms、躯干二阶弹簧 k=170/c=22、耳尾次级摆动 τ≈120ms、近场增益）；`followCat(svg)` 签名不变，内部改由弹簧机驱动 rAF（静止自动停表；reduce-motion 完全不驱动；不再叠加 CSS 过渡）。
- `src/pet-stroke.mjs`：新增纯函数 `createStroke` / `strokeAllowed` / `STROKE`（自行定义阈值：`quietMs 360 / cooldownMs 1600 / dizzy 4 段 ≤900ms ≥900px/s / purr 3 段 ≤800px/s 且带弧`），输出 `pet.dizzy`、`pet.purr`。
- `src/sprite-player.mjs`：`DEFAULT_TABLES.oneshot` 增 `pet.dizzy → alert`、`pet.purr → happy`（借现有行，不进区间栈/不改 sticky/不加图集行）。
- `avatar-state.mjs`：`interaction.stroke` → `pose.petAction`（只作交互请求，不改事实与表情；reduceMotion 下为 null）。
- `demo.mjs` / `demo.html`：像素模式乱划=转晕、慢画弧=呼噜（`#state` 可观测）；SVG 模式看弹簧跟随；reduce-motion 不复现。
- `dsh-os-seams`（消费端）：`scripts/gen-persona-assets.mjs` 加入 `pet-stroke.mjs` 并重跑 `npm run gen`，同步生成物与 `lib/client.js`（未接线到 React 浮层，留作下一步）。
- 未做：在 `dsplugins/dsh-os-seams` 浮层/`dsfolder/dsh-os` 桌面里实际挂载笔划监听；native `dsh-pet` cursor-follow 模式。

## 10. 落地记录（2026-12-25，第二轮：接入消费端）

第一轮的模块已接到两处消费端（仍为自写实现，未复制 catcursor 代码/素材，未碰 dsh-pet vendor / dsh-family）：

- **接线层**：`src/pet-stroke.mjs` 新增 `createStrokeBinding({target,stroke,view,canFire,onEvent})` —— passive pointermove → 过滤（mouse/未按键/页面可见/canFire）→ 喂 `createStroke` → onEvent；`stop()` 幂等移除监听并 reset。真源自带 4 个单测（passive/触发/门槛/卸载 + 播放器集成）。
- **Web 浮层（`dsplugins/dsh-os-seams`）**：
  - `src/client/useSpritePet.mjs`：每个 `player` 用 `createStrokeBinding` 挂一次全局监听；门槛 = 挂件可见、`health=ok`、非 reduce-motion、未拖拽/未开面板/未在输入、未睡；触发时清掉当前 idle 小动作/反应再 `player.applyEvent(event)`（oneshot → alert/happy 行，放完回落）；卸载/换 player `stop()`。`followCat` 来自真源生成物（已是弹簧版，`IdleCat` 调用签名未变）。
  - 生成物同步 `pet-stroke.mjs`（含 binding）；`npm run build` 重建 `lib/client.js`；新增 `test/pet-stroke-binding.test.mjs`（5 例）。
- **DSH OS 桌面（`dsfolder/dsh-os`）**：
  - 新增浏览器副本 `js/pet-stroke.js`（`window.PET_STROKE`：STROKE/createStroke/strokeAllowed/createStrokeBinding），`js/pet-motion.js` 增补 `GAZE/gazeAim/createGaze`。
  - `js/pet-sprite.js`：挂全局 `pointermove`（passive）喂笔划，`canStroke = 可见 + canMove + state=idle + 非 reduce-motion + 未拖拽/未交互/flashing/未输入 + 无 petMotion`；触发 `pet.dizzy → flash('alert')`、`pet.purr → flash('happy')`（借现有图集行放一轮再 `play()` 回当前状态，不改业务 state）；`tease` 在 flashing 时让路。全局 pointermove 同时驱动弹簧视线：`createGaze` → 精灵 `transform: translate(±1.2px, ±0.8px)` 轻微倾斜，rAF 收敛自停，隐藏/减少动效/拖动/失焦/弹窗时 `resetGaze()` 复位并 cancelAnimationFrame；`stop()` 移除监听、停 rAF、停 binding。`index.html` 增加 `js/pet-stroke.js` 脚本标签。
  - 新增 `tools/pet-stroke-gaze.test.mjs`（4 例，VM 载入浏览器副本）。
- **验证**：`dsh-pet-personas` 134 pass；`dsh-os-seams` 536 pass + build；`dsh-os` 53 pass + `check-pet-status-parity` 21/21；headless Chrome（真 pointer 事件 + 假宿主路由）在 dsh-os pet-sprite 上实测：乱划 → `2:0`（alert 行）约 1s 回 `0:0`；慢弧 → `4:2`（happy 行）后回落；视线 transform 由 `-1.05px` 滞后收敛到 `+1.2px`（~320ms）后 rAF pending=0；点击按钮成功且 pointermove 无 preventDefault；模拟 reduce-motion 后乱划不触发、transform 为空、无异常。
