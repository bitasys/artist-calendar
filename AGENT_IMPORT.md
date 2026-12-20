# 开发版 · Agent 与截图导入

本目录为独立开发版，使用目录内的 calendar.sqlite3。稳定版 v1.1.0 可以继续独立运行。

## 截图导入

启动 start.cmd，点击「导入」。粘贴、拖放或选择截图。默认使用 Windows 本机 OCR，支持已安装的 Windows 识别语言。识别后可直接编辑文字、删除不想发给 AI 的信息；也可直接粘贴订单文字。选择 AI 识图时才会发送原图。OCR 模式只发送识别文本。截图在会话中暂存，OCR 使用临时文件。

填入兼容 OpenAI Chat Completions 的 API 基础地址（例如 https://example.com/v1）、模型 ID、API Key。API Key 仅在本次运行的界面中保留，也可通过 ARTIST_CALENDAR_AI_KEY 环境变量提供。保存设置只保存地址及模型。图片模式要求支持图像输入的模型。点击发送后，逐项核对提取结果；选择新建或指定现有订单，核对后确认写入。正式截稿日期变化需要确认。AI 和 OCR 可能存在识别错误，请核对年份、日期和金额。

## Agent 命令行

在开发目录运行（命令均返回 UTF-8 JSON）：

    python agent_cli.py schema
    python agent_cli.py list
    python agent_cli.py list --include-done
    python agent_cli.py preview orders.json
    python agent_cli.py apply orders.json

也支持以 - 代替文件名，从标准输入读取 JSON。可传入 --data 路径指定数据库（放在子命令之前）。

输入文件示例（虚构资料）：

    {"orders":[{"title":"示例单主 平涂插 示例OC","deadline":"2027-01-31","price":137}]}

订单标题使用「单主昵称 稿件业务 单主角色/OC 名字」，来源缺失的部分跳过。不要猜测日期、名称、工时和价格。应先 list，再 preview，确认后才 apply。重复链接或相同标题与截稿日期会拒绝创建，即使旧订单已删除。确认为不同订单时可显式填写 allow_duplicate: true。

修改已有订单通过 id 指定，仅提供要修改的字段，例如 {"orders":[{"id":1,"note":"新备注"}]}。仅当明确确认正式截稿变更时，提供 deadline、expected_deadline（原日期）和 confirm_deadline:true。支持 title/client/link/deadline/start/end/price/hours/remaining/note/color/done/paid/phases，日期用 YYYY-MM-DD，节点为 [{"name":"草稿","date":"2027-01-20","end":"2027-01-22","done":false}]。整批写入成功或整体回滚，预览不写入。正在运行的开发版会自动刷新。

## MCP（可选）

安装官方 MCP Python SDK：

    python -m pip install "mcp>=1,<2"

在支持 stdio MCP 的 Agent 配置中加入相应服务器：

    {
      "mcpServers": {
        "artist-calendar-dev": {
          "command": "C:/example/artist-calendar-dev/.venv/Scripts/python.exe",
          "args": ["C:/example/artist-calendar-dev/agent_cli.py", "mcp"]
        }
      }
    }

请将示例中的两个路径换成实际位置，command 指向安装了 SDK 的 Python。提供 list_orders、preview_orders、apply_orders 三个工具，跟命令行使用同一数据库和校验规则。MCP 服务器通过本地标准输入输出通信。
