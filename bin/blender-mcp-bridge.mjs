#!/usr/bin/env node
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {getDataDir, loadConfig} from '../lib/config.js';
import {withMcpClient} from '../lib/mcp-client.js';
import {getStatus, getVenvPaths, installBlenderAddon, runFullSetup} from '../lib/setup.js';

function printUsage() {
  console.log([
    'Usage: blender-mcp-bridge <command> [options]',
    '',
    'Commands:',
    '  status                                         Check venv, Blender, addon, and TCP socket status',
    '  setup [--force]                                Install venv, mcp-for-blender, and Blender addon',
    '  install-addon                                  Install or reinstall the Blender addon',
    '  list-tools [--search <query>] [--json]         List MCP tools exposed by mcp-for-blender',
    '  describe <tool>                                Show full JSON schema for a single MCP tool',
    '  call <tool> [jsonArgs] [--args-file <path>] [--out-dir <dir>]',
    '                                                 Invoke an MCP tool and save returned images',
    '',
    'Global options:',
    '  --data-dir <dir>                               Override data directory (default: ~/.dsh/dsh-blender-mcp)',
  ].join('\n'));
}

function parseFlags(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--force' || arg === '--json' || arg === '--help' || arg === '-h') {
      flags[arg.replace(/^-+/, '')] = true;
    } else if (arg === '--search' || arg === '--args-file' || arg === '--out-dir' || arg === '--data-dir') {
      const value = argv[++i];
      if (value === undefined) throw new Error(`Missing value for ${arg}`);
      flags[arg.slice(2)] = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  return {positional, flags};
}

function extensionForMime(mimeType = '') {
  const lower = String(mimeType).toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  return 'png';
}

function sanitizeToolName(name) {
  return String(name).replace(/[^a-zA-Z0-9_-]+/g, '_');
}

async function getMcpOptions(dataDir) {
  const resolvedDataDir = getDataDir(dataDir);
  const config = await loadConfig(resolvedDataDir);
  const {mcpBin} = getVenvPaths(resolvedDataDir);
  return {
    command: mcpBin,
    args: [],
    env: {
      BLENDER_HOST: config.blenderHost,
      BLENDER_PORT: String(config.blenderPort),
    },
    timeoutMs: 60000,
    config,
    resolvedDataDir,
  };
}

async function cmdStatus(flags) {
  const status = await getStatus({dataDir: flags['data-dir']});
  console.log(JSON.stringify(status, null, 2));
}

async function cmdSetup(flags) {
  const resolvedDataDir = getDataDir(flags['data-dir']);
  const config = await loadConfig(resolvedDataDir);
  const result = await runFullSetup({
    dataDir: resolvedDataDir,
    blenderPath: config.blenderPath,
    force: Boolean(flags.force),
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

async function cmdInstallAddon(flags) {
  const resolvedDataDir = getDataDir(flags['data-dir']);
  const config = await loadConfig(resolvedDataDir);
  const result = await installBlenderAddon({
    dataDir: resolvedDataDir,
    blenderPath: config.blenderPath,
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.installed) process.exitCode = 1;
}

async function cmdListTools(flags) {
  const opts = await getMcpOptions(flags['data-dir']);
  const tools = await withMcpClient(opts, client => client.listTools());
  const query = flags.search ? flags.search.trim().toLowerCase() : '';
  const filtered = query
    ? tools.filter(t => `${t.name} ${t.description || ''}`.toLowerCase().includes(query))
    : tools;

  if (flags.json) {
    console.log(JSON.stringify({count: filtered.length, total: tools.length, tools: filtered}, null, 2));
    return;
  }

  if (!filtered.length) {
    console.log(query ? `No tools matched "${flags.search}".` : 'No tools returned by mcp-for-blender.');
    return;
  }
  console.log(`Tools (${filtered.length}${query ? ` of ${tools.length}` : ''}):`);
  for (const tool of filtered) {
    const firstLine = String(tool.description || '').trim().split(/\r?\n/)[0]?.trim() || '';
    console.log(`- ${tool.name}: ${firstLine}`);
  }
}

async function cmdDescribe(positional, flags) {
  const toolName = positional[1];
  if (!toolName) throw new Error('Usage: blender-mcp-bridge describe <tool>');
  const opts = await getMcpOptions(flags['data-dir']);
  const tools = await withMcpClient(opts, client => client.listTools());
  const match = tools.find(t => t.name === toolName);
  if (!match) {
    throw new Error(`Tool "${toolName}" not found. Available tools: ${tools.map(t => t.name).join(', ')}`);
  }
  console.log(JSON.stringify(match, null, 2));
}

async function cmdCall(positional, flags) {
  const toolName = positional[1];
  if (!toolName) throw new Error('Usage: blender-mcp-bridge call <tool> [jsonArgs] [--args-file <path>] [--out-dir <dir>]');

  let args = {};
  if (flags['args-file']) {
    const raw = await readFile(flags['args-file'], 'utf8');
    args = JSON.parse(raw);
  } else if (positional[2] !== undefined) {
    args = JSON.parse(positional[2]);
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('Tool arguments must be a JSON object.');
  }

  const opts = await getMcpOptions(flags['data-dir']);
  const result = await withMcpClient(opts, client => client.callTool(toolName, args));
  const outDir = flags['out-dir'] || join(opts.resolvedDataDir, 'captures');
  const content = Array.isArray(result?.content) ? result.content : [];
  const savedImages = [];
  const textParts = [];

  let imageIndex = 0;
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text);
    } else if (block?.type === 'image' && typeof block.data === 'string') {
      await mkdir(outDir, {recursive: true});
      const ext = extensionForMime(block.mimeType);
      const suffix = imageIndex > 0 ? `-${imageIndex}` : '';
      const filename = `blender-${sanitizeToolName(toolName)}-${Date.now()}${suffix}.${ext}`;
      const filePath = join(outDir, filename);
      await writeFile(filePath, Buffer.from(block.data, 'base64'));
      savedImages.push(filePath);
      imageIndex++;
    } else if (block) {
      textParts.push(JSON.stringify(block));
    }
  }

  if (textParts.length) {
    console.log(textParts.join('\n'));
  }
  for (const imgPath of savedImages) {
    console.log(`Saved image: ${imgPath}`);
  }
  if (!textParts.length && !savedImages.length) {
    console.log(JSON.stringify(result, null, 2));
  }
  if (result?.isError) {
    process.exitCode = 1;
  }
}

async function main() {
  const {positional, flags} = parseFlags(process.argv.slice(2));
  const cmd = positional[0];
  if (!cmd || flags.help || flags.h) {
    printUsage();
    return;
  }

  switch (cmd) {
    case 'status':
      await cmdStatus(flags);
      break;
    case 'setup':
      await cmdSetup(flags);
      break;
    case 'install-addon':
      await cmdInstallAddon(flags);
      break;
    case 'list-tools':
      await cmdListTools(flags);
      break;
    case 'describe':
      await cmdDescribe(positional, flags);
      break;
    case 'call':
      await cmdCall(positional, flags);
      break;
    default:
      throw new Error(`Unknown command: ${cmd}`);
  }
}

main().catch(err => {
  console.error(`Error: ${err?.message || err}`);
  process.exitCode = 1;
});
