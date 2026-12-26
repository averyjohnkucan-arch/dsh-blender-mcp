window.__ModuleLoader__.load({
  id: 'dsh-blender-mcp',
  factory(require) {
    const React = require('react');
    const {createElement: h, useEffect, useRef, useState, useSyncExternalStore} = React;
    const namespace = 'dsh-blender-mcp';
    const dictionaries = {
      en: {
        title: 'Blender MCP',
        intro: 'Connect DeepSeek Harness to Blender via mcp-for-blender with zero eager tool schema bloat. By default, only the on-demand blender-mcp skill bridge is registered.',
        refresh: 'Refresh',
        save: 'Save Settings',
        setup: 'Auto-Install / Setup',
        installAddon: 'Install Blender Addon',
        probe: 'Probe MCP Tools',
        loading: 'Checking Blender MCP status…',
        saving: 'Saving settings…',
        runningSetup: 'Installing venv, mcp-for-blender, and Blender addon…',
        installingAddon: 'Installing Blender addon…',
        probing: 'Probing mcp-for-blender tools…',
        saved: 'Settings saved.',
        setupOk: 'Setup completed successfully.',
        setupFail: 'Setup finished with warnings. Check Blender and addon status below.',
        addonOk: 'Blender addon installed.',
        addonFail: 'Could not verify Blender addon installation.',
        probeOk: 'Discovered {count} MCP tools from mcp-for-blender.',
        loadError: 'Could not load Blender MCP status.',
        statusHeading: 'Environment Status',
        venvLabel: 'Python Venv & mcp-for-blender',
        blenderLabel: 'Blender Binary',
        addonLabel: 'Blender Addon',
        socketLabel: 'Blender Addon Socket',
        installed: 'Installed',
        notInstalled: 'Not installed',
        detected: 'Detected ({version})',
        notFound: 'Not found',
        listening: 'Listening ({host}:{port})',
        notListening: 'Not listening ({host}:{port})',
        socketHint: 'Open Blender → Edit → Preferences → Add-ons → enable "Interface: MCP for Blender", then click "Start MCP Server" in the 3D Viewport sidebar (N).',
        configHeading: 'Configuration',
        exposureMode: 'Exposure Mode',
        modeSkillBridge: 'skill-bridge (Default · Zero eager tools)',
        modeMcpOnDemand: 'mcp-on-demand (Native DSH MCP manager)',
        blenderPath: 'Blender Path (optional override)',
        blenderPathPlaceholder: 'Auto-detect (/usr/bin/blender)',
        blenderHost: 'Blender Host',
        blenderPort: 'Blender Port',
        toolsHeading: 'Discovered MCP Tools ({count})',
      },
      zh: {
        title: 'Blender MCP',
        intro: '通过 mcp-for-blender 将 DeepSeek Harness 连接到 Blender，默认零工具 Schema 膨胀（仅注册按需 blender-mcp 技能桥接）。',
        refresh: '刷新',
        save: '保存设置',
        setup: '自动安装 / 初始化',
        installAddon: '安装 Blender 插件',
        probe: '探测 MCP 工具',
        loading: '正在检查 Blender MCP 状态…',
        saving: '正在保存设置…',
        runningSetup: '正在安装虚拟环境、mcp-for-blender 与 Blender 插件…',
        installingAddon: '正在安装 Blender 插件…',
        probing: '正在探测 mcp-for-blender 工具…',
        saved: '设置已保存。',
        setupOk: '自动安装完成。',
        setupFail: '安装已完成，但存在未就绪项，请检查下方状态。',
        addonOk: 'Blender 插件已安装。',
        addonFail: '未能验证 Blender 插件安装状态。',
        probeOk: '已从 mcp-for-blender 探测到 {count} 个 MCP 工具。',
        loadError: '未能加载 Blender MCP 状态。',
        statusHeading: '环境状态',
        venvLabel: 'Python 虚拟环境与 mcp-for-blender',
        blenderLabel: 'Blender 可执行文件',
        addonLabel: 'Blender 插件',
        socketLabel: 'Blender 插件端口',
        installed: '已安装',
        notInstalled: '未安装',
        detected: '已检测到 ({version})',
        notFound: '未找到',
        listening: '已监听 ({host}:{port})',
        notListening: '未监听 ({host}:{port})',
        socketHint: '请打开 Blender → 编辑 → 偏好设置 → 插件 → 启用 "Interface: MCP for Blender"，然后在 3D 视图侧边栏 (N) 点击连接。',
        configHeading: '配置',
        exposureMode: '暴露模式',
        modeSkillBridge: 'skill-bridge（默认 · 零预加载工具）',
        modeMcpOnDemand: 'mcp-on-demand（原生按需 MCP 管理器）',
        blenderPath: 'Blender 路径（可选覆盖）',
        blenderPathPlaceholder: '自动检测 (/usr/bin/blender)',
        blenderHost: 'Blender 主机',
        blenderPort: 'Blender 端口',
        toolsHeading: '已探测到的 MCP 工具 ({count})',
      },
    };

    const css = `
.dbm {width:100%; min-width:0; color:var(--dsw-alias-label-primary); font:inherit; font-size:14px}
.dbm * {box-sizing:border-box}
.dbm h2 {font-size:18px; line-height:1.3; margin:0 0 6px}
.dbm h3 {font-size:14px; font-weight:600; margin:18px 0 8px}
.dbm p {margin:0; line-height:1.45}
.dbm-intro,.dbm-muted,.dbm-status {color:var(--dsw-alias-label-secondary)}
.dbm-muted,.dbm-status {font-size:12px}
.dbm-card {border:1px solid var(--dsw-alias-border-l1); border-radius:8px; padding:12px; margin-top:10px}
.dbm-grid {display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px}
.dbm-stat {padding:8px 10px; border:1px solid var(--dsw-alias-border-l1); border-radius:6px}
.dbm-stat-label {font-size:12px; color:var(--dsw-alias-label-secondary)}
.dbm-stat-val {font-weight:600; margin-top:2px; overflow-wrap:anywhere}
.dbm-ok {color:var(--dsw-alias-state-success-primary, #16a34a)}
.dbm-warn {color:var(--dsw-alias-state-warning-primary, #d97706)}
.dbm-err {color:var(--dsw-alias-state-error-primary, #dc2626)}
.dbm-field {display:flex; flex-direction:column; gap:4px; margin-bottom:10px}
.dbm-field label {font-size:12px; color:var(--dsw-alias-label-secondary)}
.dbm-row-2 {display:grid; grid-template-columns:minmax(0,2fr) minmax(100px,1fr); gap:10px}
.dbm button,.dbm input,.dbm select {font:inherit; color:inherit; background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l1); border-radius:6px; padding:6px 10px; min-height:32px}
.dbm button {cursor:pointer}
.dbm :disabled {opacity:.6; cursor:default}
.dbm :is(button,input,select):focus-visible {outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px}
.dbm-actions {display:flex; flex-wrap:wrap; gap:8px; margin-top:12px}
.dbm-msg {margin:10px 0 0!important}
.dbm-tools {list-style:none; padding:0; margin:8px 0 0; max-height:240px; overflow:auto; border:1px solid var(--dsw-alias-border-l1); border-radius:6px}
.dbm-tools li {padding:6px 10px; border-bottom:1px solid var(--dsw-alias-border-l1); font-size:12px}
.dbm-tools li:last-child {border-bottom:none}
.dbm-tool-name {font-weight:600; font-family:monospace}
@media(max-width:600px) {.dbm-row-2 {grid-template-columns:1fr}}
`;

    const endpoint = 'api/dsh-blender-mcp/settings';

    async function apiCall(signal, payload) {
      const options = {credentials: 'same-origin', signal};
      if (payload) {
        Object.assign(options, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload),
        });
      }
      const res = await fetch(endpoint, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data?.error || `HTTP ${res.status}`);
        err.data = data;
        throw err;
      }
      return data;
    }

    function Page({locale, t}) {
      useSyncExternalStore(l => locale.subscribe(l), () => locale.getSnapshot());
      const [status, setStatus] = useState(null);
      const [exposureMode, setExposureMode] = useState('skill-bridge');
      const [blenderPath, setBlenderPath] = useState('');
      const [blenderHost, setBlenderHost] = useState('127.0.0.1');
      const [blenderPort, setBlenderPort] = useState('9876');
      const [busy, setBusy] = useState('');
      const [notice, setNotice] = useState('');
      const [error, setError] = useState('');
      const [probedTools, setProbedTools] = useState(null);
      const pending = useRef(null);

      function syncFormFromStatus(st) {
        if (!st?.config) return;
        setExposureMode(st.config.exposureMode || 'skill-bridge');
        setBlenderPath(st.config.blenderPath || '');
        setBlenderHost(st.config.blenderHost || '127.0.0.1');
        setBlenderPort(String(st.config.blenderPort || 9876));
      }

      async function runAction(busyKey, payload, timeoutMs = 60000) {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setBusy(busyKey);
        setNotice('');
        setError('');
        try {
          const res = await apiCall(
            AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]),
            payload,
          );
          if (controller.signal.aborted) return;
          if (res.status) {
            setStatus(res.status);
            syncFormFromStatus(res.status);
          }
          if (payload?.action === 'save') setNotice(t('saved'));
          if (payload?.action === 'setup') setNotice(res.ok ? t('setupOk') : t('setupFail'));
          if (payload?.action === 'install-addon') setNotice(res.ok ? t('addonOk') : t('addonFail'));
          if (payload?.action === 'probe') {
            setProbedTools(res.tools || []);
            setNotice(t('probeOk', {count: res.toolsCount ?? (res.tools?.length || 0)}));
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            if (err?.data?.status) {
              setStatus(err.data.status);
              syncFormFromStatus(err.data.status);
            }
            setError(err?.message || t('loadError'));
          }
        } finally {
          if (pending.current === controller) {
            pending.current = null;
            setBusy('');
          }
        }
      }

      useEffect(() => {
        runAction('loading', null, 30000);
        return () => { pending.current?.abort(); pending.current = null; };
      }, []);

      const venvOk = Boolean(status?.venv?.mcpInstalled);
      const blenderOk = Boolean(status?.blender?.found);
      const addonOk = Boolean(status?.addon?.installed);
      const socketOk = Boolean(status?.blenderSocketListening);

      return h('section', {className: 'dbm'},
        h('style', null, css),
        h('h2', null, t('title')),
        h('p', {className: 'dbm-intro'}, t('intro')),

        h('h3', null, t('statusHeading')),
        h('div', {className: 'dbm-grid'},
          h('div', {className: 'dbm-stat'},
            h('div', {className: 'dbm-stat-label'}, t('venvLabel')),
            h('div', {className: `dbm-stat-val ${venvOk ? 'dbm-ok' : 'dbm-warn'}`},
              venvOk ? t('installed') : t('notInstalled')),
            status?.venv?.mcpBin && h('div', {className: 'dbm-muted'}, status.venv.mcpBin),
          ),
          h('div', {className: 'dbm-stat'},
            h('div', {className: 'dbm-stat-label'}, t('blenderLabel')),
            h('div', {className: `dbm-stat-val ${blenderOk ? 'dbm-ok' : 'dbm-warn'}`},
              blenderOk ? t('detected', {version: status.blender.version || 'unknown'}) : t('notFound')),
            status?.blender?.path && h('div', {className: 'dbm-muted'}, status.blender.path),
          ),
          h('div', {className: 'dbm-stat'},
            h('div', {className: 'dbm-stat-label'}, t('addonLabel')),
            h('div', {className: `dbm-stat-val ${addonOk ? 'dbm-ok' : 'dbm-warn'}`},
              addonOk ? t('installed') : t('notInstalled')),
            (status?.addon?.path || status?.addon?.addonsDir) &&
              h('div', {className: 'dbm-muted'}, status.addon.path || status.addon.addonsDir),
          ),
          h('div', {className: 'dbm-stat'},
            h('div', {className: 'dbm-stat-label'}, t('socketLabel')),
            h('div', {className: `dbm-stat-val ${socketOk ? 'dbm-ok' : 'dbm-warn'}`},
              socketOk
                ? t('listening', {host: status.socket.host, port: status.socket.port})
                : t('notListening', {
                    host: status?.socket?.host || blenderHost,
                    port: status?.socket?.port || blenderPort,
                  })),
          ),
        ),
        !socketOk && h('p', {className: 'dbm-muted dbm-msg'}, t('socketHint')),

        h('h3', null, t('configHeading')),
        h('div', {className: 'dbm-card'},
          h('div', {className: 'dbm-field'},
            h('label', {htmlFor: 'dbm-mode'}, t('exposureMode')),
            h('select', {
              id: 'dbm-mode',
              value: exposureMode,
              disabled: Boolean(busy),
              onChange: e => setExposureMode(e.target.value),
            },
              h('option', {value: 'skill-bridge'}, t('modeSkillBridge')),
              h('option', {value: 'mcp-on-demand'}, t('modeMcpOnDemand')),
            ),
          ),
          h('div', {className: 'dbm-field'},
            h('label', {htmlFor: 'dbm-blender-path'}, t('blenderPath')),
            h('input', {
              id: 'dbm-blender-path',
              type: 'text',
              value: blenderPath,
              placeholder: t('blenderPathPlaceholder'),
              disabled: Boolean(busy),
              onChange: e => setBlenderPath(e.target.value),
            }),
          ),
          h('div', {className: 'dbm-row-2'},
            h('div', {className: 'dbm-field'},
              h('label', {htmlFor: 'dbm-host'}, t('blenderHost')),
              h('input', {
                id: 'dbm-host',
                type: 'text',
                value: blenderHost,
                disabled: Boolean(busy),
                onChange: e => setBlenderHost(e.target.value),
              }),
            ),
            h('div', {className: 'dbm-field'},
              h('label', {htmlFor: 'dbm-port'}, t('blenderPort')),
              h('input', {
                id: 'dbm-port',
                type: 'number',
                min: 1,
                max: 65535,
                value: blenderPort,
                disabled: Boolean(busy),
                onChange: e => setBlenderPort(e.target.value),
              }),
            ),
          ),
          h('div', {className: 'dbm-actions'},
            h('button', {
              type: 'button',
              disabled: Boolean(busy),
              onClick: () => runAction('saving', {
                action: 'save',
                exposureMode,
                blenderPath,
                blenderHost,
                blenderPort: Number(blenderPort),
              }),
            }, t('save')),
            h('button', {
              type: 'button',
              disabled: Boolean(busy),
              onClick: () => runAction('runningSetup', {action: 'setup'}, 300000),
            }, t('setup')),
            h('button', {
              type: 'button',
              disabled: Boolean(busy),
              onClick: () => runAction('installingAddon', {action: 'install-addon'}, 60000),
            }, t('installAddon')),
            h('button', {
              type: 'button',
              disabled: Boolean(busy),
              onClick: () => runAction('probing', {action: 'probe'}, 60000),
            }, t('probe')),
            h('button', {
              type: 'button',
              disabled: Boolean(busy),
              onClick: () => runAction('loading', null, 30000),
            }, t('refresh')),
          ),
        ),

        busy && h('p', {className: 'dbm-status dbm-msg', role: 'status'}, t(busy)),
        notice && !busy && h('p', {className: 'dbm-ok dbm-msg', role: 'status'}, notice),
        error && !busy && h('p', {className: 'dbm-err dbm-msg', role: 'alert'}, error),

        Array.isArray(probedTools) && h('div', null,
          h('h3', null, t('toolsHeading', {count: probedTools.length})),
          h('ul', {className: 'dbm-tools'},
            ...probedTools.map(tool => h('li', {key: tool.name},
              h('span', {className: 'dbm-tool-name'}, tool.name),
              tool.description ? ` — ${tool.description}` : '',
            )),
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(namespace, dictionaries));
        const t = ctx.locale.bind(namespace);
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'dsh-blender-mcp',
          order: 72,
          label: () => t('title'),
        }, () => h(Page, {locale: ctx.locale, t})));
      },
    };
  },
});
