#!/usr/bin/env node
import * as readline from 'node:readline';
import { createPromptMamaMcpServer, type JsonRpcRequest } from './server.js';

const server = createPromptMamaMcpServer();

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

function writeResponse(payload: unknown) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed) as JsonRpcRequest;
    const res = server.handleRequest(req);
    if (res) {
      writeResponse(res);
    }
  } catch (err) {
    writeResponse({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32700,
        message: err instanceof Error ? err.message : 'Invalid JSON',
      },
    });
  }
});

process.stdin.on('error', () => {
  process.exit(0);
});
