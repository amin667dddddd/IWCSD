# Local bridge protocol

The Chrome extension communicates with the MO2 companion over HTTP on loopback only:

- Base URL: `http://127.0.0.1:8765`
- `GET /health`: bridge availability and version
- `GET /status`: recent event snapshot and MO2 download-folder checks
- `POST /event`: browser telemetry, JSON encoded as `text/plain`

The MO2 plugin binds to `127.0.0.1` and does not listen on public network interfaces. The bridge is informational; the extension's retry engine continues to work when MO2 is closed.

Event types currently emitted:
- `clicked`
- `download_created`
- `download_complete`
- `download_interrupted`
- `retry_requested`
- `retry_navigation`
- `retry_limit_reached`

No secrets or Nexus authentication data are sent through this bridge.
