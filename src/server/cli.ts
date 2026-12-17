#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import open from 'open';
import { createServer } from './server.js';

const webDir = path.join(import.meta.dirname, '../web');
const port = Number(process.env.PORT) || 3210;
const token = randomBytes(24).toString('hex');
const url = `http://127.0.0.1:${port}/?token=${token}`;

createServer(webDir, token, path.join(homedir(), '.agentground')).listen(port, '127.0.0.1', () => {
  console.log(`agentground running at ${url}`);
  open(url).catch(() => {});
});
