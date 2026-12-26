import net from 'node:net';

/**
 * Quick TCP probe to check whether Blender's MCP addon socket is listening.
 */
export function probeTcpPort(host = '127.0.0.1', port = 9876, timeoutMs = 500) {
  return new Promise(resolve => {
    const start = Date.now();
    let settled = false;
    const socket = net.createConnection({host, port});

    const finish = (listening, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      resolve({
        listening,
        host,
        port,
        latencyMs: Date.now() - start,
        ...(error ? {error} : {}),
      });
    };

    const timer = setTimeout(() => {
      finish(false, `Connection timed out after ${timeoutMs}ms`);
    }, timeoutMs);

    socket.once('connect', () => finish(true));
    socket.once('error', err => finish(false, err?.code || err?.message || 'Connection failed'));
  });
}
