import { useState } from 'react';
import { APK, PHONE_PAGE, DOWNLOAD_URL, EXTENSION, MAC_ARM, MAC_INTEL, MAC_SIZE, RELEASE_PAGE, REPO, SHA256, SIZE, VERSION } from '../release';

interface Way { id: string; name: string; links: [string, string][]; steps: string[]; note: string; facts: [string, string][] }
const B = ({ t }: { t: string }) => <>{t.split('**').map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x))}</>;

const WAYS: Way[] = [
  { id: 'windows', name: 'Windows', links: [['Download for Windows', DOWNLOAD_URL]],
    steps: ['Download X-RAY and open the file.', 'Windows warns you, because the installer isn’t signed yet. Choose **More info**, then **Run anyway**.', 'Choose free models or your own AI plan. No account is needed.', 'Choose the folders X-RAY may build in, and let it connect your accounts if you want. Then make your first bot, or open **Build**.'],
    note: 'X-RAY tells you at the top when there is a new version, and installs it when you say so.', facts: [['Needs', 'Windows 10 or 11, 64-bit'], ['Size', SIZE], ['SHA-256', SHA256]] },
  { id: 'mac', name: 'Mac', links: [...(MAC_ARM ? [['For Apple silicon', MAC_ARM] as [string, string]] : []), ...(MAC_INTEL ? [['For Intel', MAC_INTEL] as [string, string]] : [])],
    steps: ['Download the version for your Mac. In the Apple menu, **About This Mac** says whether it has an Apple chip or Intel.', 'Open the file and drag X-RAY to **Applications**.', 'Open it once. macOS stops it, because Apple hasn’t checked it. Close that message.', 'Go to **System Settings**, **Privacy & Security**, scroll down and choose **Open Anyway**.'],
    note: 'This is the earlier alpha.9, without the bots: the new version is only for Windows so far. The Intel version passed an automatic check on a real Mac. The Apple silicon version is built the same way, but nobody has opened it yet. Compared with Windows it has no administrator view with bytes per site, and you download updates from here.', facts: [['Needs', 'macOS 13 or later'], ['Size', MAC_SIZE]] },
  { id: 'android', name: 'Android', links: [...(APK ? [['X-RAY for Android (APK)', APK] as [string, string]] : []), ['Or open the web app', PHONE_PAGE]],
    steps: ['On your computer, open **Phone** in X-RAY’s menu and choose **Enable and pair a phone**. Switch on **Away from home too** to use it outside your Wi-Fi.', 'Install the app from here and scan the code with it. Or scan the code with your camera, and add the page to your home screen from Chrome’s menu.', 'Compare the six digits on both screens, and approve on the computer.', 'To use your bots, and to start and control builds, allow each of them for this phone on the same page.'],
    note: 'Our own app: no account, and the connection is encrypted from end to end. It was tested in a phone-sized browser, not yet on every kind of phone.', facts: [['Needs', 'Android 7 or later, X-RAY open on your computer'], ['Account', 'None']] },
  { id: 'iphone', name: 'iPhone', links: [['Open the web app', PHONE_PAGE]],
    steps: ['On your computer, open **Phone** in X-RAY’s menu, choose **Enable and pair a phone**, and switch on **Away from home too**.', 'Scan the code with the camera and open the link in Safari.', 'Compare the six digits on both screens, and approve on the computer.', 'In Safari choose **Share**, **Add to Home Screen**. X-RAY then opens like an app. Pair once more inside it with **Scan QR code**.', 'To use your bots, and to start and control builds, allow each of them for this phone on the computer.'],
    note: 'Our own web app: no account, and the connection is encrypted from end to end. Not yet tried on a real iPhone.', facts: [['Needs', 'Safari, X-RAY open on your computer'], ['Account', 'None']] },
  { id: 'chrome', name: 'Chrome, Edge', links: [['Browser extension (zip)', EXTENSION]],
    steps: ['Download the zip and unpack it: right-click it and choose **Extract All**. Keep the folder, because the browser uses it from there.', 'Open **chrome://extensions**, or **edge://extensions** in Edge.', 'Switch on **Developer mode**. In Chrome it is at the top right.', 'Choose **Load unpacked** and pick the unpacked folder.', 'In X-RAY open **Connectors**, **Browser automation**, turn on the browser and press **Pair a browser**. Click the X-RAY icon in the browser and type the code.', 'Click the icon in any tab your AI uses, and switch that tab on.'],
    note: 'It sends addresses, titles and search words of the tabs you switch on, only to X-RAY on your computer. Page text is never read.', facts: [['Works in', 'Chrome and Edge'], ['Sends to', 'Your computer only']] },
  { id: 'safari', name: 'Safari', links: [['Browser extension (zip)', EXTENSION]],
    steps: ['Download the zip. Safari may unpack it for you, which is fine.', 'In Safari’s **Settings**, open **Advanced** and turn on **Show features for web developers**.', 'Open the new **Developer** tab and turn on **Allow unsigned extensions**.', 'Choose **Add Temporary Extension** there and pick the zip or the folder.', 'Turn X-RAY on under **Extensions**, then connect it with the code from X-RAY’s **Connectors, Browser automation** page.'],
    note: 'Safari removes it after a day or when it closes, so you add it again next time. It was made for Chrome and hasn’t been tested in Safari yet.', facts: [['Needs', 'Safari 17 or later'], ['Status', 'Untested']] },
];
const mine = () => { const u = navigator.userAgent; return /Android/.test(u) ? 'android' : /iPhone|iPad/.test(u) ? 'iphone' : /Mac/.test(u) ? 'mac' : 'windows'; };

/** One place for every device: what to get and how to set it up, step by step. */
export function Get() {
  const [on, setOn] = useState(mine);
  const w = WAYS.find((x) => x.id === on)!;
  return (
    <>
      <div className="ways" role="tablist" aria-label="Your device">
        {WAYS.map((x, i) => <button key={x.id} id={`w-${x.id}`} role="tab" aria-selected={x.id === on} aria-controls="way" tabIndex={x.id === on ? 0 : -1} onClick={() => setOn(x.id)}
          onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const n = WAYS[(i + d + WAYS.length) % WAYS.length].id; setOn(n); document.getElementById(`w-${n}`)?.focus(); }}>{x.name}</button>)}
      </div>
      <div className="way" id="way" role="tabpanel" aria-labelledby={`w-${w.id}`}>
        <div>
          {w.links.map(([t, href]) => <a key={t} className="get-link" href={href}>{t}<i aria-hidden="true">{w.id === 'iphone' ? '→' : '↓'}</i></a>)}
          <p className="fine">{w.note}</p>
          <dl className="frame spec">
            <div><dt>Version</dt><dd>{VERSION}, a test release</dd></div>
            {w.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd title={v}>{v.length > 40 ? `${v.slice(0, 12)}…${v.slice(-6)}` : v}</dd></div>)}
            <div className="row"><a className="btn" href={RELEASE_PAGE}>All files</a><a className="btn" href={REPO}>Source code</a></div>
          </dl>
        </div>
        <ol className="how">{w.steps.map((s) => <li key={s}><p><B t={s} /></p></li>)}</ol>
      </div>
    </>
  );
}
