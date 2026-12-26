import assert from 'node:assert/strict';
import {execFile as execFileCb} from 'node:child_process';
import {chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import net from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {promisify} from 'node:util';

import {
  DEFAULT_CONFIG,
  loadConfig,
  loadState,
  saveConfig,
  validateConfigPatch,
} from '../lib/config.js';
import {withMcpClient} from '../lib/mcp-client.js';
import {probeTcpPort} from '../lib/probe.js';
import {parseBlenderVersion} from '../lib/setup.js';
import {buildSkillDefinition, getBridgePath} from '../lib/skill-content.js';
import {ensureSkillHiddenOnce} from '../lib/skill-visibility.js';

const execFile = promisify(execFileCb);

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-blender-mcp-test-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

function createMockMcpServerScript() {
  // Tiny 1x1 PNG in base64
  const pngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
  return `#!/usr/bin/env node
import readline from 'node:readline';
const rl = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
const send = obj => process.stdout.write(JSON.stringify(obj) + '\\n');
rl.on('line', line => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: {tools: {}},
        serverInfo: {name: 'mock-blender-mcp', version: '0.0.1'},
      },
    });
  } else if (msg.method === 'tools/list') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        tools: [
          {
            name: 'get_scene_info',
            description: '\\nReturn scene metadata and objects.\\n',
            inputSchema: {type: 'object', properties: {}},
          },
          {
            name: 'look',
            description: '\\nCapture a viewport screenshot of the Blender scene.\\n',
            inputSchema: {
              type: 'object',
              properties: {mode: {type: 'string'}},
            },
          },
        ],
      },
    });
  } else if (msg.method === 'tools/call') {
    if (msg.params?.name === 'look') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          content: [
            {type: 'text', text: 'Viewport captured for mode=' + (msg.params?.arguments?.mode || 'viewport')},
            {type: 'image', data: '${pngB64}', mimeType: 'image/png'},
          ],
        },
      });
    } else {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          content: [{type: 'text', text: JSON.stringify({objects: ['Cube', 'Camera', 'Light']})}],
        },
      });
    }
  }
});
`;
}

test('config defaults, validation, and atomic save/load', async () => {
  await withTempDir(async dir => {
    const initial = await loadConfig(dir);
    assert.deepEqual(initial, DEFAULT_CONFIG);

    assert.equal(validateConfigPatch({exposureMode: 'skill-bridge', blenderPort: 9876}).ok, true);
    assert.equal(validateConfigPatch({exposureMode: 'invalid'}).ok, false);
    assert.equal(validateConfigPatch({blenderPort: 70000}).ok, false);
    assert.equal(validateConfigPatch({blenderHost: '  '}).ok, false);

    const saved = await saveConfig(dir, {
      exposureMode: 'mcp-on-demand',
      blenderPath: '/usr/bin/blender',
      blenderHost: '127.0.0.1',
      blenderPort: 9999,
    });
    assert.equal(saved.exposureMode, 'mcp-on-demand');
    assert.equal(saved.blenderPort, 9999);

    const reloaded = await loadConfig(dir);
    assert.deepEqual(reloaded, saved);
  });
});

test('one-time Skill Manager seeding hides blender-mcp once and never re-hides', async () => {
  await withTempDir(async dir => {
    const dataDir = join(dir, 'plugin-data');
    const skillManagerDir = join(dir, 'skill-manager');
    await mkdir(skillManagerDir, {recursive: true});
    const skillsFile = join(skillManagerDir, 'skills.json');
    await writeFile(skillsFile, JSON.stringify({version: 1, hidden: ['existing-skill']}), 'utf8');

    const first = await ensureSkillHiddenOnce({dataDir, skillManagerDir});
    assert.equal(first.seeded, true);
    assert.equal(first.alreadySeeded, false);

    const afterFirst = JSON.parse(await readFile(skillsFile, 'utf8'));
    assert.deepEqual(afterFirst, {version: 1, hidden: ['blender-mcp', 'existing-skill']});

    const fileStat = await stat(skillsFile);
    assert.equal(fileStat.mode & 0o777, 0o600);

    const state = await loadState(dataDir);
    assert.equal(state.seededSkillHidden, true);

    // Simulate user unhiding blender-mcp in Skill Manager UI
    await writeFile(skillsFile, JSON.stringify({version: 1, hidden: ['existing-skill']}), 'utf8');

    const second = await ensureSkillHiddenOnce({dataDir, skillManagerDir});
    assert.equal(second.seeded, false);
    assert.equal(second.alreadySeeded, true);

    const afterSecond = JSON.parse(await readFile(skillsFile, 'utf8'));
    assert.deepEqual(afterSecond, {version: 1, hidden: ['existing-skill']});
  });
});

test('probeTcpPort detects open and closed local TCP ports', async () => {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();

  try {
    const openRes = await probeTcpPort('127.0.0.1', port, 500);
    assert.equal(openRes.listening, true);
    assert.equal(openRes.port, port);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }

  const closedRes = await probeTcpPort('127.0.0.1', port, 500);
  assert.equal(closedRes.listening, false);
});

test('McpStdioClient performs initialize, listTools, and callTool', async () => {
  await withTempDir(async dir => {
    const mockScript = join(dir, 'mock-mcp.mjs');
    await writeFile(mockScript, createMockMcpServerScript(), 'utf8');
    await chmod(mockScript, 0o755);

    const {tools, callRes} = await withMcpClient(
      {command: process.execPath, args: [mockScript], timeoutMs: 5000},
      async client => {
        const listed = await client.listTools();
        const called = await client.callTool('look', {mode: 'camera'});
        return {tools: listed, callRes: called};
      },
    );

    assert.equal(tools.length, 2);
    assert.equal(tools[0].name, 'get_scene_info');
    assert.equal(tools[1].name, 'look');
    assert.equal(callRes.content[0].text, 'Viewport captured for mode=camera');
    assert.equal(callRes.content[1].type, 'image');
  });
});

test('bridge CLI handles status, list-tools, describe, and call with image saving', async () => {
  await withTempDir(async dir => {
    const binDir = join(dir, 'venv', 'bin');
    await mkdir(binDir, {recursive: true});
    const mockBin = join(binDir, 'mcp-for-blender');
    await writeFile(mockBin, createMockMcpServerScript(), 'utf8');
    await chmod(mockBin, 0o755);

    const bridge = getBridgePath();

    // status
    const statusOut = await execFile(process.execPath, [bridge, 'status', '--data-dir', dir]);
    const statusJson = JSON.parse(statusOut.stdout);
    assert.equal(statusJson.venv.mcpInstalled, true);
    assert.equal(typeof statusJson.blenderSocketListening, 'boolean');

    // list-tools with --search
    const listOut = await execFile(process.execPath, [
      bridge, 'list-tools', '--search', 'viewport', '--data-dir', dir,
    ]);
    assert.match(listOut.stdout, /Tools \(1 of 2\):/);
    assert.match(listOut.stdout, /- look: Capture a viewport screenshot/);

    // describe
    const descOut = await execFile(process.execPath, [
      bridge, 'describe', 'look', '--data-dir', dir,
    ]);
    const descJson = JSON.parse(descOut.stdout);
    assert.equal(descJson.name, 'look');

    // call with base64 image output
    const outDir = join(dir, 'captures');
    const callOut = await execFile(process.execPath, [
      bridge, 'call', 'look', '{"mode":"viewport"}', '--out-dir', outDir, '--data-dir', dir,
    ]);
    assert.match(callOut.stdout, /Viewport captured for mode=viewport/);
    const imgMatch = callOut.stdout.match(/Saved image: (.+\.png)/);
    assert.ok(imgMatch, 'expected saved image path in stdout');
    const imgBytes = await readFile(imgMatch[1]);
    // PNG magic header
    assert.deepEqual([...imgBytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  });
});

test('skill definition includes absolute bridge path and key workflow instructions', () => {
  const skill = buildSkillDefinition();
  assert.equal(skill.name, 'blender-mcp');
  assert.equal(skill.provider, 'runtime');
  assert.equal(skill.source, 'runtime');
  assert.match(skill.description, /Blender/i);
  assert.match(skill.description, /PolyHaven/i);
  assert.match(skill.description, /Sketchfab/i);
  assert.match(skill.description, /Hyper3D/i);
  assert.match(skill.description, /Hunyuan3D/i);
  assert.match(skill.content, new RegExp(getBridgePath().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(skill.content, /127\.0\.0\.1:9876/);
  assert.match(skill.content, /Interface: MCP for Blender/);
  assert.match(skill.content, /read_image/);
  assert.match(skill.content, /present/);
});

test('parseBlenderVersion parses standard Blender version output', () => {
  assert.deepEqual(parseBlenderVersion('Blender 5.0.1\n\tbuild date: 2025-12-15'), {
    version: '5.0.1',
    majorMinor: '5.0',
  });
  assert.deepEqual(parseBlenderVersion('unknown'), {version: null, majorMinor: null});
});
