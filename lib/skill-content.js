import {fileURLToPath} from 'node:url';

export const SKILL_NAME = 'blender-mcp';

export const SKILL_DESCRIPTION =
  'Control Blender 3D scenes via Blender MCP and bpy: inspect scene objects, execute Blender Python (bpy) scripts, ' +
  '3D modeling, materials, shading, lighting, camera setup, animation, rendering, capture viewport screenshots, ' +
  'import PolyHaven textures/HDRIs/models, Sketchfab assets, Hyper3D Rodin, Hunyuan3D, and work with .blend files.';

export function getBridgePath() {
  return fileURLToPath(new URL('../bin/blender-mcp-bridge.mjs', import.meta.url));
}

export function buildSkillContent() {
  const bridgePath = getBridgePath();
  return [
    '# Blender MCP Skill (`blender-mcp`)',
    '',
    'Use this skill to inspect, build, modify, light, animate, and render 3D scenes in Blender via the `dsh-blender-mcp` CLI bridge.',
    'This bridge talks to `mcp-for-blender` on demand without adding eager tool schemas to every turn.',
    '',
    '## Bridge Command Path',
    `\`node ${bridgePath}\``,
    '',
    '## 1. Check Status First',
    'Always check status before calling Blender tools to verify that the venv, Blender addon, and Blender TCP socket (`127.0.0.1:9876`) are ready:',
    '```bash',
    `node ${bridgePath} status`,
    '```',
    '- If `venv.mcpInstalled` is `false` or `addon.installed` is `false`, run:',
    '```bash',
    `node ${bridgePath} setup`,
    '```',
    '- If `blenderSocketListening` is `false`, ask the user to open Blender, enable **Interface: MCP for Blender** in **Edit → Preferences → Add-ons**, and click **Start MCP Server** in the 3D Viewport sidebar (`N` key → **MCP** tab) so Blender listens on `127.0.0.1:9876`.',
    '- To reinstall only the Blender addon:',
    '```bash',
    `node ${bridgePath} install-addon`,
    '```',
    '',
    '## 2. Discover Available MCP Tools',
    'List all tools or filter by keyword:',
    '```bash',
    `node ${bridgePath} list-tools`,
    `node ${bridgePath} list-tools --search viewport`,
    `node ${bridgePath} list-tools --search polyhaven`,
    '```',
    'Inspect the exact JSON input schema of a tool before calling it:',
    '```bash',
    `node ${bridgePath} describe <tool_name>`,
    '```',
    '',
    '## 3. Call Blender MCP Tools',
    'Pass arguments inline as JSON or via `--args-file` (recommended for multi-line `bpy` Python scripts):',
    '```bash',
    `node ${bridgePath} call get_scene_info '{}'`,
    `node ${bridgePath} call execute_blender_code --args-file /tmp/script-args.json`,
    '```',
    '',
    '## 4. Viewport Screenshots & Visual Verification',
    'When calling a viewport screenshot tool (e.g. `look`), pass `--out-dir <dir>` (or use the default captures directory).',
    'Any base64 image blocks returned by the MCP server are automatically saved as PNG files (`blender-<tool>-<timestamp>.png`), and their paths are printed in the output.',
    '```bash',
    `node ${bridgePath} call look '{"mode":"viewport","shading":"rendered"}' --out-dir /tmp/blender-captures`,
    '```',
    '- Inspect saved screenshots with `read_image` to verify geometry, materials, framing, and lighting.',
    '- Share final renders or viewport screenshots with the user using `present`.',
    '',
    '## Tips',
    '- Prefer `get_scene_info` / `get_object_info` before running `execute_blender_code` so edits match existing object names and transforms.',
    '- For PolyHaven, Sketchfab, Hyper3D, or Hunyuan3D assets, check the corresponding status tool first via `list-tools`.',
  ].join('\n');
}

export function buildSkillDefinition() {
  return {
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    provider: 'runtime',
    source: 'runtime',
    content: buildSkillContent(),
  };
}
