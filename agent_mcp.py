"""Optional MCP integration using the official Python MCP SDK."""


def serve(api):
    try:
        from mcp.server.fastmcp import FastMCP
    except ImportError as error:
        raise ImportError("MCP requires: python -m pip install 'mcp>=1,<2'") from error

    server = FastMCP("Artist Calendar")

    @server.tool()
    def list_orders(include_done: bool = False) -> dict:
        """Read local orders and their deadlines, schedules and progress."""
        return api.request("agent_list", {"include_done": include_done})

    @server.tool()
    def preview_orders(orders: list[dict]) -> dict:
        """Validate proposed new orders or partial ID-based updates without saving."""
        return api.request("agent_apply", {"orders": orders, "dry_run": True})

    @server.tool()
    def apply_orders(orders: list[dict]) -> dict:
        """Save a batch of orders. Updates require an existing id. Deadline changes require explicit confirmation."""
        return api.request("agent_apply", {"orders": orders, "dry_run": False})

    server.run(transport="stdio")
