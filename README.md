# 肥鱼小屋 V1.0

![肥鱼小屋](assets/whale-room-cut.png)

给 DSH 桌面端的小鲸鱼娘挂件：有活干的时候坐在电脑前打字，闲着就躺床上睡觉，睡觉时会做梦（头顶冒气泡）。

## 功能

- 屏幕右下角一间迷你卧室，可以拖到任意位置，左上角手柄缩放 1–3×
- 工作状态自动切换：打字 / 吃饭（思考）/ 睡觉 / 起床动画
- 窗外随本地时间换景：06:00–16:00 白天、16:01–19:00 黄昏、19:01–05:59 夜晚
- 手账：点桌上的书（或悬停时出现的气泡）打开，显示上一轮 / 今日 / 总计花费，以及「已吃掉大白饭 ×N 碗」
- 花费统计只记账、不打扰：每轮工作结束后才更新一次

## 安装

DSH 的插件管理器只接受这几种安装来源：**git 仓库地址**、**绝对路径指向的文件夹**、**绝对路径/网址指向的 .tgz**、**npm 包名**。它**不能直接安装 .zip**，也不能把文件夹拖进窗口 —— 安装来源是一个需要填写或粘贴路径的输入框。

### 方式一：GitHub 地址（最省事）

1. DSH → 设置 → 插件（Plugins）→ 安装
2. 安装来源填仓库地址：

   ```
   https://github.com/dzh19961003/feiyu-room
   ```

   想锁定版本可以在后面加 tag，例如 `https://github.com/dzh19961003/feiyu-room#v1.0.0`（仓库已打 `v1.0.0` 标签，需要它已经推送到 GitHub；没推就用不带 tag 的地址）
3. 装完回到对话页**刷新一次页面**（F5），右下角出现小屋即成功

> 这条路要求机器上装了 Git（`git` 要在 PATH 里），DSH 会用 pnpm 通过 git 拉取仓库。
> 没有 Git 的机器请用下面两种本地方式。

### 方式二：本地文件夹或 .tgz

1. 把 `feiyu-room` 文件夹（或 `feiyu-room-1.0.0.tgz`）解压/放到一个**以后不会删的固定位置**，例如 `D:\DSHPlugins\feiyu-room`
   - 安装后这个位置要一直留着：DSH 的 profile 里记录的就是它的绝对路径，删了会让下次安装其他插件时 pnpm 找不到它
2. 打开 DSH → 设置 → 插件（Plugins）→ 安装
3. 安装来源填下面两种之一（必须是绝对路径，`file:` 前缀可加可不加）：
   - 文件夹：`file:D:/DSHPlugins/feiyu-room`
   - 单文件包：`file:D:/DSHPlugins/feiyu-room-1.0.0.tgz`
4. 安装完成后插件默认已启用；回到对话页**刷新一次页面**（F5），右下角出现小屋即成功

### 方式三：手动（插件管理器不接受安装来源时）

1. 把 `feiyu-room` 文件夹放到一个固定位置，例如 `D:/DSHPlugins/feiyu-room`
2. 编辑 DSH 的 profile 配置 `<用户目录>/.dsh/profiles/desktop/package.json`：

   ```json
   {
     "dependencies": { "feiyu-room": "file:D:/DSHPlugins/feiyu-room" },
     "dsh": { "profile": { "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "feiyu-room"] } }
   }
   ```

3. 在 profile 目录（`<用户目录>/.dsh/profiles/desktop`）执行一次 `pnpm install`，然后重启 DSH

## 使用

- **拖动**：在房间里任意位置按住拖动即可移动（打开手账时不会拖）
- **缩放**：鼠标移入房间，左上角出现缩放手柄，拖动 1–3×
- **手账**：鼠标移入房间时，桌上书本上方会浮现提示气泡，点它或点书本打开
- **做梦**：她睡着时，点她头顶会冒气泡（做梦内容是固定顺序轮换的，不重复不遗漏）
- **关闭手账**：右上角的圆形 ×

## 花费统计

金额来自每轮对话的 token 用量，并且按 **DeepSeek 的峰谷价** 折算：每条消息都用**它自己的时间戳**定价，所以跨过时间边界的一轮也会被拆对。

- **高峰时段**：北京时间 周一至周五 09:00–12:00、14:00–18:00（不含中国法定节假日）
- **空闲时段**：其余时间、周末、法定节假日全天 —— 单价是高峰的一半

| 项目（元 / 百万 token） | flash 高峰 | flash 空闲 | v4-pro 高峰 | v4-pro 空闲 |
|---|---|---|---|---|
| 输入（未命中缓存） | 2 | 1 | 9 | 4.5 |
| 输入（命中缓存） | 0.04 | 0.02 | 0.3 | 0.15 |
| 输出 | 8 | 4 | 27 | 13.5 |

价目来自 DeepSeek 官方文档的峰谷价。要按自己的计费口径改，用插件配置（只写想改的键，其余保持默认）：

```yaml
- id: whale-room
  name: 'feiyu-room'
  config:
    price:                 # 覆盖默认的“高峰价”
      input: 2
      cacheRead: 0.04
      output: 8
    models:                # 按模型覆盖；未知模型回退到 flash 价
      deepseek-v4-pro: { input: 9, cacheRead: 0.3, output: 27 }
    offPeak:
      ratio: 0.5           # 空闲价 = 高峰价 × ratio；也可写成 { input, output, cacheRead, cacheWrite }
      timeZone: Asia/Shanghai
      weekends: true       # 周末全天按空闲算
      holidays:            # 中国法定节假日：落在周一~周五的这些日期按空闲算
        - 2026-10-01
```

- 只在插件启用期间记账，停用期间的花费不会补记
- 数据存在 `~/.dsh/storages/whale-room-spending.json`，删掉即清零
- 「大白饭」= 总计花费 ÷ 2，保留一位小数
- 节假日表需要自己填（每年由国务院公布，插件不内置）。不填也不会算错时段和周末，只是法定节假日当天会按高峰价记账
- 想关掉峰谷、只按单一价格记：`offPeak: { ratio: 1 }`

## 调试面板（默认关闭）

GM 面板（切换状态、缩放、提溜动画等）默认不显示。需要时在插件配置里打开：

```yaml
- id: whale-room
  name: 'feiyu-room'
  config:
    gm: true
```

打开后左下角会出现 `GM` 按钮。

## 安装完没看到小屋？

1. 设置 → 插件里确认「肥鱼小屋」是**启用**状态（安装完默认就是启用）
2. 回到对话页刷新一次（F5）—— 客户端那一半是在页面加载时挂载的
3. 用 GitHub 地址装的：确认机器上装了 Git，且能访问 GitHub
4. 本地路径装的：确认填的是**绝对路径**，而且那个文件/文件夹还在原处
5. 还是不行就看日志：关掉 DSH，设环境变量 `DSH_WHALE_ROOM_DIAG=1` 再启动，日志写到 `%TEMP%\whale-room-host.log`（macOS/Linux 为 `$TMPDIR`）。这个日志默认不写。

## 卸载

插件管理器里禁用/移除即可；想连花费记录一起清掉，删除上面那个 `whale-room-spending.json`。

## 备注

- 所有美术资源已按实际显示尺寸优化（3× 场景下 1:1），单文件包约 7.4 MB
- 兼容性：需要支持 `<svg>` mask 与 WAAPI 的桌面端 DSH（Windows / macOS 均可）
- 插件只依赖 DSH 自带的 `webServer` 服务，安装时不需要编译、不跑任何安装脚本
