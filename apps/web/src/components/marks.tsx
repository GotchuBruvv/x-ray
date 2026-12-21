/** Square frame, a cross, and the hollow centre where the lines meet: the thing being looked at. */
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
      <path d="M1 2h4v2h-4zM19 2h4v2h-4zM1 4h6v2h-6zM17 4h6v2h-6zM3 6h18v2h-18zM5 8h14v2h-14zM5 10h2v2h-2zM9 10h6v2h-6zM17 10h2v2h-2zM5 12h2v2h-2zM9 12h6v2h-6zM17 12h2v2h-2zM5 14h14v2h-14zM3 16h18v2h-18zM1 18h6v2h-6zM17 18h6v2h-6zM1 20h4v2h-4zM19 20h4v2h-4z" />
    </svg>
  );
}

const LETTERS = [
  'M0 0H96L175 78L254 0H350L223 115L350 230H254L175 152L96 230H0L127 115Z',
  'M402 88H522L494 142H374Z',
  'M550 0H800A72 72 0 0 1 800 144H790L880 230H790L706 144H612V230H550ZM612 52V92H796A20 20 0 0 0 796 52Z',
  'M905 230L1050 0H1120L1265 230H1188L1155 176H1015L982 230ZM1046 126H1124L1085 62Z',
  'M1262 0H1350L1431 88L1512 0H1600L1462 148V230H1400V148Z',
].join('');

/** The scan window turns the solid letters into their outline. `scan` is set by the hero as a 0..1600 x position. */
export function Wordmark({ scanRef }: { scanRef: React.RefObject<SVGSVGElement | null> }) {
  return (
    <svg ref={scanRef} className="wordmark" viewBox="0 0 1600 230" aria-hidden="true">
      <defs>
        <clipPath id="wm-in"><rect data-scan x="900" y="-5" width="224" height="240" /></clipPath>
        <mask id="wm-out" maskUnits="userSpaceOnUse" x="0" y="-5" width="1600" height="240">
          <rect x="0" y="-5" width="1600" height="240" fill="#fff" />
          <rect data-scan x="900" y="-5" width="224" height="240" fill="#000" />
        </mask>
        <pattern id="wm-hatch" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="currentColor" /></pattern>
      </defs>
      <path d={LETTERS} fill="currentColor" fillRule="evenodd" mask="url(#wm-out)" />
      <g clipPath="url(#wm-in)">
        <path d={LETTERS} fill="url(#wm-hatch)" fillRule="evenodd" stroke="currentColor" strokeWidth="2" />
      </g>
    </svg>
  );
}
