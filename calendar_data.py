import calendar
from contextlib import contextmanager
import json
import re
import sqlite3
import unicodedata
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation


SHANGHAI = timezone(timedelta(hours=8))
DEFAULT_REMINDERS = [25, 14, 7]


def today():
    return datetime.now(SHANGHAI).date()


def parse_date(value):
    value = unicodedata.normalize("NFKC", value.strip())
    match = re.fullmatch(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日", value)
    if not match:
        match = re.fullmatch(r"(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})", value)
    if not match:
        raise ValueError("请填写完整年月日，例如 2027年1月8日。")
    try:
        return date(*(int(part) for part in match.groups()))
    except ValueError:
        raise ValueError("这个日期不存在，请核对年月日。") from None


def decimal_value(value, label):
    if not value.strip():
        return None
    try:
        number = Decimal(value.strip())
        if not number.is_finite() or not 0 <= number <= 1_000_000_000:
            raise InvalidOperation
        return format(number.quantize(Decimal("0.01")), "f")
    except InvalidOperation:
        raise ValueError(f"{label}请填写正数、零或留空。") from None


def validate_order(order):
    if not order["title"]:
        raise ValueError("请填写稿件名称。")
    dates = {name: parse_date(order[name]) if order[name] else None
             for name in ("deadline", "start", "end")}
    for name, value in dates.items():
        order[name] = value.isoformat() if value else ""
    start, end = dates["start"], dates["end"]
    if start and end and start > end:
        raise ValueError("制作开始日期应早于或等于结束日期。")
    order["price"] = decimal_value(order["price"], "单价")
    order["hours"] = decimal_value(order["hours"], "实际工时")
    order["remaining"] = decimal_value(order["remaining"], "剩余工时")
    if order["link"] and not re.match(r"^https?://[^\s/]+", order["link"], re.I):
        raise ValueError("订单链接需要以 https:// 或 http:// 开头。")
    for phase in order["phases"]:
        start = parse_date(phase["date"])
        if phase.get("end") and parse_date(phase["end"]) < start:
            raise ValueError("节点结束日不能早于开始日。")
    set_order_done(order, order["done"])
    return order


def set_order_done(order, done):
    order["done"] = done
    order["completed"] = (order.get("completed") or today().isoformat()) if done else ""


def phase_done(phase):
    # Read legacy approvals as completion, including imports and undo snapshots.
    return bool(phase.get("done") or phase.get("passed"))


def phase_name(value):
    return "细化" if value.strip() in ("成图", "成稿") else value.strip()


def period(order):
    start, end = order["start"], order["end"]
    if start and not end and order["deadline"] >= start:
        end = order["deadline"]
    return (start or end, end or start) if start or end else None


def week_lanes(week, orders):
    first, last = week[0].isoformat(), week[-1].isoformat()
    entries = []
    for order in orders:
        span = period(order)
        if order["done"] or not span or span[0] > last or span[1] < first:
            continue
        left = (max(date.fromisoformat(span[0]), week[0]) - week[0]).days
        right = (min(date.fromisoformat(span[1]), week[-1]) - week[0]).days
        entries.append((left, right, order))
    endings = []
    result = []
    for left, right, order in sorted(entries, key=lambda item: (item[0], -item[1], item[2]["id"])):
        lane = next((i for i, ending in enumerate(endings) if ending < left), len(endings))
        if lane == len(endings):
            endings.append(right)
        else:
            endings[lane] = right
        result.append((lane, left, right, order))
    return result


def month_weeks(month):
    return calendar.Calendar().monthdatescalendar(month.year, month.month)


def reminders_for(orders, day, offsets):
    notices = []
    for order in orders:
        if order["done"]:
            continue
        milestones = [("正式截稿", order["deadline"], offsets)] if order["deadline"] else []
        for name, due, lead_times in milestones:
            remaining = (date.fromisoformat(due) - day).days
            if remaining <= 0:
                status = f"已逾期 {-remaining} 天" if remaining < 0 else "今天到期"
            else:
                if remaining > max(lead_times, default=0):
                    continue
                status = f"还剩 {remaining} 天"
            key = f'{order["id"]}|{name}|{due}|{day.isoformat()}'
            notices.append((remaining, key, f'{order["title"]} · {name} · {due} · {status}', order["id"]))
    return sorted(notices)


def work_warnings(orders, day, capacity, near_days):
    warnings = []
    for order in orders:
        if order["done"]:
            continue
        title, due = order["title"], order["deadline"]
        if not due:
            warnings.append((order["id"], f"{title} · 缺正式截稿"))
            continue
        remaining_days = (date.fromisoformat(due) - day).days
        if order["end"] and order["end"] > due:
            warnings.append((order["id"], f"{title} · 制作排到正式截稿之后"))
        if any((phase.get("end") or phase["date"]) > due and not phase["done"] for phase in order["phases"]):
            warnings.append((order["id"], f"{title} · 制作节点晚于正式截稿"))
        progressed = (order["hours"] and Decimal(order["hours"]) > 0) or any(phase["done"] for phase in order["phases"])
        if 0 <= remaining_days <= near_days and not progressed:
            state = "未记录制作进度" if period(order) else "尚未安排制作"
            warnings.append((order["id"], f"{title} · 临近截稿，{state}"))
        if capacity and order["remaining"] and Decimal(order["remaining"]) > capacity * max(0, remaining_days + 1):
            warnings.append((order["id"], f"{title} · 预计剩余工时超过截稿前的可用工时"))
    scheduled = [(order, period(order)) for order in orders if not order["done"] and period(order)]
    for index, (order, span) in enumerate(scheduled):
        for other, other_span in scheduled[index + 1:]:
            overlap_start = max(day.isoformat(), span[0], other_span[0])
            overlap_end = min(span[1], other_span[1])
            if overlap_start <= overlap_end:
                label = overlap_start if overlap_start == overlap_end else f"{overlap_start} 至 {overlap_end}"
                warnings.append((order["id"], f'{order["title"]} 和 {other["title"]} · 制作重叠 · {label}'))
    if capacity:
        dated = [order for order in orders if not order["done"] and order["deadline"]
                 and order["deadline"] >= day.isoformat() and order["remaining"]]
        running = Decimal(0)
        for order in sorted(dated, key=lambda item: item["deadline"]):
            running += Decimal(order["remaining"])
            days = (date.fromisoformat(order["deadline"]) - day).days + 1
            if running > capacity * days:
                warnings.append((order["id"], f'截至 {order["deadline"]} · 累计待做工时超过可用工时'))
                break
    return warnings


def hourly_rows(orders):
    for order in orders:
        if order["price"] is not None and order["hours"] and Decimal(order["hours"]) > 0:
            yield order, Decimal(order["price"]), Decimal(order["hours"])


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path, timeout=10)
        self.db.executescript("""
          CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS history
            (id INTEGER PRIMARY KEY, order_id INTEGER, at TEXT, old TEXT, new TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS seen (key TEXT PRIMARY KEY);
          CREATE TABLE IF NOT EXISTS order_undo
            (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, previous TEXT, saved TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS order_redo
            (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, previous TEXT, saved TEXT NOT NULL,
             restored TEXT NOT NULL);
        """)

    def close(self):
        self.db.close()

    @contextmanager
    def atomic(self):
        """Join an existing transaction or acquire the write lock before reading."""
        if self.db.in_transaction:
            yield
        else:
            with self.db:
                self.db.execute("BEGIN IMMEDIATE")
                yield

    def settings(self, key, default):
        row = self.db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else default

    def put(self, key, value):
        with self.atomic():
            self.db.execute("INSERT OR REPLACE INTO settings VALUES(?, ?)", (key, json.dumps(value)))

    def orders(self, *, deleted=False):
        orders = [dict(json.loads(data), id=id_) for id_, data in
                  self.db.execute("SELECT id, data FROM orders ORDER BY id")]
        for order in orders:
            for phase in order.get("phases", []):
                phase["name"] = phase_name(phase["name"])
                phase["done"] = phase_done(phase)
                phase.pop("passed", None)
        return [order for order in orders if bool(order.get("deleted_at")) == deleted]

    def save_order(self, order, order_id=None, *, settings=None):
        order = {key: value for key, value in order.items() if key != "id"}
        values = json.dumps(order, ensure_ascii=False)
        with self.atomic():
            previous = None
            if order_id is None:
                order_id = self.db.execute("INSERT INTO orders(data) VALUES(?)", (values,)).lastrowid
            else:
                row = self.db.execute("SELECT data FROM orders WHERE id=?", (order_id,)).fetchone()
                if row is None:
                    raise ValueError("找不到该订单。")
                previous = row[0]
            before = json.loads(previous) if previous is not None else None
            if before is not None:
                before.pop("id", None)
            if before != order:
                if previous is not None:
                    self.db.execute("UPDATE orders SET data=? WHERE id=?", (values, order_id))
                old = before["deadline"] if before is not None else None
                self._record_deadline(order_id, old, order["deadline"])
                self.db.execute("DELETE FROM order_redo")
                self.db.execute("INSERT INTO order_undo(order_id, previous, saved) VALUES(?, ?, ?)",
                                (order_id, previous, values))
                self.db.execute("DELETE FROM order_undo WHERE id IN "
                                "(SELECT id FROM order_undo ORDER BY id DESC LIMIT -1 OFFSET 50)")
            if settings:
                self.db.executemany("INSERT OR REPLACE INTO settings VALUES(?, ?)",
                                    [(key, json.dumps(value)) for key, value in settings.items()])
        return order_id

    def replay_order(self, *, redo=False):
        table = "order_redo" if redo else "order_undo"
        expected_column = "restored" if redo else "saved"
        with self.atomic():
            change = self.db.execute(
                f"SELECT id, order_id, previous, saved, {expected_column} FROM {table} ORDER BY id DESC LIMIT 1"
            ).fetchone()
            if change is None:
                return None
            change_id, order_id, previous, saved, expected = change
            replacement = saved if redo else previous
            if replacement is None:
                deleted = dict(json.loads(saved), deleted_at=datetime.now(SHANGHAI).isoformat(timespec="seconds"))
                replacement = json.dumps(deleted, ensure_ascii=False)
            row = self.db.execute("SELECT data FROM orders WHERE id=?", (order_id,)).fetchone()
            if row is None or json.loads(row[0]) != json.loads(expected):
                raise ValueError("该订单的数据已变更，无法安全" + ("重做。" if redo else "撤销。"))
            current, restored = json.loads(expected), json.loads(replacement)
            self.db.execute("UPDATE orders SET data=? WHERE id=?", (replacement, order_id))
            self._record_deadline(order_id, current["deadline"], restored["deadline"])
            self.db.execute(f"DELETE FROM {table} WHERE id=?", (change_id,))
            if redo:
                self.db.execute("INSERT INTO order_undo(order_id, previous, saved) VALUES(?, ?, ?)",
                                (order_id, previous, saved))
            else:
                self.db.execute("INSERT INTO order_redo(order_id, previous, saved, restored) VALUES(?, ?, ?, ?)",
                                (order_id, previous, saved, replacement))
            return restored["title"]

    def _record_deadline(self, order_id, old, new):
        if old != new:
            self.db.execute("INSERT INTO history(order_id, at, old, new) VALUES(?, ?, ?, ?)",
                            (order_id, datetime.now(SHANGHAI).isoformat(timespec="minutes"), old, new))

    def history(self, order_id):
        return self.db.execute("SELECT at, old, new FROM history WHERE order_id=? ORDER BY id DESC",
                               (order_id,)).fetchall()

    def dismiss(self, keys):
        with self.atomic():
            self.db.executemany("INSERT OR IGNORE INTO seen VALUES(?)", [(key,) for key in keys])

    def seen(self):
        return {row[0] for row in self.db.execute("SELECT key FROM seen")}
