"""Double-click entry point for Windows, also used for the optional portable build."""

import sys

if __name__ == "__main__":
    try:
        from scripts.studio import main

        raise SystemExit(main())
    except Exception as exc:
        if sys.platform == "win32" and sys.stderr is None and "--self-check" not in sys.argv:
            import ctypes

            ctypes.windll.user32.MessageBoxW(None, str(exc), "아키리터치 실행 오류", 16)
        else:
            raise
