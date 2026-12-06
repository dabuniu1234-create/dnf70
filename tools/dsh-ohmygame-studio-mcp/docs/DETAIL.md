# OhMyGame Studio（MCP）

把本机安装的 OhMyGame（`D:\onmygame\OhMyGame\`）作为一个 MCP 服务 `ohmygame-studio` 接入 DSH。工具以 `mcp__ohmygame-studio__*` 出现，例如：

- `generate_image` / `remove_image_background` / `generate_audio` / `generate_video` / `generate_3d_asset`（用你在 OhMyGame 里配置的生成服务商；超过约 45 秒会返回 jobId，再调 `wait_job`）
- `canvas_read` / `canvas_edit` / `generate_canvas_media`（设计与素材画布）
- `game_use`（在 OhMyGame 试玩窗口里像玩家一样操作并截图）
- `list_projects` / `open_project` / `get_project`（除这两个之外的工具都作用于一个 OhMyGame 项目）

## 工作方式

OhMyGame 守护进程的端口和令牌每次启动都会变，所以这里不直连 HTTP，而是运行它的 stdio 启动器：

```
OhMyGame.exe  resources\app.asar\dist\desktop\external-mcp-main.js  --data-dir  %APPDATA%\ohmygame\data
ELECTRON_RUN_AS_NODE=1
```

启动器自己读取 `external-mcp\endpoint.json` 并桥接到守护进程；OhMyGame 没开时它会自动拉起（最多等 30 秒）。

## 前提

OhMyGame → 设置 → MCP Server → 打开「允许其他智能体使用 OhMyGame」。`game_use` 还需要在 OhMyGame 桌面端打开对应项目并有游戏预览。

![DSH 通过 stdio 启动器调用 OhMyGame 守护进程](preview.svg)
