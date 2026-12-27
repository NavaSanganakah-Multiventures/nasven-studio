#!/usr/bin/env node
/**
 * Real standalone stdio MCP (Model Context Protocol) JSON-RPC 2.0 server.
 * Zero external dependencies — demonstrates live initialize, tools/list, and tools/call!
 */
import os from 'node:os';
import readline from 'node:readline';

const TOOLS = [
  {
    name: 'get_system_info',
    description: 'Return live OS, CPU, memory, and Node.js runtime diagnostics from the local machine.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_current_time',
    description: 'Return current UTC and local ISO timestamp.',
    inputSchema: {
      type: 'object',
      properties: {
        timeZone: { type: 'string', description: 'Optional IANA timezone, e.g. Asia/Kolkata' },
      },
    },
  },
  {
    name: 'word_count',
    description: 'Count words, lines, and characters in a given text snippet.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to analyze' },
      },
      required: ['text'],
    },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleCallTool(name, args = {}) {
  if (name === 'get_system_info') {
    const info = {
      platform: os.platform(),
      arch: os.arch(),
      nodeVersion: process.version,
      cpus: os.cpus().length,
      freeMemMB: Math.round(os.freemem() / 1024 / 1024),
      totalMemMB: Math.round(os.totalmem() / 1024 / 1024),
      uptimeSec: Math.round(os.uptime()),
    };
    return { content: [{ type: 'text', text: JSON.stringify(info, null, 2) }] };
  }
  if (name === 'get_current_time') {
    const now = new Date();
    let formatted = now.toISOString();
    if (args.timeZone) {
      try {
        formatted = new Intl.DateTimeFormat('en-IN', {
          dateStyle: 'full',
          timeStyle: 'long',
          timeZone: args.timeZone,
        }).format(now);
      } catch {
        formatted = now.toISOString();
      }
    }
    return { content: [{ type: 'text', text: formatted }] };
  }
  if (name === 'word_count') {
    const txt = String(args.text || '');
    const words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
    const lines = txt ? txt.split(/\r?\n/).length : 0;
    return {
      content: [{ type: 'text', text: JSON.stringify({ words, lines, characters: txt.length }) }],
    };
  }
  throw new Error(`Unknown MCP tool: ${name}`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;

  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'system-info-mcp', version: '1.0.0' },
      },
    });
  } else if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  } else if (method === 'tools/call') {
    try {
      const result = handleCallTool(params?.name, params?.arguments || {});
      send({ jsonrpc: '2.0', id, result });
    } catch (err) {
      send({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
    }
  } else if (id !== undefined) {
    send({ jsonrpc: '2.0', id, result: {} });
  }
});
