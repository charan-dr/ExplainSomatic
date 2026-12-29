import os
import sys
from pathlib import Path

# Add project root to sys.path
BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

# Add core dir to sys.path
CORE_DIR = BASE_DIR / "core"
if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))

from backend.app import create_app

app = create_app()

if __name__ == "__main__":
    has_cloud_port = "PORT" in os.environ
    host = os.environ.get("FLASK_HOST", "0.0.0.0" if has_cloud_port else "127.0.0.1")
    port = int(os.environ.get("PORT", os.environ.get("FLASK_PORT", 5000)))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"

    print(f"Starting ExplainSomatic Backend on http://{host}:{port}")
    app.run(host=host, port=port, debug=debug)
