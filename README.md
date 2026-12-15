# IWCSD 2.0.0
**I Want Click SLOW DOWNLOAD**  
Chrome Manifest V3 extension + Mod Organizer 2 Python companion.

## What's new
- Keeps the instant Slow Download click behaviour from 1.0.1.
- Watches Chrome download creation and completion events.
- Automatically retries when Chrome never starts a download after the click, or when Chrome reports an interrupted download.
- Limits automatic retries to **2 retries after the first click**.
- Sends click/download/retry events to the local MO2 companion.
- MO2 companion checks whether the completed archive exists in MO2's configured Downloads directory.
- Dashboard shows browser events, filenames, retry count and MO2 folder verification.

## Recommended companion workflow: IWDC
IWCSD is recommended alongside **IWDC (I Want Download Collections)** when working with Nexus Mods Collections.

- **IWCSD** automates the regular Slow Download click flow and monitors browser download delivery.
- **IWDC** provides separate MO2 Collection workflow monitoring and diagnostics.
- The two projects complement each other, but remain independent. IWCSD does not require IWDC, and IWDC does not require IWCSD.

Using both tools gives you a more complete workflow: IWCSD handles the Slow Download interaction, while IWDC helps monitor the MO2-side Collection process.

## Package layout
- `chrome/`: unpacked Chrome extension.
- `mo2/iwcsd/`: MO2 Python module plugin.
- `docs/`: protocol and troubleshooting notes.

## Install the Chrome extension
1. Extract the package.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select the `chrome` folder.
5. Pin IWCSD if desired.
6. Open Nexus Mods and explicitly choose **Arm IWCSD** in the extension popup.

## Install the MO2 companion
1. Close MO2.
2. Copy the folder `mo2/iwcsd` into `<MO2 installation>/plugins/`.
3. The final path should be:
   `<MO2 installation>/plugins/iwcsd/`
4. Start MO2.
5. Open **Tools → IWCSD - Download Monitor**.
6. Keep MO2 running while using IWCSD. The local bridge starts with the plugin.

If MO2's Python plugin system is disabled or unavailable in your MO2 build, the companion will not load. The plugin follows the MO2 module-plugin pattern and `IPluginTool` interface.

## How retry works
1. The content script clicks the regular, visible **Slow Download** control.
2. The extension records the Nexus page and tab, then waits for Chrome's Downloads API.
3. If no Chrome download is created within about 1 minute, it asks the content script to click again.
4. If Chrome reports an interrupted download, it schedules a retry after a short delay.
5. After at most 2 automatic retry requests, it stops and marks the retry limit as reached.
6. On a completed browser download, the extension reports the filename to the MO2 companion.
7. MO2 checks for a non-empty file with that name in its configured Downloads directory.

## Important distinction: downloaded vs installed
This release verifies **download delivery into MO2's Downloads folder**. It does not silently install archives, select FOMOD options, or change mod/profile/load order. A completed archive is not the same thing as an installed/enabled mod. Install it through MO2 as usual.

The extension cannot reliably prove that an archive was installed by comparing its filename with a mod folder name. MO2 may rename extracted folders, split archives, or use FOMOD installers. Claiming installation success from a filename match would create false positives.

## Requirements / assumptions
- Chrome or Chromium with Manifest V3 support.
- MO2 with Python plugin support (MO2 2.3+ is the documented module-plugin baseline).
- The browser's actual download destination should match MO2's configured Downloads folder for the MO2 verification status to show **Archive received by MO2**.
- MO2 companion binds only to `127.0.0.1:8765`, not the LAN.
- The extension uses a plain-text POST to localhost to avoid unnecessary CORS preflight.
- No Nexus API key, account token, password, or cookie is collected or stored.

## Safety
- Does not impersonate Vortex or use private Nexus endpoints.
- Does not bypass CAPTCHA, login, age gates, security checks, rate limits, Premium restrictions or account restrictions.
- Never clicks Premium, Download with Manager, or Manual Download controls.
- Only operates on Nexus mod pages and only after the user arms it.
- Automatic retries are bounded. Review the browser Downloads list if a transfer is slow or the Nexus page changes.

## Known limitations
- The Chrome Downloads API associates a new download with a job using the originating tab. If Nexus changes its flow so the actual download is detached from that tab, automatic association may fail safely.
- If Chrome downloads to a different directory than MO2, Chrome can report success while MO2 reports **Downloaded outside MO2 Downloads folder**.
- A download can take longer than the initial one-minute no-start window on a slow connection. If the browser has not emitted a download-created event by then, IWCSD may retry. The bounded retry count limits duplicate risk.
- A browser download that is paused but not marked interrupted is not automatically restarted.
- End-to-end testing against a real logged-in Nexus account and a real MO2 installation is still required. Static validation is not a substitute for that test.

## Uninstall
- Remove the unpacked extension from `chrome://extensions`.
- Close MO2 and delete the `iwcsd` folder from `<MO2 installation>/plugins/`.
- The plugin does not modify existing MO2 profiles, mod order, plugin order, or archives.
