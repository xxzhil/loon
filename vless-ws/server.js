/**
 * VLESS + WebSocket server, written from scratch.
 *
 * Listens for WebSocket connections, parses the VLESS handshake, and relays
 * traffic to the requested TCP/UDP target. No Xray, no sing-box, no template.
 *
 * VLESS request header (client -> server):
 *   version(1) | uuid(16) | addonLen(1) | addon(addonLen) |
 *   command(1) | port(2) | addrType(1) | addr | payload...
 *   command: 0x01 = TCP, 0x02 = UDP, 0x03 = MUX (unsupported)
 *   addrType: 0x01 = IPv4, 0x02 = domain, 0x03 = IPv6
 *
 * VLESS response header (server -> client):
 *   version(1) | addonLen(1) | addon | payload...
 *
 * UDP packets inside the stream are framed as: length(2) | data.
 *
 * Env:
 *   UUID  - the VLESS user UUID (required)
 *   PORT  - listen port (default 8080)
 *   PATH  - websocket path (default /vless)
 */
'use strict';

const http = require('http');
const net = require('net');
const dgram = require('dgram');
const crypto = require('crypto');
const WebSocket = require('ws');

const UUID = (process.env.UUID || '').toLowerCase().replace(/-/g, '');
const PORT = parseInt(process.env.PORT || '8080', 10);
const WS_PATH = process.env.WS_PATH || '/vless';

if (!/^[0-9a-f]{32}$/.test(UUID)) {
  console.error('UUID env must be a valid UUID');
  process.exit(1);
}
const UUID_BUF = Buffer.from(UUID, 'hex');

// --- WebSocket frame helpers (for the raw upgrade path we use `ws` lib) ---

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok\n');
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not found\n');
});

const wss = new WebSocket.Server({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== WS_PATH) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

function parseAddr(buf, off) {
  const type = buf[off];
  off += 1;
  if (type === 0x01) { // IPv4
    const ip = Array.from(buf.subarray(off, off + 4)).join('.');
    return { host: ip, next: off + 4 };
  }
  if (type === 0x02) { // domain
    const len = buf[off];
    off += 1;
    const host = buf.subarray(off, off + len).toString('utf8');
    return { host, next: off + len };
  }
  if (type === 0x03) { // IPv6
    const parts = [];
    for (let i = 0; i < 16; i += 2) {
      parts.push(buf.readUInt16BE(off + i).toString(16));
    }
    return { host: parts.join(':'), next: off + 16 };
  }
  throw new Error('bad address type ' + type);
}

wss.on('connection', (ws) => {
  ws.binaryType = 'arraybuffer';
  let headerParsed = false;
  let tcp = null;
  let udp = null;
  let closed = false;

  const closeAll = () => {
    if (closed) return;
    closed = true;
    try { ws.close(); } catch (_) {}
    try { tcp && tcp.destroy(); } catch (_) {}
    try { udp && udp.close(); } catch (_) {}
  };

  ws.on('error', closeAll);
  ws.on('close', closeAll);

  ws.on('message', (data) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (closed) return;

    if (!headerParsed) {
      headerParsed = true;
      try {
        // --- parse VLESS header ---
        if (buf.length < 19) throw new Error('header too short');
        const version = buf[0];
        const uuid = buf.subarray(1, 17);
        if (!uuid.equals(UUID_BUF)) throw new Error('bad uuid');
        const addonLen = buf[17];
        let off = 18 + addonLen;
        const command = buf[off];
        off += 1;
        const port = buf.readUInt16BE(off);
        off += 2;
        const { host, next } = parseAddr(buf, off);
        off = next;
        const payload = buf.subarray(off);

        // --- response header: version + addonLen(0) ---
        ws.send(Buffer.from([version, 0x00]));

        if (command === 0x01) {
          // TCP
          tcp = net.connect(port, host, () => {
            if (payload.length) tcp.write(payload);
          });
          tcp.on('data', (chunk) => {
            if (ws.readyState === WebSocket.OPEN) ws.send(chunk);
          });
          tcp.on('error', closeAll);
          tcp.on('close', closeAll);
        } else if (command === 0x02) {
          // UDP: each packet framed as length(2) + data
          udp = dgram.createSocket('udp4');
          let udpTarget = { host, port };
          udp.on('message', (msg) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const len = Buffer.alloc(2);
            len.writeUInt16BE(msg.length, 0);
            ws.send(Buffer.concat([len, msg]));
          });
          udp.on('error', closeAll);
          // feed initial payload packets
          let p = 0;
          while (p + 2 <= payload.length) {
            const len = payload.readUInt16BE(p);
            p += 2;
            if (p + len > payload.length) break;
            udp.send(payload.subarray(p, p + len), udpTarget.port, udpTarget.host);
            p += len;
          }
          // store for later messages
          ws._udpTarget = udpTarget;
          ws._udpSocket = udp;
        } else {
          throw new Error('unsupported command ' + command);
        }
      } catch (e) {
        console.error('handshake error:', e.message);
        closeAll();
      }
      return;
    }

    // --- subsequent messages: relay payload ---
    if (tcp) {
      tcp.write(buf);
    } else if (udp) {
      let p = 0;
      while (p + 2 <= buf.length) {
        const len = buf.readUInt16BE(p);
        p += 2;
        if (p + len > buf.length) break;
        udp.send(buf.subarray(p, p + len), ws._udpTarget.port, ws._udpTarget.host);
        p += len;
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`vless-ws listening on :${PORT}${WS_PATH} (uuid ${UUID.slice(0, 8)}...)`);
});
