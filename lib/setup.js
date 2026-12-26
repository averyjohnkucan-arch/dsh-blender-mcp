import {execFile as execFileCb} from 'node:child_process';
import {access, constants, copyFile, mkdir, readdir, stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {promisify} from 'node:util';
import {getDataDir, getDshHome, loadConfig} from './config.js';
import {probeTcpPort} from './probe.js';

const execFileAsync = promisify(execFileCb);

async function isExecutableFile(filePath) {
  if (!filePath) return false;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return false;
    await access(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function fileExists(filePath) {
  if (!filePath) return false;
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function runExec(cmd, args, options = {}) {
  return execFileAsync(cmd, args, {
    shell: false,
    maxBuffer: 10 * 1024 * 1024,
    timeout: options.timeout ?? 180000,
    env: {...process.env, ...options.env},
    cwd: options.cwd,
  });
}

async function findInPath(binaryName) {
  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(':')) {
    if (!dir) continue;
    const candidate = join(dir, binaryName);
    if (await isExecutableFile(candidate)) return candidate;
  }
  return null;
}

export function getVenvPaths(dataDir) {
  const base = getDataDir(dataDir);
  const venvDir = join(base, 'venv');
  const binDir = join(venvDir, 'bin');
  return {
    dataDir: base,
    venvDir,
    pythonBin: join(binDir, 'python'),
    pipBin: join(binDir, 'pip'),
    mcpBin: join(binDir, 'mcp-for-blender'),
  };
}

export async function findUv() {
  const fromPath = await findInPath('uv');
  if (fromPath) return fromPath;

  const home = homedir();
  const dshHome = getDshHome();
  const staticCandidates = [
    join(dshHome, 'dsh-image-tools', 'engine', 'bootstrap', 'uv', 'uv'),
    join(home, '.local', 'bin', 'uv'),
    join(home, '.cargo', 'bin', 'uv'),
  ];
  for (const candidate of staticCandidates) {
    if (await isExecutableFile(candidate)) return candidate;
  }

  // Also scan DSH bootstrap uv-*.data/scripts/uv locations
  const bootstrapDirs = [
    join(dshHome, 'dsh-image-tools', 'engine', 'bootstrap'),
    join(dshHome, 'dsh-video-tools', 'engine', 'bootstrap'),
  ];
  for (const dir of bootstrapDirs) {
    try {
      const entries = await readdir(dir);
      for (const entry of entries) {
        if (entry.startsWith('uv-') && entry.endsWith('.data')) {
          const candidate = join(dir, entry, 'scripts', 'uv');
          if (await isExecutableFile(candidate)) return candidate;
        }
      }
    } catch {
      // Directory not present
    }
  }
  return null;
}

export function parseBlenderVersion(stdout = '') {
  const match = stdout.match(/Blender\s+(\d+)\.(\d+)(?:\.(\d+))?/i);
  if (!match) return {version: null, majorMinor: null};
  const major = match[1];
  const minor = match[2];
  const patch = match[3];
  return {
    version: patch !== undefined ? `${major}.${minor}.${patch}` : `${major}.${minor}`,
    majorMinor: `${major}.${minor}`,
  };
}

export async function findBlender(configuredPath = '') {
  const candidates = [];
  if (configuredPath && configuredPath.trim()) {
    candidates.push(configuredPath.trim());
  }
  candidates.push('/usr/bin/blender', '/usr/local/bin/blender');
  const fromPath = await findInPath('blender');
  if (fromPath && !candidates.includes(fromPath)) candidates.push(fromPath);

  for (const candidate of candidates) {
    if (!(await isExecutableFile(candidate))) continue;
    try {
      const {stdout} = await runExec(candidate, ['--version'], {timeout: 15000});
      const {version, majorMinor} = parseBlenderVersion(stdout);
      return {
        found: true,
        path: candidate,
        version: version || 'unknown',
        majorMinor,
      };
    } catch {
      return {
        found: true,
        path: candidate,
        version: 'unknown',
        majorMinor: null,
      };
    }
  }

  return {found: false, path: null, version: null, majorMinor: null};
}

export function getBlenderConfigBase() {
  return process.env.BLENDER_USER_CONFIG || join(homedir(), '.config', 'blender');
}

export async function detectAddonStatus(blenderInfo) {
  const configBase = getBlenderConfigBase();
  let majorMinor = blenderInfo?.majorMinor || null;

  if (!majorMinor) {
    try {
      const dirs = (await readdir(configBase)).filter(d => /^\d+\.\d+$/.test(d)).sort().reverse();
      if (dirs.length) majorMinor = dirs[0];
    } catch {
      // No ~/.config/blender yet
    }
  }

  if (!majorMinor) {
    return {installed: false, path: null, addonsDir: null, majorMinor: null};
  }

  const addonsDir = join(configBase, majorMinor, 'scripts', 'addons');
  const candidateNames = [
    'blender_mcp_addon.py',
    'blender_mcp.py',
    'mcp_for_blender.py',
    'blender_mcp',
    'mcp_for_blender',
  ];

  for (const name of candidateNames) {
    const full = join(addonsDir, name);
    if (await fileExists(full)) {
      return {installed: true, path: full, addonsDir, majorMinor};
    }
  }

  // Also check any addon file matching *blender*mcp* in addonsDir
  try {
    const entries = await readdir(addonsDir);
    for (const entry of entries) {
      if (/blender.*mcp|mcp.*blender/i.test(entry)) {
        return {installed: true, path: join(addonsDir, entry), addonsDir, majorMinor};
      }
    }
  } catch {
    // addonsDir does not exist yet
  }

  return {installed: false, path: null, addonsDir, majorMinor};
}

async function findBundledAddonInVenv(venvDir) {
  const libDir = join(venvDir, 'lib');
  try {
    const pyDirs = await readdir(libDir);
    for (const pyDir of pyDirs) {
      const sitePackages = join(libDir, pyDir, 'site-packages');
      const searchDirs = [
        join(sitePackages, 'mcp_for_blender'),
        join(sitePackages, 'blender_mcp'),
        sitePackages,
      ];
      for (const dir of searchDirs) {
        const directCandidates = [
          join(dir, 'bundled', 'addon.py'),
          join(dir, 'addon.py'),
          join(dir, 'blender_mcp_addon.py'),
          join(dir, 'addon', 'addon.py'),
        ];
        for (const file of directCandidates) {
          if (await fileExists(file)) return file;
        }
      }
    }
  } catch {
    // venv lib dir missing
  }
  return null;
}

export async function ensureVenvAndPackage({dataDir, force = false} = {}) {
  const paths = getVenvPaths(dataDir);
  await mkdir(paths.dataDir, {recursive: true, mode: 0o700});

  if (!force && (await isExecutableFile(paths.mcpBin))) {
    return {
      installed: true,
      alreadyInstalled: true,
      installer: 'existing',
      ...paths,
    };
  }

  const uvBin = await findUv();
  if (uvBin) {
    // Create venv using uv (prefer Python 3.12 if available/needed, fallback to default Python)
    if (force || !(await isExecutableFile(paths.pythonBin))) {
      try {
        await runExec(uvBin, ['venv', '--python', '3.12', paths.venvDir], {timeout: 180000});
      } catch {
        await runExec(uvBin, ['venv', paths.venvDir], {timeout: 180000});
      }
    }
    await runExec(uvBin, ['pip', 'install', '--python', paths.pythonBin, 'mcp-for-blender'], {timeout: 300000});
    if (!(await isExecutableFile(paths.mcpBin))) {
      throw new Error(`mcp-for-blender binary not found after uv install at ${paths.mcpBin}`);
    }
    return {
      installed: true,
      alreadyInstalled: false,
      installer: `uv (${uvBin})`,
      ...paths,
    };
  }

  // Fallback to python3 -m venv + pip
  const python3 = (await findInPath('python3')) || '/usr/bin/python3';
  if (!(await isExecutableFile(python3))) {
    throw new Error('Neither uv nor python3 was found to create the Blender MCP virtual environment.');
  }
  if (force || !(await isExecutableFile(paths.pythonBin))) {
    await runExec(python3, ['-m', 'venv', paths.venvDir], {timeout: 120000});
  }
  await runExec(paths.pipBin, ['install', '--upgrade', 'mcp-for-blender'], {timeout: 300000});
  if (!(await isExecutableFile(paths.mcpBin))) {
    throw new Error(`mcp-for-blender binary not found after pip install at ${paths.mcpBin}`);
  }
  return {
    installed: true,
    alreadyInstalled: false,
    installer: `python3-venv (${python3})`,
    ...paths,
  };
}

export async function installBlenderAddon({dataDir, blenderPath = ''} = {}) {
  const paths = getVenvPaths(dataDir);
  if (!(await isExecutableFile(paths.mcpBin))) {
    throw new Error(`mcp-for-blender is not installed at ${paths.mcpBin}. Run setup first.`);
  }

  const blender = await findBlender(blenderPath);
  let cliOutput = '';
  let method = 'cli';

  // First try the package's own `install-addon` subcommand non-interactively.
  try {
    const res = await runExec(paths.mcpBin, ['install-addon'], {timeout: 60000});
    cliOutput = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
  } catch (err) {
    cliOutput = [err?.stdout, err?.stderr, err?.message].filter(Boolean).join('\n').trim();
    method = 'fallback-copy';
  }

  let addon = await detectAddonStatus(blender);
  if (!addon.installed && blender.majorMinor) {
    const bundled = await findBundledAddonInVenv(paths.venvDir);
    if (bundled) {
      const targetDir = join(getBlenderConfigBase(), blender.majorMinor, 'scripts', 'addons');
      const targetPath = join(targetDir, 'blender_mcp_addon.py');
      await mkdir(targetDir, {recursive: true});
      await copyFile(bundled, targetPath);
      method = 'fallback-copy';
      addon = await detectAddonStatus(blender);
    }
  }

  return {
    installed: addon.installed,
    path: addon.path,
    addonsDir: addon.addonsDir,
    majorMinor: addon.majorMinor,
    method,
    output: cliOutput,
    blender,
  };
}

export async function getStatus({dataDir, config} = {}) {
  const resolvedDataDir = getDataDir(dataDir);
  const cfg = config || await loadConfig(resolvedDataDir);
  const paths = getVenvPaths(resolvedDataDir);
  const [venvInstalled, mcpInstalled, blender, socket] = await Promise.all([
    isExecutableFile(paths.pythonBin),
    isExecutableFile(paths.mcpBin),
    findBlender(cfg.blenderPath),
    probeTcpPort(cfg.blenderHost, cfg.blenderPort, 500),
  ]);
  const addon = await detectAddonStatus(blender);

  return {
    dataDir: resolvedDataDir,
    config: cfg,
    venv: {
      installed: venvInstalled,
      mcpInstalled,
      venvDir: paths.venvDir,
      mcpBin: paths.mcpBin,
    },
    blender,
    addon,
    blenderSocketListening: socket.listening,
    socket,
  };
}

export async function runFullSetup({dataDir, blenderPath = '', force = false} = {}) {
  const resolvedDataDir = getDataDir(dataDir);
  const venvResult = await ensureVenvAndPackage({dataDir: resolvedDataDir, force});
  const addonResult = await installBlenderAddon({dataDir: resolvedDataDir, blenderPath});
  const status = await getStatus({dataDir: resolvedDataDir});
  return {
    ok: Boolean(venvResult.installed && addonResult.installed),
    venv: venvResult,
    addon: addonResult,
    status,
  };
}
