import {spawn} from 'node:child_process';

/**
 * Pure-Node JSON-RPC 2.0 stdio client for MCP servers (zero external deps).
 */
export class McpStdioClient {
  constructor({command, args = [], env = {}, timeoutMs = 30000}) {
    this.command = command;
    this.args = args;
    this.env = env;
    this.timeoutMs = timeoutMs;
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderrChunks = [];
    this.closed = false;
  }

  async connect() {
    if (this.child) return;
    this.child = spawn(this.command, this.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {...process.env, ...this.env},
      shell: false,
    });

    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');

    this.child.stdout.on('data', chunk => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        this._handleLine(line);
      }
    });

    this.child.stderr.on('data', chunk => {
      this.stderrChunks.push(chunk);
      if (this.stderrChunks.length > 50) this.stderrChunks.shift();
    });

    const onExit = err => {
      this.closed = true;
      const stderr = this.stderrChunks.join('').trim();
      const message = err
        ? `MCP server process error: ${err.message}`
        : `MCP server exited unexpectedly${stderr ? `: ${stderr}` : ''}`;
      for (const {reject, timer} of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error(message));
      }
      this.pending.clear();
    };

    this.child.once('error', onExit);
    this.child.once('exit', () => onExit(null));

    const initResult = await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: {name: 'dsh-blender-mcp', version: '0.1.0'},
    });

    this.notify('notifications/initialized', {});
    return initResult;
  }

  _handleLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      // Ignore non-JSON log lines printed to stdout by noisy servers.
      return;
    }
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        const err = new Error(msg.error.message || 'MCP JSON-RPC error');
        err.code = msg.error.code;
        err.data = msg.error.data;
        entry.reject(err);
      } else {
        entry.resolve(msg.result);
      }
    }
  }

  request(method, params = {}) {
    if (!this.child || this.closed) {
      return Promise.reject(new Error('MCP client is not connected.'));
    }
    const id = this.nextId++;
    const payload = JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n';

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      this.pending.set(id, {resolve, reject, timer});
      this.child.stdin.write(payload, err => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  notify(method, params = {}) {
    if (!this.child || this.closed) return;
    const payload = JSON.stringify({jsonrpc: '2.0', method, params}) + '\n';
    this.child.stdin.write(payload);
  }

  async listTools() {
    const tools = [];
    let cursor;
    do {
      const result = await this.request('tools/list', cursor ? {cursor} : {});
      if (Array.isArray(result?.tools)) tools.push(...result.tools);
      cursor = result?.nextCursor;
    } while (cursor);
    return tools;
  }

  async callTool(name, args = {}) {
    return this.request('tools/call', {name, arguments: args});
  }

  async close() {
    if (!this.child || this.closed) return;
    this.closed = true;
    const child = this.child;
    this.child = null;
    for (const {reject, timer} of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error('MCP client closed.'));
    }
    this.pending.clear();

    await new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(killTimer);
        resolve();
      };
      const killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        finish();
      }, 1500);

      child.once('exit', finish);
      try { child.stdin.end(); } catch {}
      setTimeout(() => {
        if (!done) {
          try { child.kill('SIGTERM'); } catch {}
        }
      }, 250);
    });
  }
}

export async function withMcpClient(options, fn) {
  const client = new McpStdioClient(options);
  try {
    await client.connect();
    return await fn(client);
  } finally {
    await client.close();
  }
}
