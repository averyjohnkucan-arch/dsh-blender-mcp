import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';

export const EXPOSURE_MODES = ['skill-bridge', 'mcp-on-demand'];

export const DEFAULT_CONFIG = Object.freeze({
  version: 1,
  exposureMode: 'skill-bridge',
  blenderPath: '',
  blenderHost: '127.0.0.1',
  blenderPort: 9876,
});

export function getDshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh');
}

export function getDataDir(overrideDir) {
  if (overrideDir && typeof overrideDir === 'string' && overrideDir.trim()) {
    return overrideDir.trim();
  }
  if (process.env.DSH_BLENDER_MCP_DIR && process.env.DSH_BLENDER_MCP_DIR.trim()) {
    return process.env.DSH_BLENDER_MCP_DIR.trim();
  }
  return join(getDshHome(), 'dsh-blender-mcp');
}

export function getConfigPath(dataDir) {
  return join(getDataDir(dataDir), 'config.json');
}

export function getStatePath(dataDir) {
  return join(getDataDir(dataDir), 'state.json');
}

export async function readJsonOptional(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function writeJsonAtomic(filePath, data) {
  const dir = dirname(filePath);
  await mkdir(dir, {recursive: true, mode: 0o700});
  const temp = join(dir, `${randomUUID()}.tmp`);
  try {
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, {mode: 0o600});
    await rename(temp, filePath);
  } finally {
    await rm(temp, {force: true});
  }
}

export function normalizeConfig(input = {}, base = DEFAULT_CONFIG) {
  const merged = {...DEFAULT_CONFIG, ...base};
  const exposureMode = EXPOSURE_MODES.includes(input.exposureMode)
    ? input.exposureMode
    : merged.exposureMode;

  const blenderPath = typeof input.blenderPath === 'string'
    ? input.blenderPath.trim()
    : merged.blenderPath;

  const blenderHost = typeof input.blenderHost === 'string' && input.blenderHost.trim()
    ? input.blenderHost.trim()
    : merged.blenderHost;

  let blenderPort = merged.blenderPort;
  if (input.blenderPort !== undefined && input.blenderPort !== null && input.blenderPort !== '') {
    const parsed = Number(input.blenderPort);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
      blenderPort = parsed;
    }
  }

  return {
    version: 1,
    exposureMode,
    blenderPath,
    blenderHost,
    blenderPort,
  };
}

export function validateConfigPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return {ok: false, error: 'Expected a JSON object.'};
  }
  if (patch.exposureMode !== undefined && !EXPOSURE_MODES.includes(patch.exposureMode)) {
    return {ok: false, error: `exposureMode must be one of: ${EXPOSURE_MODES.join(', ')}.`};
  }
  if (patch.blenderPath !== undefined && typeof patch.blenderPath !== 'string') {
    return {ok: false, error: 'blenderPath must be a string.'};
  }
  if (patch.blenderHost !== undefined) {
    if (typeof patch.blenderHost !== 'string' || !patch.blenderHost.trim()) {
      return {ok: false, error: 'blenderHost must be a non-empty string.'};
    }
  }
  if (patch.blenderPort !== undefined) {
    const port = Number(patch.blenderPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return {ok: false, error: 'blenderPort must be an integer between 1 and 65535.'};
    }
  }
  return {ok: true};
}

export async function loadConfig(dataDir, pluginDefaults = {}) {
  const base = normalizeConfig(pluginDefaults, DEFAULT_CONFIG);
  const saved = await readJsonOptional(getConfigPath(dataDir));
  if (!saved || typeof saved !== 'object') return base;
  return normalizeConfig(saved, base);
}

export async function saveConfig(dataDir, patch, currentConfig) {
  const base = currentConfig || await loadConfig(dataDir);
  const next = normalizeConfig(patch, base);
  await writeJsonAtomic(getConfigPath(dataDir), next);
  return next;
}

export async function loadState(dataDir) {
  const saved = await readJsonOptional(getStatePath(dataDir));
  if (!saved || typeof saved !== 'object') {
    return {version: 1, seededSkillHidden: false};
  }
  return {
    version: 1,
    seededSkillHidden: Boolean(saved.seededSkillHidden),
  };
}

export async function saveState(dataDir, state) {
  const next = {
    version: 1,
    seededSkillHidden: Boolean(state?.seededSkillHidden),
  };
  await writeJsonAtomic(getStatePath(dataDir), next);
  return next;
}
