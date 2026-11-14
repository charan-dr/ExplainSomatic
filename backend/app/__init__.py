import logging
from flask import Flask, jsonify
from flask_cors import CORS

from backend.app.config import Config
from backend.app.models.database import init_db
from backend.app.api.routes import api_bp

def create_app():
    logging.basicConfig(
        level=logging.INFO,
        format="[%(asctime)s] %(levelname)s in %(module)s: %(message)s"
    )

    app = Flask(__name__)
    app.config.from_object(Config)

    # Restrict CORS to configured frontend origins
    CORS(app, origins=Config.ALLOWED_ORIGINS, supports_credentials=True)

    # Initialize SQLite tables
    init_db()

    # Register API blueprint
    app.register_blueprint(api_bp)

    @app.errorhandler(404)
    def not_found(e):
        return jsonify({"error": "Resource not found"}), 404

    @app.errorhandler(400)
    def bad_request(e):
        return jsonify({"error": "Bad request"}), 400

    @app.errorhandler(500)
    def server_error(e):
        return jsonify({"error": "Internal server error"}), 500

    import os
    from flask import send_from_directory
    from pathlib import Path

    dist_dir = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
    if dist_dir.exists():
        app.static_folder = str(dist_dir)
        app.static_url_path = ""

        @app.route("/", defaults={"path": ""})
        @app.route("/<path:path>")
        def serve_frontend(path):
            if path and (dist_dir / path).exists():
                return send_from_directory(dist_dir, path)
            return send_from_directory(dist_dir, "index.html")

    return app
