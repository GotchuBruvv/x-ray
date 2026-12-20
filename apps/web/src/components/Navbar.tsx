import { Search } from 'lucide-react';
import { BrandMark, GitHubMark } from './BrandMark';

interface NavbarProps {
  onOpenPalette: () => void;
}

const NAV_LINKS = [
  { href: '#graph', label: 'Graph' },
  { href: '#recorder', label: 'Recorder' },
  { href: '#evidence', label: 'Evidence' },
  { href: '#lanes', label: 'Lanes' },
  { href: '#privacy', label: 'Privacy' },
];

export function Navbar({ onOpenPalette }: NavbarProps) {
  return (
    <header
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        height: 'var(--nav-height)',
        zIndex: 50,
        background: 'rgba(7, 8, 11, 0.72)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        borderBottom: '1px solid var(--border)',
      }}
    >
      <div
        className="container"
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <a
          href="#top"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '10px',
            color: 'var(--text)',
            fontWeight: 600,
            fontSize: '14px',
            letterSpacing: '0.08em',
          }}
        >
          <BrandMark size={20} />
          <span>X-RAY</span>
        </a>

        <nav
          aria-label="Primary"
          className="nav-links"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '24px',
          }}
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              style={{
                fontSize: '13px',
                color: 'var(--muted)',
                transition: 'color 140ms ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = '#E8EAF0')}
              onMouseLeave={(e) => (e.currentTarget.style.color = '#8A90A2')}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Open command palette"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              height: '32px',
              padding: '0 10px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              background: 'rgba(13, 15, 20, 0.8)',
              color: 'var(--muted)',
              fontSize: '12px',
              cursor: 'pointer',
              transition: 'border-color 140ms ease, color 140ms ease',
            }}
          >
            <Search size={13} aria-hidden="true" />
            <span className="cmd-label">Jump</span>
            <kbd
              className="mono"
              style={{
                fontSize: '10px',
                padding: '1px 5px',
                borderRadius: '4px',
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
                background: 'rgba(255,255,255,0.04)',
              }}
            >
              ⌘K
            </kbd>
          </button>

          <a
            href="https://github.com/GotchuBruvv/xray-ai"
            target="_blank"
            rel="noreferrer noopener"
            aria-label="X-RAY on GitHub"
            className="btn btn-secondary btn-sm"
            style={{ height: '32px', padding: '0 10px', gap: '6px', fontSize: '12px' }}
          >
            <GitHubMark size={14} />
            <span className="github-label">GitHub</span>
          </a>
        </div>
      </div>

      <style>{`
        @media (max-width: 820px) {
          .nav-links { display: none !important; }
        }
        @media (max-width: 480px) {
          .cmd-label, .github-label { display: none; }
        }
      `}</style>
    </header>
  );
}
