"use client";

import React, { useState } from "react";

function hl(code: string) {
  const re =
    /(#[^\n]*|\/\/[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:def|return|if|else|or|and|not|const|let|import|from|await|async|function|None|True|False|in|for)\b|\b\d+\b)/g;
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const tok = m[0];
    const cls =
      tok[0] === "#" || tok.startsWith("//")
        ? "text-[#7d776f] italic"
        : /^["']/.test(tok)
        ? "text-[#AFD19F]"
        : /^\d/.test(tok)
        ? "text-[#EDB57E]"
        : "text-[#C6B8F4]";
    out.push(
      <span key={k++} className={cls}>
        {tok}
      </span>
    );
    last = m.index + tok.length;
  }
  out.push(code.slice(last));
  return out;
}

function CodeBlock({ raw }: { raw: string }) {
  const nl = raw.indexOf("\n");
  const lang = nl >= 0 ? raw.slice(0, nl).trim() : "";
  const code = (nl >= 0 ? raw.slice(nl + 1) : raw).replace(/\n$/, "");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <div className="mf-code rounded-xl border border-line bg-black/30 overflow-hidden">
      <div className="flex items-center justify-between px-3 h-8 border-b border-line text-[11px] text-faint font-mono">
        <span>{lang || "text"}</span>
        <button
          type="button"
          className="hover:text-ink transition-colors"
          aria-label="Copy code"
          onClick={async () => {
            setFailed(false);
            try {
              await navigator.clipboard.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            } catch { setFailed(true); }
          }}
        >
          <span role="status">{failed ? "Copy unavailable" : copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre tabIndex={0} aria-label="Code block" className="scroll px-4 py-3 text-[12.5px] leading-[1.65] font-mono overflow-x-auto text-[#ECE5DB]">
        <code>{hl(code)}</code>
      </pre>
    </div>
  );
}

function inline(s: string) {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g).map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4)
      return (
        <strong key={i} className="font-medium text-ink">
          {p.slice(2, -2)}
        </strong>
      );
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
      return (
        <code key={i} className="ic">
          {p.slice(1, -1)}
        </code>
      );
    if (p.startsWith("*") && p.endsWith("*") && p.length > 2)
      return (
        <em key={i} className="text-ink not-italic font-serif italic text-[1.08em]">
          {p.slice(1, -1)}
        </em>
      );
    return p;
  });
}

function Blocks({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let list: { ordered: boolean; items: React.ReactNode[] } | null = null;

  const flush = () => {
    if (!list) return;
    out.push(
      list.ordered ? (
        <ol key={"l" + out.length} className="list-decimal pl-5 space-y-1 marker:text-faint">
          {list.items}
        </ol>
      ) : (
        <ul key={"l" + out.length} className="space-y-1.5">
          {list.items}
        </ul>
      )
    );
    list = null;
  };

  text.split("\n").forEach((l, i) => {
    const t = l.trim();
    let m: RegExpMatchArray | null;
    if (!t) return flush();
    if ((m = t.match(/^[-] (.*)/))) {
      if (!list || list.ordered) {
        flush();
        list = { ordered: false, items: [] };
      }
      list.items.push(
        <li key={i} className="flex gap-2.5">
          <span className="mt-[9px] w-1 h-1 rounded-full bg-faint flex-none" />
          <span>{inline(m[1])}</span>
        </li>
      );
    } else if ((m = t.match(/^\d+\. (.*)/))) {
      if (!list || !list.ordered) {
        flush();
        list = { ordered: true, items: [] };
      }
      list.items.push(<li key={i}>{inline(m[1])}</li>);
    } else if ((m = t.match(/^#{1,3} (.*)/))) {
      flush();
      out.push(
        <div key={i} className="font-serif text-[21px] leading-tight text-ink pt-1">
          {inline(m[1])}
        </div>
      );
    } else {
      flush();
      out.push(<p key={i}>{inline(t)}</p>);
    }
  });
  flush();
  return <>{out}</>;
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-2.5">
      {text.split("```").map((seg, i) => (i % 2 ? <CodeBlock key={i} raw={seg} /> : <Blocks key={i} text={seg} />))}
    </div>
  );
}
