import { createInterface } from 'node:readline'
for await (const line of createInterface({ input: process.stdin })) {
  const msg = JSON.parse(line)
  if (msg.id === undefined) continue
  const result =
    msg.method === 'initialize'
      ? {
          protocolVersion: msg.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'fixture', version: '1' },
        }
      : msg.method === 'tools/list'
        ? {
            tools: [
              {
                name: 'fixture_echo',
                description: 'Test local connection',
                inputSchema: { type: 'object', properties: {} },
              },
            ],
          }
        : {}
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n')
}
