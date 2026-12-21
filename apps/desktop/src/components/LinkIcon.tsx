const paths = {
  accounts: "M16 21v-2a6 6 0 0 0-12 0v2M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 5a4 4 0 0 1 0 7m1 2q4 1 4 6",
  guide: "M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z",
  mcp: "M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v4",
  providers: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
  profiles: "M3 5h18v14H3zM3 10h18M6 7.5h1m3 0h1",
  marketplace: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17h7m-3.5-3v7",
  phone: "M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2M11 18h2",
  screen: "M2 4h20v13H2zM12 17v4m-5 0h10",
  home: "M3 11l9-8 9 8v10h-6v-6H9v6H3z",
  build: "M14 6a4 4 0 0 1 5-3.5L16.5 5 19 7.5 21.500 5A4 4 0 0 1 16 10L7 19a2 2 0 0 1-3-3l9-9",
  graph: "M6 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M18 11a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M9 21a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M8.500 6l7 2M7 8l1.500 8M11 17l5-6.500",
  steps: "M9 5h12M9 12h12M9 19h12M3.500 5h1M3.500 12h1M3.500 19h1",
  files: "M14 2H5v20h14V7zM14 2v5h5M9 13h6M9 17h6",
  network: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3q8 9 0 18M12 3q-8 9 0 18",
  usage: "M4 20V11M10 20V4M16 20v-6M22 20H2",
  pc: "M3 4h18v12H3zM8 20h8M12 16v4",
  hardware: "M3 13h4l2.500-8 4 15 2.500-7h5",
  connectors: "M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l1-1",
  schedule: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3.500 2",
  integrations: "M4 8h16v11H4zM12 4v4M9 13h.01M15 13h.01M2 12v3M22 12v3",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  collapse: "M4 4h16v16H4zM9 4v16M16 9l-3 3 3 3",
  expand: "M4 4h16v16H4zM9 4v16M13 9l3 3-3 3",
  up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6",
  qr: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4m-7 4h3m4 0v-1m0-6v1",
};
export type LinkIconName = keyof typeof paths;
export function LinkIcon({name, size = 17}: {name: LinkIconName; size?: number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}><path d={paths[name]} /></svg>;
}
