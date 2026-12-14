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

配色变量统一维护在 `web/src/index.css`，新增组件优先使用主题变量。

## 前端开发

前端项目位于 `web/` 目录，使用 pnpm workspace 管理依赖，锁文件 `pnpm-lock.yaml` 在仓库根目录。下面的命令都在仓库根目录执行。

### 安装依赖

```bash
pnpm install
```

在仓库根目录执行一次即可，pnpm 会为 `web/` 安装全部依赖。等价写法是 `pnpm --dir web install`。

### 启动开发服务器

```bash
pnpm --dir web dev
```

默认监听 <http://localhost:5183>，支持热更新。

### 构建生产产物

```bash
pnpm --dir web build
```

先执行 `tsc -b` 做类型检查，再由 Vite 打包，产物输出到 `web/dist/`。

### 其他常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm --dir web preview` | 本地预览构建产物 |
| `pnpm --dir web lint` | ESLint 检查 |
| `pnpm --dir web typecheck` | 仅做类型检查 |
| `pnpm --dir web format` | Prettier 格式化 |
