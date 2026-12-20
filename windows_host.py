import ctypes
import hashlib
import subprocess
import sys
import winreg
from ctypes import wintypes
from pathlib import Path


RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_NAME = "ArtistOrderCalendarDev"
APP_ID = "ArtistOrderCalendar.Development"
user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
dwmapi = ctypes.windll.dwmapi
comctl32 = ctypes.windll.comctl32
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
kernel32.CreateMutexW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)
kernel32.CreateMutexW.restype = wintypes.HANDLE
kernel32.CloseHandle.argtypes = (wintypes.HANDLE,)
user32.GetAncestor.argtypes = (wintypes.HWND, wintypes.UINT)
user32.GetAncestor.restype = wintypes.HWND
user32.GetWindowRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
user32.MonitorFromRect.argtypes = (ctypes.POINTER(wintypes.RECT), wintypes.DWORD)
user32.MonitorFromRect.restype = wintypes.HANDLE
user32.SetWindowPos.argtypes = (wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                               ctypes.c_int, ctypes.c_int, wintypes.UINT)


class MonitorInfo(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("bounds", wintypes.RECT),
                ("work", wintypes.RECT), ("flags", wintypes.DWORD)]


user32.GetMonitorInfoW.argtypes = (wintypes.HANDLE, ctypes.POINTER(MonitorInfo))
user32.IsIconic.argtypes = (wintypes.HWND,)
user32.IsZoomed.argtypes = (wintypes.HWND,)
user32.GetWindowLongW.argtypes = (wintypes.HWND, ctypes.c_int)
user32.GetWindowLongW.restype = wintypes.LONG
user32.SetWindowLongW.argtypes = (wintypes.HWND, ctypes.c_int, wintypes.LONG)
user32.SetWindowLongW.restype = wintypes.LONG
user32.GetCursorPos.argtypes = (ctypes.POINTER(wintypes.POINT),)
user32.GetAsyncKeyState.argtypes = (ctypes.c_int,)
user32.GetAsyncKeyState.restype = ctypes.c_short
user32.GetDpiForWindow.argtypes = (wintypes.HWND,)
user32.GetDpiForWindow.restype = wintypes.UINT
user32.SetWindowRgn.argtypes = (wintypes.HWND, wintypes.HRGN, wintypes.BOOL)
gdi32.CreateRoundRectRgn.argtypes = (ctypes.c_int,) * 6
gdi32.CreateRoundRectRgn.restype = wintypes.HRGN
gdi32.DeleteObject.argtypes = (wintypes.HGDIOBJ,)
dwmapi.DwmSetWindowAttribute.argtypes = (wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD)
dwmapi.DwmExtendFrameIntoClientArea.argtypes = (wintypes.HWND, ctypes.c_void_p)
DWMWA_NCRENDERING_POLICY = 2
DWMWA_WINDOW_CORNER_PREFERENCE = 33
DWMWA_BORDER_COLOR = 34
WM_SIZE, WM_NCCALCSIZE, WM_NCHITTEST, WM_NCDESTROY = 0x0005, 0x0083, 0x0084, 0x0082
WindowSubclass = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT,
                                    wintypes.WPARAM, wintypes.LPARAM, ctypes.c_size_t, ctypes.c_size_t)
comctl32.SetWindowSubclass.argtypes = (wintypes.HWND, WindowSubclass, ctypes.c_size_t, ctypes.c_size_t)
comctl32.RemoveWindowSubclass.argtypes = (wintypes.HWND, WindowSubclass, ctypes.c_size_t)
comctl32.DefSubclassProc.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
comctl32.DefSubclassProc.restype = ctypes.c_ssize_t


def startup_command():
    executable = Path(sys.executable).with_name("pythonw.exe")
    script = Path(__file__).with_name("calendar_app.pyw")
    return subprocess.list2cmdline([str(executable), str(script)])


def startup_enabled():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            return winreg.QueryValueEx(key, RUN_NAME)[0] == startup_command()
    except FileNotFoundError:
        return False


