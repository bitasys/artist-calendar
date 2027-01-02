import argparse
import colorsys
import json
import hashlib
import random
import re
import sqlite3
import threading
import unicodedata
import webbrowser
from contextlib import closing
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import calendar_data as data
import windows_host as host


ROOT = Path(__file__).resolve().parent
COLOR = re.compile(r"#[a-fA-F0-9]{6}")
ORDER_COLORS = (
    "#8bbce7", "#90b684", "#e78fa9", "#e6b26e", "#b39ae8", "#6fb9b8",
    "#e78f72", "#78a5e2", "#b8bf67", "#d192cb", "#7e8bd6", "#e1c26f",
)
PRESETS = {"ivory", "rose", "moss", "mist", "orchid"}
MODES = {"day", "night"}
COLOR_KEYS = set("""
bg glow-a glow-b title header paper calendar sidebar progress raised ink muted soft line accent
accent-ink accent-wash on-accent button button-hover input day day-hover day-active outside
today nav menu modal backdrop danger danger-wash due node bar-blend bar-ink ring-track ring-fill shadow
""".split())
FIXED_PHASES = ("草稿", "线稿", "细化")
PHASE_MODIFIERS = ("ctrl", "alt", "shift")
DEFAULT_PHASE_SHORTCUT = {"button": 1, "modifiers": []}


def phase_key(value):
    return unicodedata.normalize("NFKC", value.strip()).casefold()


def recent_phase_names(store, names):
    recent = [name for name in store.settings("recent_phases", []) if data.phase_name(name) not in FIXED_PHASES]
    known = {phase_key(name) for name in [*recent, *FIXED_PHASES]}
    for name in names:
        key = phase_key(name)
        if key not in known:
            recent.append(name)
            known.add(key)
    return recent[-5:]


def phase_colors(store):
    colors = store.settings("phase_colors", {})
    for old in ("成图", "成稿"):
        if old in colors:
            colors.setdefault("细化", colors.pop(old))
    return colors


def set_phase_dates(phase, start, end=None):
    start = data.parse_date(start)
    if end is None and phase.get("end"):
        end = (start + (data.parse_date(phase["end"]) - data.parse_date(phase["date"]))).isoformat()
    end = data.parse_date(end) if end else start
    if end < start:
        raise ValueError("节点结束日不能早于开始日。")
    phase["date"] = start.isoformat()
    if end > start:
        phase["end"] = end.isoformat()
    else:
        phase.pop("end", None)


def hue_color(hue, lightness):
    rgb = colorsys.hls_to_rgb(hue, lightness, 0.54)
    return "#" + "".join(f"{round(channel * 255):02x}" for channel in rgb)


def order_color(order, legacy_colors):
    saved = order.get("color") or legacy_colors.get(order.get("client", "").strip().casefold())
    if isinstance(saved, str) and COLOR.fullmatch(saved):
        return saved.lower()
    index = order["id"] - 1
    if 0 <= index < len(ORDER_COLORS):
        return ORDER_COLORS[index]
    return hue_color((index * 0.618033988749895) % 1, 0.65)


