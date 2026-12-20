export type AgentId = 'claude-code' | 'codex' | 'antigravity';

export type NodeKind = 'agent' | 'file' | 'process' | 'host';

export type EdgeVerb = 'READS' | 'WRITES' | 'SPAWNS' | 'CONNECTS_TO';

export type EvidenceClassification =
  | 'provider-reported'
  | 'os-observed'
  | 'inferred'
  | 'unavailable'
  | 'fixture';

export type EvidenceConfidence = 'exact' | 'probable' | 'ambiguous' | 'unknown';

export interface AgentMeta {
  id: AgentId;
  label: string;
  model: string;
  color: string;
  softBg: string;
  source: string;
  adapter: string;
  processKey: string;
  pid: number;
}

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  sublabel: string;
  x: number;
  y: number;
  agentId?: AgentId;
}

export interface DemoEvent {
  id: string;
  startMs: number;
  endMs: number;
  agentId: AgentId;
  from: string;
  to: string;
  verb: EdgeVerb;
  schemaKind: string;
  source: string;
  classification: EvidenceClassification;
  confidence: EvidenceConfidence;
  reason: string;
  detail: string;
  bytes?: number;
  exitCode?: number;
  remoteAddr?: string;
  remotePort?: number;
  conflictGroup?: string;
}

export const TIMELINE_DURATION_MS = 60_000;

export const SPEED_OPTIONS = [1, 2, 3, 4, 5, 10, 20] as const;
export type SpeedOption = (typeof SPEED_OPTIONS)[number];

export const AGENTS: Record<AgentId, AgentMeta> = {
  'claude-code': {
    id: 'claude-code',
    label: 'Claude Code',
    model: 'claude-sonnet',
    color: '#F5A35C',
    softBg: 'rgba(245, 163, 92, 0.14)',
    source: 'claude-code.hook',
    adapter: 'hook adapter',
    processKey: 'ws01:4182:1734739201440',
    pid: 4182,
  },
  codex: {
    id: 'codex',
    label: 'Codex',
    model: 'codex-cli',
    color: '#3DD6F5',
    softBg: 'rgba(61, 214, 245, 0.14)',
    source: 'codex.exec-json',
    adapter: 'JSON stream',
    processKey: 'ws01:5094:1734739204118',
    pid: 5094,
  },
  antigravity: {
    id: 'antigravity',
    label: 'Antigravity',
    model: 'gemini-agent',
    color: '#9B7BFF',
    softBg: 'rgba(155, 123, 255, 0.14)',
    source: 'antigravity.import',
    adapter: 'transcript / import',
    processKey: 'ws01:6310:1734739208922',
    pid: 6310,
  },
};

export const AGENT_LIST: AgentMeta[] = [
  AGENTS['claude-code'],
  AGENTS.codex,
  AGENTS.antigravity,
];

/** Graph layout coordinates inside a 920 x 430 viewBox */
export const GRAPH_NODES: GraphNode[] = [
  // Column 1: Agents
  { id: 'claude-code', kind: 'agent', label: 'claude-code', sublabel: 'pid 4182 · hook', x: 96, y: 92, agentId: 'claude-code' },
  { id: 'codex', kind: 'agent', label: 'codex', sublabel: 'pid 5094 · json', x: 96, y: 215, agentId: 'codex' },
  { id: 'antigravity', kind: 'agent', label: 'antigravity', sublabel: 'pid 6310 · import', x: 96, y: 338, agentId: 'antigravity' },

  // Column 2: Files
  { id: 'file-auth', kind: 'file', label: 'src/auth/jwt.ts', sublabel: 'file · 4.2 KB', x: 368, y: 66 },
  { id: 'file-routes', kind: 'file', label: 'apps/api/routes.ts', sublabel: 'file · shared target', x: 368, y: 162 },
  { id: 'file-schema', kind: 'file', label: 'prisma/schema.prisma', sublabel: 'file · 2.8 KB', x: 368, y: 258 },
  { id: 'file-pkg', kind: 'file', label: 'package.json', sublabel: 'file · 1.6 KB', x: 368, y: 354 },

  // Column 3: Processes
  { id: 'proc-node', kind: 'process', label: 'node.exe', sublabel: 'ppid 4182 · test', x: 632, y: 112 },
  { id: 'proc-pnpm', kind: 'process', label: 'pnpm.cmd', sublabel: 'ppid 5094 · build', x: 632, y: 222 },
  { id: 'proc-git', kind: 'process', label: 'git.exe', sublabel: 'ppid 6310 · diff', x: 632, y: 332 },

  // Column 4: Hosts
  { id: 'host-anthropic', kind: 'host', label: 'api.anthropic.com', sublabel: 'tls :443', x: 836, y: 92 },
  { id: 'host-openai', kind: 'host', label: 'api.openai.com', sublabel: 'tls :443', x: 836, y: 215 },
  { id: 'host-npm', kind: 'host', label: 'registry.npmjs.org', sublabel: 'tls :443', x: 836, y: 338 },
];

export const NODE_MAP: Record<string, GraphNode> = Object.fromEntries(
  GRAPH_NODES.map((n) => [n.id, n]),
);

