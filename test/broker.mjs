// 本機測試用的 MQTT 轉送站：node test/broker.mjs 9001
import { createServer } from 'node:http';
import { WebSocketServer, createWebSocketStream } from 'ws';
import { Aedes } from 'aedes';

const port = +(process.argv[2] ?? 9001);
const aedes = await Aedes.createBroker();
const server = createServer();
new WebSocketServer({ server }).on('connection', (ws, req) => aedes.handle(createWebSocketStream(ws), req));
server.listen(port, () => console.log(`broker ws://localhost:${port}`));
