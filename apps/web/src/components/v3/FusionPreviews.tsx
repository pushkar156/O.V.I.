import { useState } from "react";
import { Icon } from "./Icons";

type Workspace = { page: "Coding" | "Voice" | "Screen" };

export function Ribbon({ bottom = false }) {
  const id = bottom ? "sapphire" : "iris";
  return <svg aria-hidden="true" className={"mf-ribbon " + id} viewBox="0 0 600 120" preserveAspectRatio="none">
    <defs><linearGradient id={id}>
      <stop stopColor="#396aff" stopOpacity="0"/><stop offset=".4" stopColor="#204eff"/>
      <stop offset=".6" stopColor="#8bd9ff"/><stop offset=".73" stopColor="#4439ff"/>
      <stop offset=".87" stopColor="#bd92ff"/><stop offset="1" stopColor="#3866ff" stopOpacity=".1"/>
    </linearGradient></defs>
    {Array.from({length: 40}, (_, i) =>
      <path key={i} d={`M0 58 C240 ${135-i*4} 254 ${-120+i*5} 382 ${48+i}
        S525 ${i*4-90} 630 ${120-i*2}`} stroke={"url(#"+id+")"} strokeOpacity=".48" strokeWidth=".8" fill="none"/>)}
  </svg>;
}

export function PreviewSidebar({ page }: Workspace) {
  if (page === "Voice") return <>
    <strong>Voice settings</strong>
    {[["msg","Language","English + Marathi"],["mic","Input","Default microphone"],["volume","Output","Speakers"]].map(([icon,label,value]) =>
      <div key={label}><h3>{label}</h3><div className="mf-item"><Icon n={icon}/>{value}</div></div>)}
    <hr/><p>Push to talk</p><p>Wake word off</p><small>Preview only · No audio access</small>
  </>;
  if (page === "Coding") return <>
    <div className="mf-item"><Icon n="folder"/>Notebook</div><h3>Example project</h3>
    <div className="mf-item"><Icon n="folder"/>src</div>
    <div className="mf-item mf-active"><Icon n="code"/>theme.ts</div>
    <p>　 editor.ts</p><p>README.md</p>
    <small>Sample files · Read-only</small>
  </>;
  return <>
    <strong>Example targets</strong><h3>Folders</h3>
    <div className="mf-item mf-active"><Icon n="folder"/>Notebook</div>
    <h3>Apps</h3><div className="mf-item"><Icon n="layout"/>Calculator</div>
    <div className="mf-item"><Icon n="msg"/>Notepad</div>
    <hr/><small>Preview only · No desktop access</small>
  </>;
}

const diff = [
  "  export const theme = {",
  "-   background: '#202124',",
  "+   background: '#101522',",
  "-   accent: '#FFFFFF',",
  "+   accent: '#A5B4FF',",
  "    text: '#EEF2FF',",
  "  }",
];

function Changes() {
  const [issues, showIssues] = useState(false);
  return <div className="mf-review">
    <div className="mf-actions">
      <button aria-pressed={!issues} onClick={() => showIssues(false)}>Changes · 1</button>
      <button aria-pressed={issues} onClick={() => showIssues(true)}>Issues</button>
    </div>
    {issues ? <p role="status">No diagnostics available for this example. No checks have run.</p> :
      <>
        <div className="mf-diff">
          <strong><Icon n="code"/>src/theme.ts <span>+2</span><b>−2</b></strong>
          <pre>{diff.map((line,i) => <code key={line} data-sign={line[0]}><span>{i+1}</span>{line}</code>)}</pre>
        </div>
        <p>Only the background and accent colors would change.</p>
      </>}
  </div>;
}

const states = ["Ready", "Listening", "Thinking", "Speaking"] as const;
function Voice() {
  const [state, choose] = useState<typeof states[number]>("Ready");
  return <div className="mf-center">
    <div className="mf-wave" data-state={state} aria-hidden="true">
      <svg viewBox="0 0 800 240">
        <defs>
          <linearGradient id="pulse"><stop stopColor="#2999ff" stopOpacity="0"/>
            <stop offset=".28" stopColor="#7fdfff"/><stop offset=".56" stopColor="#416aff"/>
            <stop offset=".72" stopColor="#d5afff"/><stop offset="1" stopColor="#7445ff" stopOpacity="0"/>
          </linearGradient>
          <radialGradient id="sphere"><stop stopColor="#071036"/>
            <stop offset=".7" stopColor="#0a1a62"/><stop offset=".94" stopColor="#183bea"/>
            <stop offset="1" stopColor="#a7deff"/></radialGradient>
          <clipPath id="orbMask"><circle cx="400" cy="120" r="112"/></clipPath>
        </defs>
        <path d="M0 122 Q80 110 120 122 T200 119 T300 120 H500 Q555 90 600 120 T700 120 T800 120"
          stroke="url(#pulse)" strokeWidth="2" fill="none"/>
        <circle cx="400" cy="120" r="112" fill="url(#sphere)" stroke="#deedff" strokeWidth="2"/>
        <g clipPath="url(#orbMask)">
          {[-16,12,39].map(n => <g key={n} transform={`rotate(${n} 400 120)`}>
            {Array.from({length:36}, (_,i) =>
              <path key={i} d={`M275 117 C338 ${-80+i*3.7} 410 ${330-i*2} 525 ${65+i*1.2}`}
                fill="none" stroke="url(#pulse)" strokeWidth={i===0 ? 2 : 1.1} strokeOpacity=".7"/>)}
          </g>)}
        </g>
      </svg>
    </div>
    <h2>{state}</h2>
    <p>Microphone off · State preview</p>
    <p>{state === "Ready" ? "Choose a state to preview the voice interface." :
      state === "Speaking" ? "Review the folder in Screen Control." : "Open the Notebook project folder."}</p>
    <div className="mf-glass mf-actions">
      {states.map(s => <button key={s} aria-pressed={s === state} onClick={() => choose(s)}>{s}</button>)}
    </div>
  </div>;
}

// Deliberately presentation-only. No project, microphone or desktop APIs.
export function Preview({ page }: Workspace) {
  const [dismissed, dismiss] = useState(false);
  const coding = page === "Coding";
  return <>
    <div className="mf-heading">
      <h1>{coding ? "Review changes" : page === "Screen" ? "Screen Control" : "Voice Assistant"}</h1>
      <small>Preview only</small>
    </div>
    {page === "Voice" ? <Voice/> : dismissed ?
      <div className="mf-center"><h2>Preview closed</h2><p>No action was taken.</p>
        <button className="mf-outline" onClick={() => dismiss(false)}>Show example</button></div> :
      <>
        {coding ? <Changes/> : <div className="mf-center">
          <div className="mf-folder"><Icon n="shield" s={50}/></div>
          <h2>Open this folder?</h2>
          <code className="mf-item">D:\Projects\Notebook</code>
          <p>File Explorer would open once.<br/>OVI would have no permission to read files or capture your screen.</p>
          <small>Example request from Voice Assistant</small>
        </div>}
        <div className="mf-glass mf-tools">
          <span>{coding ? "1 sample file" : "One-time permission"}</span>
          <button className="mf-outline" onClick={() => dismiss(true)}>Cancel</button>
          <button className="mf-primary" disabled>{coding ? "Apply change" : "Open once"}</button>
        </div>
      </>}
  </>;
}
