import { motion } from 'framer-motion';
import { useReducedMotion } from '../hooks/useReducedMotion';

const LOGOS = import.meta.glob('../assets/brand/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const logo = (id: string) => LOGOS[`../assets/brand/${id}.png`];

type CapabilityLevel = 'hook adapter' | 'JSON stream' | 'import' | 'OS-only';

interface AgentSupportItem {
  id: string;
  name: string;
  capability: CapabilityLevel;
  sourceTag: string;
  note: string;
}

const SUPPORTED_AGENTS: AgentSupportItem[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    capability: 'hook adapter',
    sourceTag: 'claude-code.hook',
    note: 'Correlates tool hooks with OS-level process and file I/O.',
  },
  {
    id: 'codex',
    name: 'Codex',
    capability: 'JSON stream',
    sourceTag: 'codex.exec-json',
    note: 'Reads structured exec JSON events alongside OS observation.',
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    capability: 'import',
    sourceTag: 'antigravity.import',
    note: 'OS-level process and network activity, plus plans and diffs you choose to import.',
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    capability: 'OS-only',
    sourceTag: 'fallback.process / fallback.net',
    note: 'Process, file, and network events observed at the OS layer.',
  },
  {
    id: 'cursor',
    name: 'Cursor',
    capability: 'OS-only',
    sourceTag: 'fallback.process / fallback.net',
    note: 'No vendor hook required; tracks authorized repo side effects.',
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    capability: 'OS-only',
    sourceTag: 'fallback.process / fallback.net',
    note: 'Observed via local process tree and file/network collectors.',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    capability: 'OS-only',
    sourceTag: 'fallback.process / fallback.net',
    note: 'Tracks local model host connections and spawned tooling.',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    capability: 'OS-only',
    sourceTag: 'fallback.process / fallback.net',
    note: 'Tracks local runtime processes and workspace activity.',
  },
];

const CAPABILITY_STYLE: Record<CapabilityLevel, { color: string; bg: string; border: string }> = {
  'hook adapter': {
    color: '#F5A35C',
    bg: 'rgba(245, 163, 92, 0.12)',
    border: 'rgba(245, 163, 92, 0.32)',
  },
  'JSON stream': {
    color: '#3DD6F5',
    bg: 'rgba(61, 214, 245, 0.12)',
    border: 'rgba(61, 214, 245, 0.32)',
  },
  import: {
    color: '#9B7BFF',
    bg: 'rgba(155, 123, 255, 0.12)',
    border: 'rgba(155, 123, 255, 0.32)',
  },
  'OS-only': {
    color: '#B7BDC9',
    bg: 'rgba(255, 255, 255, 0.04)',
    border: 'rgba(255, 255, 255, 0.12)',
  },
};

export function SupportedAgentsSection() {
  const reducedMotion = useReducedMotion();

  return (
    <section id="agents" className="section">
      <div className="container">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '20px',
            marginBottom: '36px',
          }}
        >
          <div>
            <div className="eyebrow">
              <span className="eyebrow-index">07</span>
              <span>Supported agents</span>
            </div>
            <h2 className="section-title">Honest capability levels per agent.</h2>
            <p className="section-lead">
              Adapters enrich events where a provider exposes hooks or structured streams. Everything
              else still shows up cleanly through OS-level observation.
            </p>
          </div>
          <div
            className="mono"
            style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '11px' }}
          >
            {(['hook adapter', 'JSON stream', 'OS-only'] as CapabilityLevel[]).map((level) => (
              <span
                key={level}
                style={{
                  padding: '3px 9px',
                  borderRadius: '999px',
                  border: `1px solid ${CAPABILITY_STYLE[level].border}`,
                  background: CAPABILITY_STYLE[level].bg,
                  color: CAPABILITY_STYLE[level].color,
                }}
              >
                {level}
              </span>
            ))}
          </div>
        </div>

        <div
          className="agents-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '12px',
          }}
        >
          {SUPPORTED_AGENTS.map((agent, idx) => {
            const st = CAPABILITY_STYLE[agent.capability];
            return (
              <motion.div
                key={agent.name}
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.4, delay: idx * 0.035, ease: [0.22, 1, 0.36, 1] }}
                className="panel"
                style={{
                  padding: '18px 20px',
                  background: '#0A0C10',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: '15px', fontWeight: 600, letterSpacing: '-0.015em', color: 'var(--text)' }}>
                    <img src={logo(agent.id)} alt="" width={26} height={26} style={{ borderRadius: 7, border: '1px solid rgba(255,255,255,.1)' }} />
                    {agent.name}
                  </span>
                  <span
                    className="mono"
                    style={{
                      fontSize: '10.5px',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      border: `1px solid ${st.border}`,
                      background: st.bg,
                      color: st.color,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {agent.capability}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5, color: 'var(--muted)' }}>
                  {agent.note}
                </p>
                <div className="mono" style={{ marginTop: 'auto', fontSize: '10.5px', color: 'var(--dim)' }}>
                  source: {agent.sourceTag}
                </div>
              </motion.div>
            );
          })}
        </div>
        <p style={{ marginTop: 18, fontSize: '11.5px', color: 'var(--dim)' }}>
          Logos are trademarks of their owners, shown only to identify each tool. No affiliation or endorsement implied.
        </p>
      </div>

      <style>{`
        @media (max-width: 960px) {
          .agents-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
        }
        @media (max-width: 580px) {
          .agents-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </section>
  );
}
