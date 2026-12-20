"""Import structured orders through the same validation as the calendar editor."""

from calendar_data import parse_date

ORDER_FIELDS = {
    "title", "client", "link", "deadline", "start", "end", "price", "hours",
    "remaining", "note", "color", "done", "paid", "phases",
}
CONTROL_FIELDS = {"id", "confirm_deadline", "expected_deadline", "allow_duplicate"}
TEXT_FIELDS = {"title", "client", "link", "deadline", "start", "end", "note", "color"}
NUMBER_FIELDS = {"price", "hours", "remaining"}
PHASE_FIELDS = {"name", "date", "end", "done", "passed"}


def clean_order(item):
    if not isinstance(item, dict):
        raise ValueError("每笔订单必须是 JSON 对象。")
    unknown = item.keys() - ORDER_FIELDS - CONTROL_FIELDS
    if unknown:
        raise ValueError("未知订单字段：" + "、".join(sorted(unknown)))
    result = {}
    for key, value in item.items():
        if key in TEXT_FIELDS:
            if value is not None and not isinstance(value, str):
                raise ValueError(key + " 应为文本。")
            result[key] = (value or "").strip()
        elif key in NUMBER_FIELDS:
            if value is not None and (isinstance(value, bool) or not isinstance(value, (str, int, float))):
                raise ValueError(key + " 应为数字或数字文本。")
            result[key] = "" if value is None else str(value)
        elif key in {"done", "paid", "confirm_deadline", "allow_duplicate"}:
            if type(value) is not bool:
                raise ValueError(key + " 应为 true 或 false。")
            result[key] = value
        elif key == "id":
            if type(value) is not int or value < 1:
                raise ValueError("订单 id 必须是正整数。")
            result[key] = value
        elif key == "expected_deadline":
            if not isinstance(value, str):
                raise ValueError("expected_deadline 应为日期文本，未填写时使用空字符串。")
            result[key] = value
        elif key == "phases":
            if not isinstance(value, list):
                raise ValueError("phases 应为节点数组。")
            for phase in value:
                if not isinstance(phase, dict) or phase.keys() - PHASE_FIELDS:
                    raise ValueError("节点格式无效。")
                if not all(isinstance(phase.get(field), str) and phase[field].strip() for field in ("name", "date")):
                    raise ValueError("制作节点必须填写名称和完整日期。")
                if "end" in phase and not isinstance(phase["end"], str):
                    raise ValueError("节点结束日应为日期文本。")
                if any(field in phase and type(phase[field]) is not bool for field in ("done", "passed")):
                    raise ValueError("节点状态必须为 true 或 false。")
            result[key] = value
    return result


def duplicate_order(store, item):
    link = item.get("link", "").strip()
    title = item.get("title", "").strip().casefold()
    due = item.get("deadline", "")
    due = parse_date(due).isoformat() if due else ""
    for deleted in (False, True):
        for order in store.orders(deleted=deleted):
            if (link and link == order.get("link")) or (
                title and title == order["title"].strip().casefold() and due == order.get("deadline", "")
            ):
                return order
    return None


def apply_orders(api, store, payload):
    items = payload.get("orders")
    dry_run = payload.get("dry_run", True)
    if not isinstance(items, list) or not items or type(dry_run) is not bool:
        raise ValueError("请提供非空 orders 数组及布尔 dry_run。")
    results = []
    if dry_run:
        store.db.execute("SAVEPOINT import_preview")
    try:
        for index, raw in enumerate(items, 1):
            try:
                item = clean_order(raw)
                order_id = item.get("id")
                if order_id:
                    previous = next((order for order in store.orders() if order["id"] == order_id), None)
                    if previous is None:
                        raise ValueError("找不到指定订单 " + str(order_id))
                    if "deadline" in item:
                        after = parse_date(item["deadline"]).isoformat() if item["deadline"] else ""
                        if after != previous["deadline"]:
                            if item.get("expected_deadline") != previous["deadline"] or not item.get("confirm_deadline"):
                                raise ValueError("截稿日期变更需要当前 expected_deadline 与 confirm_deadline=true。")
                    values = {key: value for key, value in previous.items() if key in ORDER_FIELDS}
                    values.update(item)
                else:
                    match = duplicate_order(store, item)
                    if match and not item.get("allow_duplicate"):
                        raise ValueError(f"可能重复，已有订单 ID {match['id']}。请核对后使用 id 更新，或明确 allow_duplicate=true。")
                    values = item
                saved = api._save(store, values)
                if saved.get("confirm"):
                    raise ValueError("截稿日期需要明确确认。")
                record = next(order for order in store.orders() if order["id"] == saved["id"])
                results.append({"action": "update" if order_id else "create", "order": record})
            except ValueError as error:
                raise ValueError(f"第 {index} 笔：{error}") from error
        if not dry_run:
            store.put("agent_revision", store.settings("agent_revision", 0) + 1)
        return {"dry_run": dry_run, "results": results}
    finally:
        if dry_run:
            store.db.execute("ROLLBACK TO import_preview")
            store.db.execute("RELEASE import_preview")
