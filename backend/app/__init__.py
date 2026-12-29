import logging
import os
from pathlib import Path
from flask import Flask, jsonify, send_from_directory
from flask_cors import CORS

from backend.app.config import Config
from backend.app.models.database import init_db
from backend.app.api.routes import api_bp
from backend.app.services.precomputed_service import PrecomputedService

def create_app():
    logging.basicConfig(
        level=logging.INFO,
        format="[%(asctime)s] %(levelname)s in %(module)s: %(message)s"
    )

    app = Flask(__name__)
    app.config.from_object(Config)

    # Restrict CORS to configured frontend origins (or same-origin when deployed behind single container)
    allow_all = os.environ.get("CORS_ALLOW_ALL", "0") == "1"
    CORS(app, origins="*" if allow_all else Config.ALLOWED_ORIGINS, supports_credentials=True)

    # Initialize SQLite tables and register precomputed SEQC2 chr21 run if present
    init_db()
    PrecomputedService.ensure_precomputed_job_registered()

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

    dist_dir = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
    if dist_dir.exists():
        app.static_folder = str(dist_dir)
        app.static_url_path = ""

        @app.route("/", defaults={"path": ""})
        @app.route("/<path:path>")
        def serve_frontend(path):
            if path == "api" or path.startswith("api/"):
                return jsonify({"error": "Endpoint not found"}), 404
            if path and (dist_dir / path).exists() and (dist_dir / path).is_file():
                return send_from_directory(dist_dir, path)
            return send_from_directory(dist_dir, "index.html")

    return app
