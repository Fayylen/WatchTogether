const { WebSocketServer, WebSocket } = require('ws');

module.exports = function createMediaRelay(server, getState, getRole) {
  const relay = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
  let publisher = null;
  let viewer = null;
  const valid = connection => connection && connection.readyState === WebSocket.OPEN;
  const send = (connection, data, binary = false) => {
    if (!valid(connection)) return;
    if (connection.bufferedAmount > 16 * 1024 * 1024) return connection.close(1013, 'Slow connection');
    connection.send(data, { binary }, () => {});
  };
  function refresh() {
    const state = getState();
    for (const connection of [publisher, viewer]) {
      if (valid(connection) && (state.type !== 'screen' || connection.stream !== state.src)) connection.close(1000, 'Stream changed');
    }
  }
  server.on('upgrade', (request, socket, head) => {
    let url;
    try { url = new URL(request.url, 'https://localhost'); } catch { socket.destroy(); return; }
    if (url.pathname !== '/media') { socket.destroy(); return; }
    const user = getRole(url.searchParams.get('token') || '');
    const state = getState();
    const stream = url.searchParams.get('stream');
    const publish = url.searchParams.get('mode') === 'publish';
    if (!user || state.type !== 'screen' || stream !== state.src || publish !== (state.owner === user)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    relay.handleUpgrade(request, socket, head, connection => {
      connection.stream = stream;
      connection.on('error', () => {});
      if (publish) {
        if (valid(publisher)) publisher.close(1000, 'Replaced');
        publisher = connection;
        connection.on('message', (data, binary) => {
          if (publisher !== connection) return;
          if (binary) { send(viewer, data, true); return; }
          try {
            const command = JSON.parse(data.toString());
            if (command.type === 'start' && /^video\/webm(?:;codecs=[a-z0-9.,]+)?$/i.test(command.mime)) send(viewer, JSON.stringify(command));
          } catch {}
        });
        connection.on('close', () => { if (publisher === connection) { publisher = null; send(viewer, JSON.stringify({ type: 'waiting' })); } });
        if (valid(viewer)) send(connection, JSON.stringify({ type: 'viewer' }));
      } else {
        if (valid(viewer)) viewer.close(1000, 'Replaced');
        viewer = connection;
        connection.on('close', () => { if (viewer === connection) { viewer = null; send(publisher, JSON.stringify({ type: 'stop' })); } });
        if (valid(publisher)) send(publisher, JSON.stringify({ type: 'viewer' }));
        else send(connection, JSON.stringify({ type: 'waiting' }));
      }
    });
  });
  return { refresh };
};
