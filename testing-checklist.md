# IWCSD 2.0.0 validation checklist

## Static checks
- [x] Manifest is valid JSON.
- [x] Python plugin source compiles.
- [x] Package contains both extension and MO2 companion.
- [x] Retry count is bounded.
- [x] Local bridge binds to loopback only.
- [x] Plugin uses MO2 module-plugin / IPluginTool shape.

## Runtime checks still required
- [ ] Load unpacked extension in Chrome.
- [ ] Confirm extension popup can reach `http://127.0.0.1:8765/health` while MO2 is open.
- [ ] Confirm MO2 loads the Python plugin without API/version errors.
- [ ] Confirm Chrome `downloads.onCreated` reports the Nexus download with the expected tab ID.
- [ ] Confirm successful archive appears in the exact MO2 Downloads directory.
- [ ] Simulate a failed/no-start download and observe bounded retry.
- [ ] Confirm no retry happens after Chrome reports completion.
- [ ] Test Nexus account restrictions, CAPTCHA and manual flows remain manual.

No real Nexus/MO2 end-to-end session was available during package creation.
