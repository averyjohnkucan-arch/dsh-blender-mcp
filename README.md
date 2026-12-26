# dsh-blender-mcp

Standalone, zero-bloat Blender MCP plugin for **DeepSeek Harness (DSH)**.

## Architecture & Highlights

- **Zero Eager Schema Bloat (`exposureMode: "skill-bridge"`, default):**
  - Registers **0** tools on `ctx.tools` and spawns **0** background MCP processes at startup.
  - Registers 1 keyword-dense runtime skill (`blender-mcp`) with exact CLI bridge instructions.
  - On first run, atomically seeds `"blender-mcp"` into Skill Manager's `skills.json` (`~/.dsh/dsh-skill-manager/<profile>/skills.json`, tracked once in `~/.dsh/dsh-blender-mcp/state.json`) so it stays hidden until discovered via `skill_search` (and never overrides user visibility choices afterward).
- **Optional Native On-Demand MCP (`exposureMode: "mcp-on-demand"`):**
  - Can be toggled in Settings to register `mcp-for-blender` with `ctx.mcpManager` (`toolLoading: 'on-demand'`).
- **Isolated Auto-Installer:**
  - Creates an isolated Python venv at `~/.dsh/dsh-blender-mcp/venv/` (using `uv` if available, falling back to `python3 -m venv` + `pip`) and installs `mcp-for-blender` from PyPI.
  - Auto-detects Blender (e.g. `/usr/bin/blender`) and installs the Blender addon into `~/.config/blender/<major.minor>/scripts/addons/`.
- **Pure-Node MCP CLI Bridge (`bin/blender-mcp-bridge.mjs`):**
  - Zero external npm dependencies.
  - Commands: `status`, `setup`, `install-addon`, `list-tools [--search <q>]`, `describe <tool>`, `call <tool> [jsonArgs] [--args-file <path>] [--out-dir <dir>]`.
  - Automatically saves base64 viewport screenshot blocks to PNG files.
- **DSH Settings UI (`client.js`):**
  - Live status for venv, Blender binary/version, addon installation, and Blender TCP socket (`127.0.0.1:9876`).
  - Editable `blenderPath`, `blenderHost`, `blenderPort`, exposure mode toggle, and one-click **Auto-Install / Setup**, **Install Blender Addon**, and **Probe MCP Tools** buttons.

## Quick Start

```bash
# 1. Auto-install isolated venv, mcp-for-blender, and Blender addon
node bin/blender-mcp-bridge.mjs setup

# 2. Verify environment and Blender socket status
node bin/blender-mcp-bridge.mjs status

# 3. List available MCP tools
node bin/blender-mcp-bridge.mjs list-tools
```

In Blender:
1. Open **Edit → Preferences → Add-ons** and enable **Interface: MCP for Blender**.
2. In the 3D Viewport, press `N` → open the **BlenderMCP** tab → click **Connect to MCP server** (listens on `127.0.0.1:9876`).

## Running Tests

```bash
npm test
```

## License

MIT
