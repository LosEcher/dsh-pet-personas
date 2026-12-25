# 素材与授权边界（ASSETS）

按素材来源区分授权。

| 类别 | 例子 | 授权 | 说明 |
|---|---|---|---|
| **代码与工具** | 本仓原创代码、脚本与测试 | MIT（见 `LICENSE`） | Cindy 改编部分见下文 |
| **自绘产物** | `personas/whale-maid.svg`、鲸尾少女图集、独立行为猫 | MIT | 我们自己生成的矢量图与图集；`cat-behavior` 和 `cat-behavior.window.gif` 由 `tools/draw-cat-behavior.py` 逐帧重绘 |
| **Cindy 聊天窗口黑猫** | `personas/cat.svg`、`cat-sheet.*`、`cat-winter-dsh` 和改编的交互代码 | Apache-2.0 | Copyright 2026 XD Inc.，随附 [LICENSE](third_party/cindy/LICENSE) 和 [NOTICE](third_party/cindy/NOTICE) |
| **参考素材（不入库）** | `ref/**` | **不适用** | 别人给的 / AI 生成的原图，来源与授权不可控，**刻意不提交** |

## 为什么 `ref/` 不入库

1. **授权不明**：这些图是需求方提供或由第三方模型生成的，二次分发没有明确许可；
2. **体积**：约 14 MB，对仓没价值（我们只需要 atlas）；
3. **可重建**：业务图集从 `personas/*.svg` 分层生成，行为猫由 Pillow 图元脚本生成，两者都不依赖 `ref/`。

`refs.manifest.json`（记录 `ref/` 下的哈希与尺寸）同样不入库：它是本地产物。

## 与 DeepSeek 的关系

**非官方**。本仓是个人桌宠形象实验，不包含任何 DeepSeek 官方素材，也不代表官方立场。
鲸尾少女是本仓依据本地设定图绘制的桌宠角色。

## 行为猫的参考边界

`pixel/art/cat-behavior.*` 是本仓原创的奶油橙色虎斑像素猫；`cat-behavior.window.gif` 只是本地窗台场景预览。
CatSet 和 VS Code Pets
只作为动作类别、状态转移和节奏的设计参考；本仓没有读取、描摹或重新分发它们的图片、音频或
扩展包。修改 `tools/draw-cat-behavior.py` 后可在本地完整重建图集。

## 栗子与鲸尾少女

`personas/cat.svg` 取自 Cindy 聊天窗口的 `WinterCatArt.tsx`。DSH 使用方形画布、内嵌渐变和分层表情，用同一份原画输出图集和冬装视频。[上游源码](https://github.com/makecindy/cindy/tree/2dab55c0096cea7871fe4c6d3712698b1c2ea947/apps/desktop/src/renderer/components/xmas)

`src/pet-motion.mjs`、`persona.css` 和 `tools/draw-pets.py` 的黑猫视线、触摸和动作改编自 `WinterMascot.tsx`、`winterCatPet.ts` 与 `winter.css`。重新分发时随附 Cindy 的许可和声明。

## 如果你要复用这些 atlas

- 直接拿去用没问题（MIT 部分），但**不要**把它们说成某厂商官方形象；
- 修改分层 SVG 或 `tools/draw-pets.py` 里的动作后，用 `npm run atlas:all` 生成图集。