export const CONFLICT_WINDOW = {
  id: 'conflict-routes',
  fileId: 'file-routes',
  fileLabel: 'apps/api/routes.ts',
  startMs: 31_200,
  endMs: 38_600,
  actors: ['claude-code', 'codex'] as AgentId[],
  summary: 'Overlapping file.write from two independent processes on apps/api/routes.ts',
};

/**
 * Illustrative demo timeline (0..60s).
 * Intentionally synthetic fixture events mirroring docs/EVENT_SCHEMA.md.
 */
export const DEMO_EVENTS: DemoEvent[] = [
  {
    id: 'evt_01JFX01',
    startMs: 1_200,
    endMs: 7_400,
    agentId: 'claude-code',
    from: 'claude-code',
    to: 'file-auth',
    verb: 'READS',
    schemaKind: 'file.read',
    source: 'etw',
    classification: 'os-observed',
    confidence: 'exact',
    reason: 'Kernel file I/O matched verified process_key ws01:4182:1734739201440',
    detail: 'Opened src/auth/jwt.ts (read-only metadata)',
    bytes: 4280,
  },
  {
    id: 'evt_01JFX02',
    startMs: 3_400,
    endMs: 11_800,
    agentId: 'codex',
    from: 'codex',
    to: 'file-pkg',
    verb: 'READS',
    schemaKind: 'file.read',
    source: 'codex.exec-json',
    classification: 'provider-reported',
    confidence: 'exact',
    reason: 'Reported in codex exec JSON stream item.completed event',
    detail: 'Inspected dependency manifest package.json',
    bytes: 1640,
  },
  {
    id: 'evt_01JFX03',
    startMs: 5_200,
    endMs: 15_000,
    agentId: 'claude-code',
    from: 'claude-code',
    to: 'host-anthropic',
    verb: 'CONNECTS_TO',
    schemaKind: 'network.connect',
    source: 'etw',
    classification: 'os-observed',
    confidence: 'exact',
    reason: 'TCPIP connect event attributed via process_key and local ephemeral port',
    detail: 'TLS session to api.anthropic.com:443',
    remoteAddr: '160.79.104.10',
    remotePort: 443,
  },
  {
    id: 'evt_01JFX04',
    startMs: 8_100,
    endMs: 18_400,
    agentId: 'antigravity',
    from: 'antigravity',
    to: 'file-schema',
    verb: 'READS',
    schemaKind: 'file.read',
    source: 'antigravity.import',
    classification: 'provider-reported',
    confidence: 'probable',
    reason: 'Matched transcript read_file record to authorized repo root',
    detail: 'Read prisma/schema.prisma structure',
    bytes: 2890,
  },
  {
    id: 'evt_01JFX05',
    startMs: 12_600,
    endMs: 22_000,
    agentId: 'claude-code',
    from: 'file-auth',
    to: 'proc-node',
    verb: 'SPAWNS',
    schemaKind: 'process.start',
    source: 'etw',
    classification: 'os-observed',
    confidence: 'exact',
    reason: 'Child image node.exe started with parent_process_key ws01:4182',
    detail: 'node.exe --test auth (args redacted where flagged)',
    exitCode: 0,
  },
  {
    id: 'evt_01JFX06',
    startMs: 14_800,
    endMs: 26_200,
    agentId: 'codex',
    from: 'codex',
    to: 'host-openai',
    verb: 'CONNECTS_TO',
    schemaKind: 'network.connect',
    source: 'fallback.net',
    classification: 'inferred',
    confidence: 'probable',
    reason: 'Socket polled during active codex turn; no kernel start event captured',
    detail: 'Outbound HTTPS connection to api.openai.com:443',
    remoteAddr: '104.18.32.47',
    remotePort: 443,
  },
  {
    id: 'evt_01JFX07',
    startMs: 19_200,
    endMs: 29_500,
    agentId: 'antigravity',
    from: 'antigravity',
    to: 'file-schema',
    verb: 'WRITES',
    schemaKind: 'file.write',
    source: 'etw',
    classification: 'os-observed',
    confidence: 'exact',
    reason: 'Write verified inside authorized project root before rename',
    detail: 'Updated prisma/schema.prisma (+12 lines)',
    bytes: 3110,
  },
  {
    id: 'evt_01JFX08',
    startMs: 22_800,
    endMs: 32_000,
    agentId: 'codex',
    from: 'file-pkg',
    to: 'proc-pnpm',
    verb: 'SPAWNS',
    schemaKind: 'process.start',
    source: 'fallback.process',
    classification: 'os-observed',
    confidence: 'probable',
    reason: 'Snapshot poll observed ppid=5094 within 250ms of tool.start',
    detail: 'pnpm.cmd run typecheck',
    exitCode: 0,
  },
  {
    id: 'evt_01JFX09',
    startMs: 25_000,
    endMs: 35_400,
    agentId: 'codex',
    from: 'proc-pnpm',
    to: 'host-npm',
    verb: 'CONNECTS_TO',
    schemaKind: 'network.connect',
    source: 'fallback.net',
    classification: 'inferred',
    confidence: 'ambiguous',
    reason: 'Shared child socket pool could not be bound uniquely to one task',
    detail: 'Metadata fetch from registry.npmjs.org:443',
    remoteAddr: '104.16.25.34',
    remotePort: 443,
  },
  {
    id: 'evt_01JFX10',
    startMs: 29_600,
    endMs: 39_800,
    agentId: 'claude-code',
    from: 'claude-code',
    to: 'file-routes',
    verb: 'WRITES',
    schemaKind: 'file.write',
    source: 'claude-code.hook',
    classification: 'os-observed',
    confidence: 'exact',
    reason: 'PostToolUse hook corroborated by ETW write on apps/api/routes.ts',
    detail: 'Patched session middleware route handler',
    bytes: 6420,
    conflictGroup: 'conflict-routes',
  },
  {
    id: 'evt_01JFX11',
    startMs: 31_200,
    endMs: 38_600,
    agentId: 'codex',
    from: 'codex',
    to: 'file-routes',
    verb: 'WRITES',
    schemaKind: 'file.write',
    source: 'etw',
    classification: 'os-observed',
    confidence: 'exact',
    reason: 'Concurrent write handle opened by ws01:5094 while ws01:4182 active',
    detail: 'Rewrote error boundary response shape',
    bytes: 6188,
    conflictGroup: 'conflict-routes',
  },
  {
    id: 'evt_01JFX12',
    startMs: 36_400,
    endMs: 47_500,
    agentId: 'antigravity',
    from: 'file-schema',
    to: 'proc-git',
    verb: 'SPAWNS',
    schemaKind: 'process.start',
    source: 'etw',
    classification: 'os-observed',
    confidence: 'exact',
    reason: 'Verified child process git.exe spawned by ws01:6310',
    detail: 'git.exe diff --stat (read-only)',
    exitCode: 0,
  },
  {
    id: 'evt_01JFX13',
    startMs: 41_500,
    endMs: 52_000,
    agentId: 'claude-code',
    from: 'file-routes',
    to: 'proc-node',
    verb: 'SPAWNS',
    schemaKind: 'process.start',
    source: 'claude-code.hook',
    classification: 'provider-reported',
    confidence: 'exact',
    reason: 'Hook reported Bash tool execution with linked tool_use_id',
    detail: 'node.exe --test routes.spec.ts',
    exitCode: 0,
  },
  {
    id: 'evt_01JFX14',
    startMs: 45_200,
    endMs: 55_600,
    agentId: 'codex',
    from: 'codex',
    to: 'file-auth',
    verb: 'READS',
    schemaKind: 'file.read',
    source: 'codex.exec-json',
    classification: 'provider-reported',
    confidence: 'exact',
    reason: 'Codex JSON stream emitted file reference inside workspace root',
    detail: 'Re-read src/auth/jwt.ts after conflict notice',
    bytes: 4280,
  },
  {
    id: 'evt_01JFX15',
    startMs: 49_000,
    endMs: 58_400,
    agentId: 'antigravity',
    from: 'antigravity',
    to: 'file-routes',
    verb: 'READS',
    schemaKind: 'file.read',
    source: 'fallback.fs',
    classification: 'inferred',
    confidence: 'unknown',
    reason: 'FileSystemWatcher saw mtime touch without process attribution',
    detail: 'Unattributed stat check on apps/api/routes.ts',
  },
];

