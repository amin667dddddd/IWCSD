# IWCSD MO2 Companion - read-only download verification bridge
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import mobase

try:
    from PyQt6.QtWidgets import (
        QWidget, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
        QTableWidget, QTableWidgetItem, QMessageBox, QHeaderView
    )
    from PyQt6.QtCore import Qt, QTimer
except ImportError:
    from PyQt5.QtWidgets import (
        QWidget, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
        QTableWidget, QTableWidgetItem, QMessageBox, QHeaderView
    )
    from PyQt5.QtCore import Qt, QTimer


HOST = "127.0.0.1"
PORT = 8765
MAX_EVENTS = 300


class IWCSDPlugin(mobase.IPluginTool):
    def __init__(self):
        super().__init__()
        self._organizer = None
        self._server = None
        self._server_thread = None
        self._lock = threading.RLock()
        self._events = []
        self._widget = None
        self._table = None
        self._status = None
        self._downloads_path = ""

    def init(self, organizer):
        self._organizer = organizer
        try:
            self._downloads_path = str(organizer.downloadsPath())
        except Exception:
            self._downloads_path = ""
        self._start_server()
        return True

    def name(self):
        return "IWCSD MO2 Companion"

    def author(self):
        return "IWCSD Project"

    def description(self):
        return "Verifies IWCSD browser downloads against the active MO2 Downloads directory."

    def version(self):
        return mobase.VersionInfo(2, 0, 0, mobase.ReleaseType.FINAL)

    def isActive(self):
        return True

    def settings(self):
        return []

    def displayName(self):
        return "IWCSD - Download Monitor"

    def tooltip(self):
        return "Monitor IWCSD clicks, download results and MO2 Downloads-folder delivery."

    def icon(self):
        try:
            from PyQt6.QtGui import QIcon
        except ImportError:
            from PyQt5.QtGui import QIcon
        return QIcon()

    def setParentWidget(self, parent):
        pass

    def _start_server(self):
        if self._server is not None:
            return
        plugin = self

        class Handler(BaseHTTPRequestHandler):
            def _headers(self, code=200):
                self.send_response(code)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()

            def do_OPTIONS(self):
                self._headers(204)

            def do_GET(self):
                if self.path == "/health":
                    self._headers()
                    self.wfile.write(json.dumps({"ok": True, "service": "IWCSD-MO2", "version": "2.0.0"}).encode("utf-8"))
                    return
                if self.path == "/status":
                    self._headers()
                    self.wfile.write(json.dumps(plugin.snapshot(), ensure_ascii=False).encode("utf-8"))
                    return
                self._headers(404)
                self.wfile.write(b'{"ok":false,"error":"not_found"}')

            def do_POST(self):
                if self.path != "/event":
                    self._headers(404)
                    self.wfile.write(b'{"ok":false,"error":"not_found"}')
                    return
                try:
                    length = min(int(self.headers.get("Content-Length", "0")), 65536)
                    payload = json.loads(self.rfile.read(length).decode("utf-8"))
                    if not isinstance(payload, dict) or not isinstance(payload.get("type"), str):
                        raise ValueError("invalid event")
                    plugin.add_event(payload)
                    self._headers(202)
                    self.wfile.write(b'{"ok":true}')
                except Exception as exc:
                    self._headers(400)
                    self.wfile.write(json.dumps({"ok": False, "error": str(exc)}).encode("utf-8"))

            def log_message(self, fmt, *args):
                return

        try:
            self._server = ThreadingHTTPServer((HOST, PORT), Handler)
            self._server.daemon_threads = True
            self._server_thread = threading.Thread(target=self._server.serve_forever, daemon=True)
            self._server_thread.start()
        except OSError:
            self._server = None

    def _stop_server(self):
        if self._server:
            try:
                self._server.shutdown()
                self._server.server_close()
            except Exception:
                pass
            self._server = None

    def add_event(self, event):
        event = dict(event)
        event["receivedAt"] = int(time.time() * 1000)
        with self._lock:
            self._events.append(event)
            self._events = self._events[-MAX_EVENTS:]

    def _safe_filename(self, value):
        # Chrome supplies an absolute path; only the basename is used for MO2-folder checks.
        return os.path.basename(str(value or "").replace("\\\\", "/"))

    def _verify_event(self, event):
        if event.get("type") != "download_complete":
            return "Waiting / browser event"
        filename = self._safe_filename(event.get("filename"))
        if not filename:
            return "Completed in browser, filename unavailable"
        if not self._downloads_path or not os.path.isdir(self._downloads_path):
            return "MO2 Downloads path unavailable"
        candidate = os.path.join(self._downloads_path, filename)
        if os.path.isfile(candidate):
            try:
                size = os.path.getsize(candidate)
            except OSError:
                size = 0
            if size > 0:
                return "Archive received by MO2"
            return "File exists but is empty"
        return "Downloaded outside MO2 Downloads folder"

    def snapshot(self):
        with self._lock:
            events = list(self._events)
        enriched = []
        for event in events[-100:]:
            item = dict(event)
            item["mo2Check"] = self._verify_event(item)
            enriched.append(item)
        return {
            "ok": True,
            "version": "2.0.0",
            "downloadsPath": self._downloads_path,
            "events": enriched
        }

    def display(self):
        if self._widget is None:
            self._build_ui()
        self._refresh_ui()
        self._widget.show()
        self._widget.raise_()
        self._widget.activateWindow()

    def _build_ui(self):
        self._widget = QWidget()
        self._widget.setWindowTitle("IWCSD - Download Monitor")
        self._widget.resize(820, 470)
        layout = QVBoxLayout(self._widget)

        title = QLabel("IWCSD 2.0 | Browser ↔ MO2 Download Monitor")
        title.setStyleSheet("font-size:16px;font-weight:700;")
        layout.addWidget(title)

        self._status = QLabel()
        self._status.setWordWrap(True)
        layout.addWidget(self._status)

        buttons = QHBoxLayout()
        refresh_btn = QPushButton("Refresh")
        refresh_btn.clicked.connect(self._refresh_ui)
        open_btn = QPushButton("Open MO2 Downloads")
        open_btn.clicked.connect(self._open_downloads)
        buttons.addWidget(refresh_btn)
        buttons.addWidget(open_btn)
        buttons.addStretch(1)
        layout.addLayout(buttons)

        self._table = QTableWidget(0, 5)
        self._table.setHorizontalHeaderLabels(["Event", "Mod / Nexus URL", "Attempts", "File", "MO2 verification"])
        self._table.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch if hasattr(QHeaderView, "ResizeMode") else QHeaderView.Stretch)
        self._table.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch if hasattr(QHeaderView, "ResizeMode") else QHeaderView.Stretch)
        layout.addWidget(self._table)
        self._ui_timer = QTimer(self._widget)
        self._ui_timer.timeout.connect(self._refresh_ui)
        self._ui_timer.start(2000)

        note = QLabel(
            "Important: IWCSD can verify that the archive reached MO2's Downloads folder. "
            "It cannot claim the mod is installed in the active profile unless you install it through MO2."
        )
        note.setWordWrap(True)
        note.setStyleSheet("color:#a7afba;")
        layout.addWidget(note)

    def _refresh_ui(self):
        if not self._widget or not self._table:
            return
        with self._lock:
            events = list(self._events[-100:])
        self._table.setRowCount(len(events))
        for row, event in enumerate(reversed(events)):
            kind = str(event.get("type", "event"))
            url = str(event.get("url", ""))
            filename = self._safe_filename(event.get("filename", ""))
            attempts = str(event.get("attempts", event.get("attempt", "")))
            check = self._verify_event(event)
            values = [kind, url, attempts, filename, check]
            for col, value in enumerate(values):
                self._table.setItem(row, col, QTableWidgetItem(value))
        bridge = "Online" if self._server else "Port 8765 unavailable"
        self._status.setText(
            f"Bridge: {bridge} | MO2 Downloads: {self._downloads_path or 'Unavailable'} | "
            f"Tracked events: {len(events)}"
        )

    def _open_downloads(self):
        if self._downloads_path and os.path.isdir(self._downloads_path):
            import subprocess
            try:
                os.startfile(self._downloads_path)
            except Exception as exc:
                QMessageBox.warning(self._widget, "IWCSD", str(exc))
        else:
            QMessageBox.warning(self._widget, "IWCSD", "MO2 Downloads folder could not be located.")

    def __del__(self):
        self._stop_server()
