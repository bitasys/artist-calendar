import ctypes
import hashlib
import subprocess
import sys
import winreg
from ctypes import wintypes
from pathlib import Path


RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_NAME = "ArtistOrderCalendar"
APP_ID = "ArtistOrderCalendar.Desktop"
user32 = ctypes.windll.user32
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
user32.SendMessageW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
user32.SendMessageW.restype = ctypes.c_ssize_t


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


def enable_resize(handle):
    # The WebView renders the title bar. Keep the system's sizing frame and window commands.
    style = user32.GetWindowLongW(handle, -16)
    user32.SetWindowLongW(handle, -16, style | 0x00070000 | 0x00080000)
    user32.SetWindowPos(handle, None, 0, 0, 0, 0, 0x0037)


def begin_caption_drag(handle):
    # Run on the window thread so the OS can take over mouse capture and snap.
    point = wintypes.POINT()
    if not user32.GetAsyncKeyState(0x01) & 0x8000 or not user32.GetCursorPos(ctypes.byref(point)):
        return
    position = (point.x & 0xFFFF) | ((point.y & 0xFFFF) << 16)
    user32.ReleaseCapture()
    user32.SendMessageW(handle, 0x00A1, 2, position)


def round_window(handle):
    preference = ctypes.c_int(2)
    ctypes.windll.dwmapi.DwmSetWindowAttribute(wintypes.HWND(handle), 33,
                                               ctypes.byref(preference), ctypes.sizeof(preference))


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
    rect = wintypes.RECT(left, top, right, bottom)
    monitor = user32.MonitorFromRect(ctypes.byref(rect), 2)
    info = MonitorInfo(size=ctypes.sizeof(MonitorInfo))
    if not user32.GetMonitorInfoW(monitor, ctypes.byref(info)):
        return
    work = info.work
    width = min(right - left, work.right - work.left)
    height = min(bottom - top, work.bottom - work.top)
    if width <= 0 or height <= 0:
        return
    x = max(work.left, min(left, work.right - width))
    y = max(work.top, min(top, work.bottom - height))
    user32.SetWindowPos(handle, None, x, y, width, height, 0x0004 | 0x0010)