def set_startup(enabled):
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
        if enabled:
            winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, startup_command())
        else:
            try:
                winreg.DeleteValue(key, RUN_NAME)
            except FileNotFoundError:
                pass


def set_taskbar_identity():
    set_app_id = ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID
    set_app_id.argtypes = (wintypes.LPCWSTR,)
    set_app_id.restype = ctypes.c_long
    set_app_id(APP_ID)


def single_instance(path):
    digest = hashlib.sha256(str(path).casefold().encode()).hexdigest()[:20]
    handle = kernel32.CreateMutexW(None, False, f"Local\\ArtistCalendar-{digest}")
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    if ctypes.get_last_error() == 183:
        kernel32.CloseHandle(handle)
        return None
    return handle


def window_handle(root):
    return user32.GetAncestor(root.winfo_id(), 2) or root.winfo_id()


def window_rect(root):
    return read_rect(window_handle(root))


def normal_rect(handle):
    if not user32.IsIconic(handle) and not user32.IsZoomed(handle):
        return read_rect(handle)
    return None


def is_maximized(handle):
    return bool(user32.IsZoomed(handle))


def enable_resize(handle, enabled=True):
    # The WebView renders the title bar. Keep the system's sizing frame and window commands.
    style = user32.GetWindowLongW(handle, -16)
    if enabled:
        style |= 0x000f0000
    else:
        style &= ~0x00050000
    user32.SetWindowLongW(handle, -16, style)
    user32.SetWindowPos(handle, None, 0, 0, 0, 0, 0x0037)


def cursor_position():
    point = wintypes.POINT()
    if user32.GetCursorPos(ctypes.byref(point)):
        return point.x, point.y


def monitor_work_area(bounds):
    rect = wintypes.RECT(*bounds)
    monitor = user32.MonitorFromRect(ctypes.byref(rect), 2)
    info = MonitorInfo(size=ctypes.sizeof(MonitorInfo))
    if user32.GetMonitorInfoW(monitor, ctypes.byref(info)):
        return info.work.left, info.work.top, info.work.right, info.work.bottom


def dock_edge(bounds, work, threshold):
    left, right = abs(bounds[0] - work[0]), abs(bounds[2] - work[2])
    if min(left, right) <= threshold:
        return "left" if left <= right else "right"


def set_window_rect(handle, bounds):
    left, top, right, bottom = bounds
    user32.SetWindowPos(handle, None, left, top, right - left, bottom - top, 0x0014)


def clip_window_corners(handle, width, height, radius):
    diameter = min(2 * radius, width, height)
    region = gdi32.CreateRoundRectRgn(0, 0, width + 1, height + 1, diameter, diameter)
    # Windows owns the region after a successful SetWindowRgn call.
    if region and not user32.SetWindowRgn(handle, region, True):
        gdi32.DeleteObject(region)


def hide_system_frame(handle):
    # The browser draws the complete frame. Remove pywebview's extended DWM margins.
    margins = (ctypes.c_int * 4)()
    dwmapi.DwmExtendFrameIntoClientArea(handle, ctypes.byref(margins))
    attributes = {
        DWMWA_NCRENDERING_POLICY: 1,
        DWMWA_WINDOW_CORNER_PREFERENCE: 1,
        DWMWA_BORDER_COLOR: 0xFFFFFFFE,
    }
    for attribute, value in attributes.items():
        setting = wintypes.DWORD(value)
        dwmapi.DwmSetWindowAttribute(handle, attribute, ctypes.byref(setting), ctypes.sizeof(setting))


