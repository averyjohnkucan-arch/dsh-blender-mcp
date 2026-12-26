import {access, constants} from 'node:fs/promises';
import Schema from '@deepseek-ai/schemastery';
import {
  getDataDir,
  loadConfig,
  saveConfig,
  validateConfigPatch,
} from './lib/config.js';
import {withMcpClient} from './lib/mcp-client.js';
import {
  getStatus,
  getVenvPaths,
  installBlenderAddon,
  runFullSetup,
} from './lib/setup.js';
import {buildSkillDefinition} from './lib/skill-content.js';
import {ensureSkillHiddenOnce} from './lib/skill-visibility.js';

export const inject = ['skills'];

export const Config = Schema.object({
  dataDir: Schema.string().default(''),
  exposureMode: Schema.union(['skill-bridge', 'mcp-on-demand']).default('skill-bridge'),
  blenderPath: Schema.string().default(''),
  blenderHost: Schema.string().default('127.0.0.1'),
  blenderPort: Schema.number().default(9876),
});

async function isExecutable(filePath) {
  try {
    await access(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function apply(ctx, config = {}) {
  const dataDir = getDataDir(config.dataDir);
  let currentConfig = await loadConfig(dataDir, {
    exposureMode: config.exposureMode,
    blenderPath: config.blenderPath,
    blenderHost: config.blenderHost,
    blenderPort: config.blenderPort,
  });

  // One-time auto-hide in Skill Manager so `blender-mcp` stays out of eager prompt catalogs
  // until searched (or explicitly unhidden by the user).
  try {
    await ensureSkillHiddenOnce({dataDir});
  } catch (err) {
    ctx.logger?.warn?.('dsh-blender-mcp: failed to seed skill visibility: %s', err?.message || err);
  }

  // Register the single `blender-mcp` runtime skill. Registers 0 tools on ctx.tools.
  ctx.effect(() => ctx.skills.register(buildSkillDefinition()));

  // Optional native on-demand MCP registration (only active when exposureMode === 'mcp-on-demand'
  // and the isolated venv `mcp-for-blender` executable exists).
  let refreshMcpRegistration = async () => {};
  ctx.inject(['mcpManager'], host => {
    let disposeMcp = null;
    let disposed = false;
    let syncGen = 0;

    const syncRegistration = async () => {
      const gen = ++syncGen;
      if (typeof disposeMcp === 'function') {
        try { disposeMcp(); } catch {}
        disposeMcp = null;
      }
      if (disposed || currentConfig.exposureMode !== 'mcp-on-demand') return;
      const {mcpBin} = getVenvPaths(dataDir);
      if (!(await isExecutable(mcpBin))) return;
      if (disposed || gen !== syncGen) return;
      if (typeof host.mcpManager?.register !== 'function') return;

      disposeMcp = host.mcpManager.register('blender', {
        transport: 'stdio',
        command: mcpBin,
        args: [],
        env: {
          BLENDER_HOST: currentConfig.blenderHost,
          BLENDER_PORT: String(currentConfig.blenderPort),
        },
        toolLoading: 'on-demand',
      });
    };

    refreshMcpRegistration = syncRegistration;
    host.effect(() => {
      void syncRegistration();
      return () => {
        disposed = true;
        syncGen++;
        if (typeof disposeMcp === 'function') {
          try { disposeMcp(); } catch {}
          disposeMcp = null;
        }
        if (refreshMcpRegistration === syncRegistration) {
          refreshMcpRegistration = async () => {};
        }
      };
    });
  });

  // Owner-only Settings & Action API
  ctx.inject(['connection'], host => {
    host.effect(() => host.connection.fetch.register({
      path: '/api/dsh-blender-mcp/settings',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const reply = (body, status = 200) => Response.json(body, {
          status,
          headers: {'Cache-Control': 'no-store'},
        });

        if (request.method === 'GET') {
          const status = await getStatus({dataDir, config: currentConfig});
          return reply({ok: true, status});
        }

        if (!request.headers.get('content-type')?.startsWith('application/json')) {
          return reply({ok: false, error: 'Expected application/json.'}, 415);
        }

        let body;
        try {
          body = await request.json();
        } catch {
          return reply({ok: false, error: 'Invalid JSON body.'}, 400);
        }

        const action = body?.action;
        if (!['save', 'setup', 'install-addon', 'probe'].includes(action)) {
          return reply({ok: false, error: 'Unsupported action. Expected save, setup, install-addon, or probe.'}, 400);
        }

        try {
          if (action === 'save') {
            const patch = {
              ...(body.exposureMode !== undefined ? {exposureMode: body.exposureMode} : {}),
              ...(body.blenderPath !== undefined ? {blenderPath: body.blenderPath} : {}),
              ...(body.blenderHost !== undefined ? {blenderHost: body.blenderHost} : {}),
              ...(body.blenderPort !== undefined ? {blenderPort: body.blenderPort} : {}),
            };
            const check = validateConfigPatch(patch);
            if (!check.ok) return reply({ok: false, error: check.error}, 400);

            currentConfig = await saveConfig(dataDir, patch, currentConfig);
            await refreshMcpRegistration();
            const status = await getStatus({dataDir, config: currentConfig});
            return reply({ok: true, status});
          }

          if (action === 'setup') {
            const setup = await runFullSetup({
              dataDir,
              blenderPath: currentConfig.blenderPath,
              force: Boolean(body.force),
            });
            await refreshMcpRegistration();
            const status = await getStatus({dataDir, config: currentConfig});
            return reply({ok: setup.ok, setup, status});
          }

          if (action === 'install-addon') {
            const addonResult = await installBlenderAddon({
              dataDir,
              blenderPath: currentConfig.blenderPath,
            });
            const status = await getStatus({dataDir, config: currentConfig});
            return reply({ok: addonResult.installed, addonResult, status});
          }

          if (action === 'probe') {
            const {mcpBin} = getVenvPaths(dataDir);
            if (!(await isExecutable(mcpBin))) {
              const status = await getStatus({dataDir, config: currentConfig});
              return reply({
                ok: false,
                error: 'mcp-for-blender is not installed yet. Click Auto-Install / Setup first.',
                status,
              }, 409);
            }
            const tools = await withMcpClient({
              command: mcpBin,
              args: [],
              env: {
                BLENDER_HOST: currentConfig.blenderHost,
                BLENDER_PORT: String(currentConfig.blenderPort),
              },
              timeoutMs: 30000,
            }, client => client.listTools());
            const status = await getStatus({dataDir, config: currentConfig});
            return reply({
              ok: true,
              toolsCount: tools.length,
              tools: tools.map(t => ({
                name: t.name,
                description: String(t.description || '').trim().split(/\r?\n/)[0]?.trim() || '',
              })),
              status,
            });
          }
        } catch (err) {
          const status = await getStatus({dataDir, config: currentConfig}).catch(() => null);
          return reply({ok: false, error: err?.message || 'Operation failed.', status}, 500);
        }

        return reply({ok: false, error: 'Unhandled request.'}, 400);
      },
    }));
  });
}