def order_revision(order):
    return hashlib.sha256(json.dumps(order, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def new_order_color(store, legacy_colors):
    used = {order_color(order, legacy_colors) for deleted in (False, True) for order in store.orders(deleted=deleted)}
    available = [color for color in ORDER_COLORS if color not in used]
    if available:
        return random.choice(available)
    while True:
        color = hue_color(random.random(), random.uniform(0.56, 0.76))
        if color not in used:
            return color


class CalendarAPI:
    def __init__(self, path):
        self._path = path
        self._lock = threading.RLock()
        self._window = None
        self._handle = None
        self._position_timer = None
        self._dock = None

    def request(self, action, payload=None):
        if action in ("ocr_images", "ai_extract"):
            import ai_import

            try:
                value = ai_import.recognize((payload or {}).get("images")) if action == "ocr_images" else ai_import.extract(payload or {})
                return {"value": value}
            except (ValueError, OSError) as error:
                return {"error": str(error)}
        handlers = {
            "state": self._snapshot, "save": self._save, "schedule": self._schedule,
            "set_start": self._set_start, "undo_order": self._undo_order, "redo_order": self._redo_order,
            "history": self._history, "color": self._color, "settings": self._settings,
            "daily_progress": self._daily_progress, "order_done": self._order_done,
            "agenda_order": self._agenda_order,
            "agent_list": self._agent_list, "agent_apply": self._agent_apply,
            "agent_revision": lambda store, _: store.settings("agent_revision", 0),
            "ai_config": self._ai_config,
            "pin": self._pin, "seen": self._seen, "open_order": self._open_order,
            "phase": self._phase, "phase_update": self._phase_update, "phase_shortcut": self._phase_shortcut,
            "deleted": self._set_deleted,
            "appearance": self._appearance, "startup": self._startup,
            "progress": self._progress, "window": self._window_control, "phase_color": self._phase_color,
        }
        if action not in handlers:
            return {"error": "不支持的操作。"}
        try:
            with self._lock, closing(data.Store(self._path)) as store:
                if action in {"save", "schedule", "set_start", "undo_order", "redo_order", "color",
                              "daily_progress", "order_done", "agenda_order", "phase", "phase_update", "deleted",
                              "agent_apply", "phase_color"}:
                    with store.atomic():
                        return {"value": handlers[action](store, payload or {})}
                return {"value": handlers[action](store, payload or {})}
        except (ValueError, OSError, sqlite3.Error) as error:
            return {"error": str(error)}

    def _snapshot(self, store, _payload):
        orders = store.orders()
        legacy_colors = store.settings("colors", {})
        for order in orders:
            order["revision"] = order_revision(order)
            order["color"] = order_color(order, legacy_colors)
        offsets = store.settings("reminders", data.DEFAULT_REMINDERS)
        capacity = store.settings("capacity", "")
        near = min((offset for offset in offsets if offset > 0), default=7)
        today = data.today()
        return {
            "orders": orders, "deleted": store.orders(deleted=True),
            "today": today.isoformat(),
            "agent_revision": store.settings("agent_revision", 0),
            "agenda_order": store.settings("agenda_order", {}),
            "next_order_color": new_order_color(store, legacy_colors),
            "dock": self._dock.layout if self._dock else {"mode": "full", "edge": None, "revision": 0},
            "recent_phases": recent_phase_names(store, ()),
            "phase_colors": phase_colors(store),
            "settings": {
                "reminders": offsets, "capacity": capacity,
                "popup": store.settings("popup", True), "pin": store.settings("pin", False),
                "completion_fireworks": store.settings("completion_fireworks", True),
                "startup": host.startup_enabled(),
                "appearance": store.settings("appearance", {"preset": "ivory", "mode": "day", "overrides": {}}),
                "progress": store.settings("progress", {"expanded": True, "tab": "work"}),
                "phase_shortcut": store.settings("phase_shortcut", DEFAULT_PHASE_SHORTCUT),
            },
            "reminders": data.reminders_for(orders, today, offsets),
            "warnings": data.work_warnings(orders, today, Decimal(capacity) if capacity else None, near),
            "seen": sorted(store.seen()),
        }

    def _save(self, store, payload):
        order_id = payload.get("id")
        previous = find_order(store, order_id) if order_id is not None else None
        if previous and payload.get("expected_revision") and payload["expected_revision"] != order_revision(previous):
            raise ValueError("订单在编辑期间已变化，请关闭编辑窗口并重新打开核对。")
        values = {key: str(payload.get(key) or "").strip() for key in (
            "title", "client", "link", "deadline", "start", "end", "price", "hours", "remaining"
        )}
        values["note"] = str(payload.get("note", (previous or {}).get("note")) or "").strip()
        if previous and previous.get("daily_progress"):
            values["daily_progress"] = previous["daily_progress"]
        values.update(done=bool(payload.get("done")), paid=bool(payload.get("paid", (previous or {}).get("paid"))),
                      completed=(previous or {}).get("completed", ""), phases=[])
        for phase in payload.get("phases", []):
            name = data.phase_name(str(phase.get("name", "")))
            due = str(phase.get("date", "")).strip()
            if name and due:
                if len(name) > 40:
                    raise ValueError("节点名称最多 40 个字。")
                item = {"name": name, "done": data.phase_done(phase)}
                set_phase_dates(item, due, str(phase.get("end") or ""))
                values["phases"].append(item)
            elif due:
                raise ValueError("请给自定义节点填写名称。")
        data.validate_order(values)
        if previous and previous["deadline"] != values["deadline"] and not payload.get("confirm_deadline"):
            return {"confirm": True, "before": previous["deadline"], "after": values["deadline"]}
        color = payload.get("color") or None
        if color is not None and (not isinstance(color, str) or not COLOR.fullmatch(color)):
            raise ValueError("请选择有效的订单颜色。")
        legacy_colors = store.settings("colors", {})
        if color:
            values["color"] = color.lower()
        elif previous:
            values["color"] = order_color(previous, legacy_colors)
        else:
            values["color"] = new_order_color(store, legacy_colors)
        old_names = {phase_key(item["name"]) for item in (previous or {}).get("phases", [])}
        recent = recent_phase_names(store, (item["name"] for item in values["phases"] if phase_key(item["name"]) not in old_names))
        saved_id = store.save_order(values, order_id, settings={"recent_phases": recent})
        return {"id": saved_id}

    @staticmethod
    def _ai_config(store, payload):
        if not payload:
            return store.settings("ai_config", {"base_url": "", "model": ""})
        from ai_import import normalize_endpoint

        base = str(payload.get("base_url") or "").strip()
        model = str(payload.get("model") or "").strip()
        if base:
            normalize_endpoint(base)
        config = {"base_url": base, "model": model}
        store.put("ai_config", config)
        return config

    @staticmethod
    def _agent_list(store, payload):
        orders = store.orders()
        if not payload.get("include_done"):
            orders = [order for order in orders if not order["done"]]
        return orders

    def _agent_apply(self, store, payload):
        from agent_import import apply_orders

        return apply_orders(self, store, payload)

    @staticmethod
    def _schedule(store, payload):
        order = find_order(store, payload.get("id"))
        if order["done"]:
            raise ValueError("这笔稿件已完稿。")
        if [order["start"], order["end"]] != payload.get("previous"):
            raise ValueError("排期已更新，请刷新后再拖动。")
        start, end = [data.parse_date(payload[key]).isoformat() if payload.get(key) else "" for key in ("start", "end")]
        if start and end and end < start:
            raise ValueError("制作结束不能早于开始。")
        order.update(start=start, end=end)
        store.save_order(order, order["id"])

    @staticmethod
    def _set_start(store, payload):
        order = find_order(store, payload.get("id"))
        if order["done"]:
            raise ValueError("这笔稿件已完稿。")
        start = data.parse_date(payload.get("start", "")).isoformat()
        if order["end"] and start > order["end"]:
            raise ValueError("请选择制作结束日或更早的日期。")
        order["start"] = start
        store.save_order(order, order["id"])

    @staticmethod
    def _order_done(store, payload):
        order = find_order(store, payload.get("id"))
        if payload.get("expected_revision") != order_revision(order):
            raise ValueError("订单已变更，请重新选择。")
        done = payload.get("done")
        if not isinstance(done, bool):
            raise ValueError("请选择订单完成状态。")
        data.set_order_done(order, done)
        store.save_order(order, order["id"])

    @staticmethod
    def _undo_order(store, _payload):
        return store.replay_order()

    @staticmethod
    def _redo_order(store, _payload):
        return store.replay_order(redo=True)

    @staticmethod
    def _history(store, payload):
        return store.history(payload.get("id"))

    @staticmethod
    def _phase(store, payload):
        order = find_order(store, payload.get("id"))
        name = data.phase_name(str(payload.get("name") or ""))
        if not 1 <= len(name) <= 40:
            raise ValueError("节点名称需要 1 到 40 个字。")
        when = str(payload.get("date") or "")
        key = phase_key(name)
        existing = next((phase for phase in order["phases"] if phase_key(phase["name"]) == key), None)
        phase = existing if existing is not None else {"name": name, "done": False}
        set_phase_dates(phase, when, payload.get("end"))
        if existing is None:
            order["phases"].append(phase)
        store.save_order(order, order["id"], settings={"recent_phases": recent_phase_names(store, [name])})

    @staticmethod
    def _phase_update(store, payload):
        order = find_order(store, payload.get("id"))
        index = payload.get("index")
        expected = payload.get("expected", {})
        if type(index) is not int or not 0 <= index < len(order["phases"]):
            raise ValueError("这个节点已变更，请重新选择。")
        phase = order["phases"][index]
        if (phase["name"], phase["date"], phase.get("end", ""), phase["done"]) != (
            data.phase_name(str(expected.get("name") or "")), expected.get("date"), expected.get("end", ""), expected.get("done"),
        ):
            raise ValueError("这个节点已变更，请重新选择。")
        extras = None
        if payload.get("remove"):
            order["phases"].pop(index)
        else:
            changes = payload.get("changes", {})
            if "name" in changes:
                name = data.phase_name(str(changes["name"] or ""))
                if not 1 <= len(name) <= 40:
                    raise ValueError("节点名称需要 1 到 40 个字。")
                if phase_key(name) != phase_key(phase["name"]):
                    extras = {"recent_phases": recent_phase_names(store, [name])}
                phase["name"] = name
            if "date" in changes or "end" in changes:
                set_phase_dates(phase, str(changes.get("date", phase["date"]) or ""), changes.get("end"))
            if "done" in changes:
                phase["done"] = bool(changes["done"])
        store.save_order(order, order["id"], settings=extras)
        return phase

    @staticmethod
    def _phase_shortcut(store, payload):
        button = payload.get("button")
        modifiers = payload.get("modifiers", [])
        if (type(button) is not int or button not in (0, 1) or not isinstance(modifiers, list)
                or any(key not in PHASE_MODIFIERS for key in modifiers)):
            raise ValueError("请选择有效的节点拖动快捷键。")
        if button == 0 and not modifiers:
            raise ValueError("左键需要搭配至少一个修饰键，避免和制作排期的拖动冲突。")
        shortcut = {"button": button, "modifiers": [key for key in PHASE_MODIFIERS if key in modifiers]}
        store.put("phase_shortcut", shortcut)
        return shortcut

    @staticmethod
    def _set_deleted(store, payload):
        number = payload.get("id")
        deleted = bool(payload.get("enabled"))
        matches = [order for order in store.orders(deleted=not deleted) if order["id"] == number]
        if not matches:
            return
        order = matches[0]
        if deleted:
            order["deleted_at"] = datetime.now(data.SHANGHAI).isoformat(timespec="seconds")
        else:
            order.pop("deleted_at", None)
        store.save_order(order, number)

    @staticmethod
    def _appearance(store, payload):
        preset, mode = payload.get("preset"), payload.get("mode")
        if preset not in PRESETS or mode not in MODES:
            raise ValueError("请选择有效的配色和显示模式。")
        clean = {}
        for key, colors in payload.get("overrides", {}).items():
            pieces = key.split(":")
            if len(pieces) != 2 or pieces[0] not in MODES or pieces[1] not in PRESETS:
                continue
            clean[key] = {name: value for name, value in colors.items()
                          if name in COLOR_KEYS and isinstance(value, str) and COLOR.fullmatch(value)}
        store.put("appearance", {"preset": preset, "mode": mode, "overrides": clean})

    @staticmethod
    def _startup(_store, payload):
        enabled = bool(payload.get("enabled"))
        host.set_startup(enabled)
        return host.startup_enabled()

    @staticmethod
    def _progress(store, payload):
        tab = payload.get("tab")
        if tab not in {"work", "income"}:
            raise ValueError("请选择进度视图。")
        store.put("progress", {"expanded": bool(payload.get("expanded")), "tab": tab})

    @staticmethod
    def _phase_color(store, payload):
        key = data.phase_name(phase_key(str(payload.get("key") or "")))
        color = payload.get("color")
        if not 1 <= len(key) <= 40 or color is not None and (not isinstance(color, str) or not COLOR.fullmatch(color)):
            raise ValueError("请选择有效的节点颜色。")
        colors = phase_colors(store)
        if color is None:
            colors.pop(key, None)
        else:
            colors[key] = color
        store.put("phase_colors", colors)

    def _window_control(self, _store, payload):
        mode = payload.get("mode")
        if not self._window:
            return
        if self._dock and mode in ("drag", "toggle_dock", "undock"):
            from System import Action

            callback = {"drag": self._dock.begin_drag, "toggle_dock": self._dock.toggle, "undock": self._dock.undock}[mode]
            self._window.native.BeginInvoke(Action(callback))
        elif mode == "minimize":
            self._window.minimize()
        elif mode == "maximize":
            if self._handle and host.is_maximized(self._handle):
                self._window.restore()
            else:
                self._window.maximize()
        elif mode == "close":
            # Destroy asynchronously so the message handler can release the database lock.
            thread = threading.Timer(0.05, self._window.destroy)
            thread.daemon = True
            thread.start()

    @staticmethod
    def _agenda_order(store, payload):
        day = data.parse_date(str(payload.get("day") or "")).isoformat()
        keys = payload.get("keys")
        if not isinstance(keys, list) or any(not isinstance(key, str) or not key for key in keys):
            raise ValueError("当天安排的顺序无效。")
        order = store.settings("agenda_order", {})
        order[day] = list(dict.fromkeys(keys))
        store.put("agenda_order", order)

    @staticmethod
    def _daily_progress(store, payload):
        order = find_order(store, payload.get("id"))
        day = data.parse_date(str(payload.get("day") or "")).isoformat()
        done = payload.get("done")
        if not isinstance(done, bool):
            raise ValueError("请选择有效的当天推进状态。")
        marked = set(order.get("daily_progress", []))
        if done == (day in marked):
            return
        if done:
            marked.add(day)
        else:
            marked.discard(day)
        if marked:
            order["daily_progress"] = sorted(marked)
        else:
            order.pop("daily_progress", None)
        store.save_order(order, order["id"])

    @staticmethod
    def _color(store, payload):
        order = find_order(store, payload.get("id"))
        color = payload.get("color") or ""
        if not isinstance(color, str) or not COLOR.fullmatch(color):
            raise ValueError("请选择有效的订单颜色。")
        order["color"] = color.lower()
        store.save_order(order, order["id"])

    @staticmethod
    def _settings(store, payload):
        offsets = set(payload.get("reminders", []))
        if any(type(value) is not int or not 0 <= value <= 365 for value in offsets):
            raise ValueError("提醒天数应为 0 到 365 的整数。")
        capacity = data.decimal_value(str(payload.get("capacity") or ""), "每日可用工时")
        if capacity and Decimal(capacity) > 24:
            raise ValueError("每日可用工时不能大于 24。")
        store.put("reminders", sorted(offsets, reverse=True))
        store.put("capacity", capacity or "")
        store.put("popup", bool(payload.get("popup")))
        if "completion_fireworks" in payload:
            store.put("completion_fireworks", bool(payload["completion_fireworks"]))

    def _pin(self, store, payload):
        value = bool(payload.get("enabled"))
        if self._window:
            self._window.on_top = value
        store.put("pin", value)

    @staticmethod
    def _seen(store, payload):
        store.dismiss([key for key in payload.get("keys", []) if isinstance(key, str)])

    @staticmethod
    def _open_order(store, payload):
        order = find_order(store, payload.get("id"))
        if re.match(r"^https?://[^\s/]+", order["link"], re.I):
            webbrowser.open(order["link"])

    def _ready(self):
        from System import Action

        with self._lock, closing(data.Store(self._path)) as store:
            saved = store.settings("window", None)
            dock = store.settings("window_dock", None)

        def restore():
            self._handle = self._window.native.Handle.ToInt64()
            self._dock = host.CalendarDock(self._window, self._handle, self._dock_changed, self._queue_position)
            self._dock.restore(saved, dock)

        self._window.native.BeginInvoke(Action(restore))

    def _dock_changed(self):
        browser = self._window.native.browser.webview.CoreWebView2
        if browser is not None:
            browser.ExecuteScriptAsync("window.applyCalendarDock?.(" + json.dumps(self._dock.layout) + ")")
        self._queue_position()

    def _remember_window(self):
        if self._position_timer:
            self._position_timer.cancel()
            self._position_timer = None
        if self._dock and not self._dock.drag and (rect := host.normal_rect(self._handle)):
            with self._lock, closing(data.Store(self._path)) as store:
                docked = self._dock.mode != "full"
                full = self._dock.full_rect if docked else rect
                if full:
                    store.put("window", full)
                store.put("window_dock", dict(self._dock.layout, rect=rect) if docked else None)

    def _queue_position(self, *_):
        if not self._dock or self._dock.drag:
            return
        if self._position_timer:
            self._position_timer.cancel()
        self._position_timer = threading.Timer(0.45, self._remember_window)
        self._position_timer.daemon = True
        self._position_timer.start()


def find_order(store, number):
    order = next((row for row in store.orders() if row["id"] == number), None)
    if order is None:
        raise ValueError("找不到这笔订单。")
    return order


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=ROOT / "calendar.sqlite3")
    parser.add_argument("--enable-startup", action="store_true")
    args = parser.parse_args()
    if args.enable_startup:
        host.set_startup(True)
        return
    path = args.data.resolve()
    mutex = host.single_instance(path)
    if not mutex:
        return
    try:
        host.set_taskbar_identity()
        import webview

        api = CalendarAPI(path)
        with closing(data.Store(path)) as store:
            pin = store.settings("pin", False)
        window = api._window = webview.create_window(
            "排单日历 · 开发版", str(ROOT / "ui" / "index.html"), js_api=api,
            width=1160, height=820, min_size=(620, 500), on_top=pin,
            text_select=True, background_color="#f4f0e8", frameless=True, easy_drag=False,
        )
        window.events.shown += api._ready
        window.events.moved += api._queue_position
        window.events.resized += api._queue_position
        window.events.closing += api._remember_window
        webview.start(gui="edgechromium", http_server=True, icon=str(ROOT / "ui" / "calendar.ico"))
    finally:
        host.kernel32.CloseHandle(mutex)