class CalendarDock:
    def __init__(self, window, handle, on_change, on_drag_end):
        from System.Windows.Forms import Timer

        self.window = window
        self.handle = handle
        self.on_change = on_change
        self.on_drag_end = on_drag_end
        self.edge = None
        self.mode = "full"
        self.revision = 0
        self.full_rect = None
        self.drag = None
        self._full_clip = None
        self.timer = Timer()
        self.timer.Interval = 16
        self.timer.Tick += self._move_drag
        self._window_subclass = WindowSubclass(self._frame_message)
        comctl32.SetWindowSubclass(handle, self._window_subclass, 1, 0)
        hide_system_frame(handle)
        enable_resize(handle)

    @property
    def layout(self):
        return {"mode": self.mode, "edge": self.edge, "revision": self.revision}

    def _pixels(self, value):
        return round(value * (user32.GetDpiForWindow(self.handle) or 96) / 96)

    def _frame_message(self, hwnd, message, wparam, lparam, subclass_id, _reference):
        if message == WM_NCCALCSIZE:
            if is_maximized(hwnd):
                rect = ctypes.cast(lparam, ctypes.POINTER(wintypes.RECT)).contents
                work = monitor_work_area((rect.left, rect.top, rect.right, rect.bottom))
                if work:
                    rect.left, rect.top, rect.right, rect.bottom = work
            return 0
        if message == WM_NCHITTEST and self.mode == "full" and not is_maximized(hwnd):
            x, y = ctypes.c_short(lparam & 0xffff).value, ctypes.c_short((lparam >> 16) & 0xffff).value
            if bounds := read_rect(hwnd):
                left, top, right, bottom = bounds
                edge = self._pixels(5)
                horizontal = -1 if x < left + edge else 1 if x >= right - edge else 0
                vertical = -1 if y < top + edge else 1 if y >= bottom - edge else 0
                hit = ((13, 12, 14), (10, 1, 11), (16, 15, 17))
                return hit[vertical + 1][horizontal + 1]
        if message == WM_NCDESTROY:
            comctl32.RemoveWindowSubclass(hwnd, self._window_subclass, subclass_id)
            self.stop()
        result = comctl32.DefSubclassProc(hwnd, message, wparam, lparam)
        if message == WM_SIZE and self.mode == "full":
            self._round_full_window()
        return result

    def _round_full_window(self):
        bounds = normal_rect(self.handle)
        if bounds is None:
            if self._full_clip:
                self._full_clip = None
                user32.SetWindowRgn(self.handle, None, True)
            return
        left, top, right, bottom = bounds
        size = right - left, bottom - top, self._pixels(14)
        if size != self._full_clip:
            self._full_clip = size
            clip_window_corners(self.handle, *size)

    def stop(self):
        self.timer.Stop()
        self.drag = None

    def restore(self, full_rect, saved):
        restore_rect(self.handle, full_rect)
        self.full_rect = normal_rect(self.handle)
        self._round_full_window()
        if not isinstance(saved, dict):
            return
        edge, mode, rect = saved.get("edge"), saved.get("mode"), saved.get("rect")
        if edge in ("left", "right") and mode in ("agenda", "rail") and isinstance(rect, list) and len(rect) == 4:
            work = monitor_work_area(rect)
            if work:
                self._dock(edge, mode, work, rect[1])

    def begin_drag(self):
        if self.drag or not user32.GetAsyncKeyState(0x01) & 0x8000:
            return
        cursor = cursor_position()
        if not cursor:
            return
        bounds = read_rect(self.handle)
        if not bounds:
            return
        if is_maximized(self.handle):
            from System.Windows.Forms import FormWindowState

            self.window.native.WindowState = FormWindowState.Normal
            bounds = normal_rect(self.handle)
            if not bounds:
                return
            width, height = bounds[2] - bounds[0], bounds[3] - bounds[1]
            x, y = cursor[0] - width // 2, cursor[1] - self._pixels(16)
            bounds = [x, y, x + width, y + height]
        self.drag = (cursor, bounds)
        self.timer.Start()

    def _move_drag(self, _sender, _args):
        if not self.drag:
            return
        cursor = cursor_position()
        if not cursor:
            self.stop()
            return
        start, original = self.drag
        dx, dy = cursor[0] - start[0], cursor[1] - start[1]
        bounds = [original[0] + dx, original[1] + dy, original[2] + dx, original[3] + dy]
        if user32.GetAsyncKeyState(0x01) & 0x8000:
            set_window_rect(self.handle, bounds)
            return
        self.stop()
        x, y = cursor
        cursor_rect = (x, y, x + 1, y + 1)
        work = monitor_work_area(cursor_rect)
        threshold = self._pixels(28)
        edge = (dock_edge(cursor_rect, work, threshold) or dock_edge(bounds, work, threshold)) if work else None
        if edge:
            if self.mode == "full":
                self.full_rect = bounds
            self._dock(edge, "agenda" if self.mode == "full" else self.mode, work, bounds[1])
        elif self.mode != "full":
            self.undock(cursor)
        else:
            restore_rect(self.handle, bounds)
        self.on_drag_end()

    def toggle(self):
        bounds = read_rect(self.handle)
        if self.edge and bounds and (work := monitor_work_area(bounds)):
            self._dock(self.edge, "agenda" if self.mode == "rail" else "rail", work, bounds[1])

    def _dock(self, edge, mode, work, top):
        from System.Drawing import Size

        self.edge, self.mode = edge, mode
        self.revision += 1
        self._full_clip = None
        self.window.native.MinimumSize = Size(1, 1)
        enable_resize(self.handle, False)
        left, work_top, right, bottom = work
        width = min(right - left, self._pixels(25 if mode == "rail" else 322))
        height = min(bottom - work_top, self._pixels(336))
        x = left if edge == "left" else right - width
        y = max(work_top, min(top, bottom - height))
        set_window_rect(self.handle, [x, y, x + width, y + height])
        clip_window_corners(self.handle, width, height, self._pixels(8 if mode == "rail" else 14))
        self.on_change()

    def undock(self, cursor=None):
        if self.mode == "full":
            return
        from System.Drawing import Size

        self.mode, self.edge = "full", None
        self.revision += 1
        user32.SetWindowRgn(self.handle, None, True)
        self.window.native.MinimumSize = Size(self._pixels(620), self._pixels(500))
        enable_resize(self.handle)
        bounds = self.full_rect
        if bounds and cursor:
            width, height = bounds[2] - bounds[0], bounds[3] - bounds[1]
            x, y = cursor[0] - width // 2, cursor[1] - self._pixels(16)
            bounds = [x, y, x + width, y + height]
        restore_rect(self.handle, bounds)
        self._round_full_window()
        self.on_change()


