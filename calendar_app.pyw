import ctypes
from calendar_desktop import main


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        ctypes.windll.user32.MessageBoxW(0, str(error), "排单日历", 0x10)
        raise
