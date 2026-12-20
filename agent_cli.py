"""Local calendar commands. JSON input and output are UTF-8."""

import argparse
import json
import sys
from pathlib import Path

from calendar_desktop import CalendarAPI, ROOT


def read_json(filename):
    if filename == "-":
        return json.load(sys.stdin)
    with open(filename, encoding="utf-8-sig") as stream:
        return json.load(stream)


def main():
    parser = argparse.ArgumentParser(description="Local Artist Calendar agent interface")
    parser.add_argument("--data", type=Path, default=ROOT / "calendar.sqlite3")
    commands = parser.add_subparsers(dest="command", required=True)
    listing = commands.add_parser("list", help="List existing active orders as JSON")
    listing.add_argument("--include-done", action="store_true")
    for name in ("preview", "apply"):
        command = commands.add_parser(name, help="Validate imports" if name == "preview" else "Save orders")
        command.add_argument("file", help="UTF-8 JSON file or - for stdin")
    commands.add_parser("schema", help="Print the order input format")
    commands.add_parser("mcp", help="Run an optional MCP stdio server")
    args = parser.parse_args()
    sys.stdin.reconfigure(encoding="utf-8-sig")
    sys.stdout.reconfigure(encoding="utf-8")
    api = CalendarAPI(args.data.resolve())
    try:
        if args.command == "mcp":
            from agent_mcp import serve
            serve(api)
            return 0
        if args.command == "list":
            response = api.request("agent_list", {"include_done": args.include_done})
        elif args.command == "schema":
            response = {"value": {
                "orders": [{"title": "单主昵称 业务 OC", "deadline": "2027-01-31",
                            "client": "", "price": 100, "link": "", "note": ""}],
                "update": {"id": 1, "note": "更新备注"},
                "deadline_update": {"id": 1, "deadline": "2027-02-01",
                                    "expected_deadline": "2027-01-31", "confirm_deadline": True},
            }}
        else:
            items = read_json(args.file)
            if isinstance(items, dict):
                items = items.get("orders")
            response = api.request("agent_apply", {"orders": items, "dry_run": args.command == "preview"})
    except (OSError, ValueError, ImportError) as error:
        response = {"error": str(error)}
    print(json.dumps(response, ensure_ascii=False, indent=2))
    return int("error" in response)


if __name__ == "__main__":
    raise SystemExit(main())