def read_rect(handle):
    rect = wintypes.RECT()
    if user32.GetWindowRect(handle, ctypes.byref(rect)):
        return [rect.left, rect.top, rect.right, rect.bottom]
    return None


def place_owned(window, owner, *, center=False, anchor=None):
    bounds, dialog = window_rect(owner), window_rect(window)
    if not bounds or not dialog:
        return
    left, top, right, bottom = bounds
    width = min(dialog[2] - dialog[0], right - left)
    height = min(dialog[3] - dialog[1], bottom - top)
    if width <= 0 or height <= 0:
        return
    if anchor:
        x, y = anchor
        if y + height > bottom:
            y -= height
    elif center:
        x, y = (left + right - width) // 2, (top + bottom - height) // 2
    else:
        x, y = dialog[:2]
    x = max(left, min(x, right - width))
    y = max(top, min(y, bottom - height))
    if [x, y, x + width, y + height] != dialog:
        user32.SetWindowPos(window_handle(window), None, x, y, width, height, 0x0004 | 0x0010)


def restore_position(root, saved):
    restore_rect(window_handle(root), saved)


def restore_rect(handle, saved):
    if not isinstance(saved, list) or len(saved) != 4:
        return
    left, top, right, bottom = saved
    work = monitor_work_area(saved)
    if not work:
        return
    work_left, work_top, work_right, work_bottom = work
    width = min(right - left, work_right - work_left)
    height = min(bottom - top, work_bottom - work_top)
    if width <= 0 or height <= 0:
        return
    x = max(work_left, min(left, work_right - width))
    y = max(work_top, min(top, work_bottom - height))
    set_window_rect(handle, [x, y, x + width, y + height])
