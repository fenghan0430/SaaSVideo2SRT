# React + TypeScript + Vite + shadcn/ui

我正在按我的想法开发Web, 当前选用的技术架构是，React + TypeScript + Vite，使用前端组件shadcn/ui，复用其中的前端组件。

Skill方面，使用ui-ux-pro-max作为Agent前端能力增强Skill，shadcn相关Skill作为辅助Agent使用shadcn/ui组件

## 界面配色

VideoASR 采用浅色为主的 SaaS 风格，前端界面主要使用以下四色及其衍生色：

| 颜色 | 色值 | 用途 |
| --- | --- | --- |
| 暖米色 | `#EFE8DD` | 页面基底、导航和卡片的浅色背景 |
| 青灰色 | `#76ABAE` | 导航选中态和辅助强调 |
| 炭灰色 | `#303841` | 项目工作台顶部栏背景、标题、正文和主要控件 |
| 橙色 | `#FF5722` | 品牌音频波形图标和少量视觉强调 |

首页品牌标识使用 `#303841` 直角炭灰底、橙色音频波形和白色 `VideoASR` 字样；项目工作台使用透明底版本。

配色变量统一维护在 `src/index.css`，新增组件优先使用主题变量。
