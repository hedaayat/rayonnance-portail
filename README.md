# Rayonnance — Internal App Hub

A lightweight, zero-dependency browser portal for organising internal application links.
Built with plain HTML, CSS and vanilla JavaScript — no build step, no framework, no server required.

---

## How it works

| Concern | Detail |
| --- | --- |
| **Storage** | Links are cached in the browser's `localStorage` (`rayonnance_links` for the default profile, `rayonnance_links:<profile>` for others). When the page is served by `server.py`, each profile is also saved on the server and that copy wins on load, so every device sees the same list. Elsewhere (GitHub Pages, `file://`) the page stays local-only. |
| **Profiles** | The selector next to the brand switches between link sets (e.g. `rayonnance`, `fardon-hq`). Import loads a file into the current profile. |
| **Order** | Drag cards to reorder; ★ pins a card to the top. |
| **Login** | Optional per-link account name. Opening the card copies it to the clipboard; the chip on the card copies it too. Never store passwords here. |
| **Tags** | Each link can carry multiple tags (comma-separated). Tags drive the filter tab-bar at the top. |
| **Search** | The search box filters across name, description, login, URL and tags. |
| **Import / Export** | Links can be exported as a dated JSON file (`rayonnance-links-YYYY-MM-DD.json`) and re-imported later. On import you can choose to **replace** the existing list or **merge** (only new IDs are added). |

### Data shape

Each link object stored in `localStorage` has the following fields:

```jsonc
{
  "id":          "abc123xyz",          // auto-generated, do not edit manually
  "icon":        "🔧",                 // any single emoji or short string
  "name":        "My App",             // required
  "url":         "https://example.com",// required — must be a valid URL
  "description": "Short description",  // optional
  "tags":        ["productivity", "hr"],// optional array of lowercase strings
  "login":       "marc@company.com",   // optional account to use (no passwords)
  "pinned":      true                  // optional, shown first
}
```

---

## Running locally

The project is a **single static page** — open it directly in any modern browser, no web server needed.

### Option 1 — Double-click (simplest)

```shell
index.html  →  right-click → Open with → your browser
```

### Option 2 — Local HTTP server (recommended to avoid any `file://` quirks)

Pick whichever you already have installed:

```powershell
# Python 3
python -m http.server 8080

# Node (npx, no install needed)
npx serve .

# Node (http-server)
npx http-server . -p 8080
```

Then open type **[http://localhost:8080](http://localhost:8080)** in your browser.

---

## Deployment on ub1 (server sync over Tailscale)

`server.py` (Python 3 stdlib, no dependencies) serves the page and stores each profile as `data/<profile>.json`. It has no login: the tailnet is the access control, so bind it to localhost and publish it with `tailscale serve`, which also gives HTTPS (needed for the clipboard API).

```bash
git clone https://github.com/hedaayat/rayonnance-portail ~/rayonnance-portail
mkdir -p ~/.config/systemd/user
cp ~/rayonnance-portail/deploy/rayonnance-portail.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now rayonnance-portail   # listens on 127.0.0.1:8089
tailscale serve --bg --https=8443 http://127.0.0.1:8089   # no sudo needed if you are the tailscale operator
# → https://ub1.mining-eagle.ts.net:8443/
```

Back up `~/rayonnance-portail/data/`. Tests: `python3 -m unittest test_server`.

## Deployment (GitHub Pages)

The live portal is served via GitHub Pages. The `CNAME` file in the root maps the custom domain.

To update the portal, push to the `main` branch — GitHub Pages rebuilds automatically.

> **Note:** Because all data lives in `localStorage`, each browser/device maintains its own independent link list. Use **Export → Import** to migrate your list between devices.

---

## File structure

```tree
├── index.html   # markup — header, tab-bar, card grid, modal, confirm bar
├── app.js       # all application logic (state, profiles, sync, rendering, CRUD, import/export)
├── server.py    # optional static + links API server (Python stdlib)
├── test_server.py
├── deploy/      # systemd user unit for ub1
├── style.css    # dark theme, responsive layout
├── CNAME        # custom domain for GitHub Pages
└── .gitignore
```

---

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `/` | Focus search |
| `Enter` (in search) | Open the first matching card |
| `Escape` | Clear search, close modal or dismiss delete confirmation |

---

## Security considerations

- Links open with `target="_blank" rel="noopener noreferrer"` to prevent tab-napping.
- All user-supplied text is HTML-escaped before being injected into the DOM.
- `X-DNS-Prefetch-Control: off` is set to prevent the browser from pre-resolving link destinations.
- No external scripts, fonts or trackers are loaded.
- **Do not commit real internal URLs to a public repository.** Use Export/Import to manage your personal link list outside of version control.