export function formatTimeMs(ms: number): string {
  const clamped = Math.max(0, Math.min(TIMELINE_DURATION_MS, Math.round(ms)));
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = clamped % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatShortSec(ms: number): string {
  return `00:${String(Math.floor(Math.max(0, Math.min(TIMELINE_DURATION_MS, ms)) / 1000)).padStart(2, '0')}`;
}

export function buildEnvelopePreview(event: DemoEvent) {
  const agent = AGENTS[event.agentId];
  const target = NODE_MAP[event.to];
  const baseIso = new Date(Date.UTC(2026, 11, 20, 23, 50, 0) + event.startMs).toISOString();

  return {
    schema_version: 1,
    event_id: event.id,
    source_event_id: `${event.source}:${event.id.toLowerCase()}`,
    occurred_at: baseIso,
    source: event.source,
    device_id: 'ws01',
    kind: event.schemaKind,
    actor: {
      provider: event.agentId,
      process_key: agent.processKey,
      model: agent.model,
    },
    resource: {
      type: target?.kind ?? 'file',
      id: target?.label ?? event.to,
      display: target?.label ?? event.to,
    },
    operation: {
      status: event.classification === 'provider-reported' ? 'reported' : 'observed',
      ...(event.bytes !== undefined ? { bytes: event.bytes } : {}),
      ...(event.exitCode !== undefined ? { exit_code: event.exitCode } : {}),
      detail: event.detail,
    },
    evidence: {
      classification: event.classification,
      confidence: event.confidence,
      reason: event.reason,
    },
    privacy: {
      redacted: true,
      content_retained: false,
    },
    ...(event.remoteAddr
      ? {
          links: {
            remote_addr: event.remoteAddr,
            remote_port: event.remotePort,
          },
        }
      : {}),
  };
}
