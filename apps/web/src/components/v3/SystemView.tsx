"use client";

import React, { useEffect, useState } from "react";
import axios from "axios";
import { cx, Icon, ICONS } from "./Icons";
import { Btn, Card, SectionLabel, ViewHeader } from "./Primitives";
import { INITIAL_DEVICES, MeshDevice } from "./types";

const seed = (v: number, n = 40) => Array.from({ length: n }, () => v + (Math.random() - 0.5) * 6);
const step = (arr: number[], lo: number, hi: number, j = 7) => [
  ...arr.slice(1),
  Math.max(lo, Math.min(hi, arr[arr.length - 1] + (Math.random() - 0.5) * j)),
];

function Spark({ data, color, h = 44, w = 200, max = 100 }: { data: number[]; color: string; h?: number; w?: number; max?: number }) {
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, h - (v / max) * h]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const gid = "g" + color.replace("#", "");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full" style={{ height: h }}>
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w} ${h} L0 ${h}Z`} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Metric({
  label,
  value,
  sub,
  data,
  color,
  max,
}: {
  label: string;
  value: string;
  sub: string;
  data: number[];
  color: string;
  max: number;
}) {
  return (
    <Card className="p-3.5 pb-0 overflow-hidden">
      <div className="flex items-center justify-between text-[11.5px] text-faint">
        {label}
        <span className="font-mono">{sub}</span>
      </div>
      <div className="text-[24px] font-light tracking-tight mt-1 tabular-nums">{value}</div>
      <div className="-mx-3.5 mt-1">
        <Spark data={data} color={color} max={max} />
      </div>
    </Card>
  );
}

const TOPO: Record<string, [number, number]> = {
  pc: [170, 95],
  phone: [52, 38],
  chrome: [288, 38],
  studio: [288, 152],
  ipad: [52, 152],
};

function Topology({ devices }: { devices: MeshDevice[] }) {
  return (
    <svg viewBox="0 0 340 190" className="w-full h-[190px]">
      {devices
        .filter((d) => d.id !== "pc")
        .map((d) => {
          const [x, y] = TOPO[d.id] || [52, 38];
          const [cx0, cy0] = TOPO.pc;
          const on = d.status === "online";
          return (
            <line
              key={d.id}
              x1={cx0}
              y1={cy0}
              x2={x}
              y2={y}
              stroke={on ? "var(--accent)" : "rgba(255,255,255,.15)"}
              strokeOpacity={on ? 0.7 : 1}
              strokeWidth="1.2"
              className={on ? "flow" : ""}
              strokeDasharray={on ? undefined : "2 5"}
            />
          );
        })}
      {devices.map((d) => {
        const [x, y] = TOPO[d.id] || [52, 38];
        const host = d.id === "pc";
        const on = d.status !== "offline";
        const r = host ? 24 : 18;
        return (
          <g key={d.id} opacity={on ? 1 : 0.45}>
            {host && <circle cx={x} cy={y} r={r + 8} fill="var(--accent)" opacity=".08" />}
            <circle
              cx={x}
              cy={y}
              r={r}
              fill="#211e22"
              stroke={host ? "var(--accent)" : "rgba(255,255,255,.14)"}
              strokeWidth="1"
            />
            <svg
              x={x - (host ? 10 : 8)}
              y={y - (host ? 10 : 8)}
              width={host ? 20 : 16}
              height={host ? 20 : 16}
              viewBox="0 0 24 24"
              fill="none"
              stroke={host ? "#F2A65A" : "#CFC9C0"}
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              dangerouslySetInnerHTML={{ __html: ICONS[d.icon] || ICONS.monitor }}
            />
            <text x={x} y={y + r + 13} textAnchor="middle" fontSize="10" fill="#A29D95" fontFamily="Geist">
              {d.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function SystemView({ toast }: { toast: (msg: string) => void }) {
  const [d, setD] = useState(() => ({
    cpu: seed(23),
    ram: seed(35, 40).map((v) => 35 + (v - 35) * 0.25),
    gpu: seed(18),
    net: seed(12),
  }));
  const [tps, setTps] = useState(42);
  const [devices, setDevices] = useState<MeshDevice[]>(INITIAL_DEVICES);
  const [procs, setProcs] = useState([
    { name: "ollama.exe", cpu: 3.8, mem: "5.6 GB", guard: true },
    { name: "chrome.exe", cpu: 4.1, mem: "1.8 GB", guard: false },
    { name: "Code.exe", cpu: 6.2, mem: "1.4 GB", guard: false },
    { name: "python.exe", cpu: 2.4, mem: "612 MB", guard: true },
    { name: "electron.exe", cpu: 1.5, mem: "420 MB", guard: true },
    { name: "Spotify.exe", cpu: 0.9, mem: "310 MB", guard: false },
  ]);

  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const res = await axios.get("http://localhost:8000/api/devices/system/stats", { timeout: 900 });
        if (res.data?.cpu_percent !== undefined) {
          setD((p) => ({
            cpu: [...p.cpu.slice(1), res.data.cpu_percent],
            ram: [...p.ram.slice(1), res.data.memory_percent ?? p.ram[p.ram.length - 1]],
            gpu: step(p.gpu, 6, 60, 10),
            net: step(p.net, 2, 40, 8),
          }));
          return;
        }
      } catch {
        // Fallback to smooth local telemetry simulation when backend is offline
      }
      setD((p) => ({
        cpu: step(p.cpu, 8, 68, 9),
        ram: step(p.ram, 33, 38, 1.2),
        gpu: step(p.gpu, 6, 60, 10),
        net: step(p.net, 2, 40, 8),
      }));
      setTps((t) => Math.round(Math.max(36, Math.min(48, t + (Math.random() - 0.5) * 4))));
    }, 1500);
    return () => clearInterval(id);
  }, []);

  const last = (a: number[]) => a[a.length - 1];
  const online = devices.filter((x) => x.status === "online").length;

  const pipeline = [
    { icon: "sparkle", name: "Language model", detail: "qwen2.5:7b · Ollama", stat: `${tps} tok/s` },
    { icon: "mic", name: "Wake word", detail: "“Hey OVI” · openWakeWord · 0.60", stat: "armed" },
    { icon: "activity", name: "Speech to text", detail: "Faster-Whisper · local", stat: "180 ms" },
    { icon: "volume", name: "Text to speech", detail: "Edge-TTS · SoniaNeural", stat: "90 ms" },
    { icon: "db", name: "Memory store", detail: "SQLite + ChromaDB", stat: "synced" },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      <ViewHeader title="System & Mesh" sub="Windows 11 · Local Sentinel Host">
        <Btn onClick={() => toast("Pairing code 482 913 — enter it in OVI Mobile")}>
          <Icon n="plus" s={14} />
          Pair device
        </Btn>
      </ViewHeader>

      <div className="scroll flex-1 overflow-y-auto p-5 space-y-5 min-h-0">
        <div className="grid grid-cols-4 gap-3">
          <Metric label="CPU" value={`${Math.round(last(d.cpu))}%`} sub="Host load" data={d.cpu} color="#F2A65A" max={100} />
          <Metric
            label="Memory"
            value={`${((last(d.ram) / 100) * 16).toFixed(1)} GB`}
            sub={`${Math.round(last(d.ram))}% used`}
            data={d.ram}
            color="#8FB9E3"
            max={100}
          />
          <Metric label="GPU" value={`${Math.round(last(d.gpu))}%`} sub="Local inference" data={d.gpu} color="#C2B5F7" max={100} />
          <Metric
            label="Mesh traffic"
            value={`${last(d.net).toFixed(1)} KB/s`}
            sub="LAN only"
            data={d.net}
            color="#94C4A2"
            max={50}
          />
        </div>

        <div className="grid grid-cols-[1fr_1.05fr] gap-5">
          <div className="space-y-5">
            <div>
              <SectionLabel>On-device AI pipeline</SectionLabel>
              <Card className="divide-y divide-[var(--line)]">
                {pipeline.map((p) => (
                  <div key={p.name} className="flex items-center gap-3 px-3.5 py-2.5">
                    <div className="w-7 h-7 rounded-lg grid place-items-center bg-white/5 text-muted">
                      <Icon n={p.icon} s={14} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px]">{p.name}</div>
                      <div className="text-[11.5px] text-faint truncate">{p.detail}</div>
                    </div>
                    <span className="text-[11.5px] font-mono text-sage inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-sage" />
                      {p.stat}
                    </span>
                  </div>
                ))}
              </Card>
            </div>

            <div>
              <SectionLabel>Top processes</SectionLabel>
              <Card className="divide-y divide-[var(--line)] text-[12.5px]">
                {procs.map((p) => (
                  <div key={p.name} className="group flex items-center gap-3 px-3.5 h-9">
                    <span className="flex-1 font-mono text-[12px] truncate">{p.name}</span>
                    <span className="w-14 text-right text-faint tabular-nums">{p.cpu}%</span>
                    <span className="w-16 text-right text-muted tabular-nums">{p.mem}</span>
                    <span className="w-14 text-right">
                      {p.guard ? (
                        <span className="text-[11px] text-faint inline-flex items-center gap-1">
                          <Icon n="shield" s={11} />
                          OVI
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setProcs((ps) => ps.filter((x) => x.name !== p.name));
                            toast(`Ended ${p.name}`);
                          }}
                          className="opacity-0 group-hover:opacity-100 text-[11.5px] text-rose hover:underline"
                        >
                          End
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </Card>
            </div>
          </div>

          <div>
            <SectionLabel right={<span className="text-[11.5px] text-faint">{online} of {devices.length - 1} peers online</span>}>
              Device mesh
            </SectionLabel>
            <Card className="p-2 mb-3">
              <Topology devices={devices} />
            </Card>
            <div className="space-y-1.5">
              {devices.map((dev) => (
                <div key={dev.id} className="group flex items-center gap-3 px-3 py-2.5 rounded-xl border border-line bg-surface">
                  <div
                    className={cx(
                      "w-8 h-8 rounded-lg grid place-items-center",
                      dev.status === "host" ? "bg-accentsoft text-accent" : "bg-white/5 text-muted"
                    )}
                  >
                    <Icon n={dev.icon} s={15} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] flex items-center gap-2">
                      {dev.name}
                      <span className="text-[11px] text-faint">{dev.role}</span>
                    </div>
                    <div className="text-[11.5px] text-faint truncate">{dev.detail}</div>
                  </div>
                  {dev.status === "host" ? (
                    <span className="text-[11px] text-accent">Host</span>
                  ) : dev.status === "online" ? (
                    <>
                      <span className="text-[11px] font-mono text-sage group-hover:hidden">{dev.lat} ms</span>
                      <div className="hidden group-hover:flex gap-1">
                        <button
                          type="button"
                          className="h-6 px-2 rounded-md text-[11px] text-muted hover:text-ink hover:bg-white/5"
                          onClick={() => toast(`${dev.name} replied in ${(dev.lat || 5) + Math.round(Math.random() * 3)} ms`)}
                        >
                          Ping
                        </button>
                        <button
                          type="button"
                          className="h-6 px-2 rounded-md text-[11px] text-muted hover:text-ink hover:bg-white/5"
                          onClick={() => toast(`Clipboard sent to ${dev.name}`)}
                        >
                          Send clip
                        </button>
                        <button
                          type="button"
                          className="h-6 px-2 rounded-md text-[11px] text-rose hover:bg-white/5"
                          onClick={() => {
                            setDevices((ds) =>
                              ds.map((x) =>
                                x.id === dev.id ? { ...x, status: "offline", detail: "Disconnected just now" } : x
                              )
                            );
                            toast(`${dev.name} disconnected`);
                          }}
                        >
                          Drop
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="text-[11px] text-faint hover:text-ink"
                      onClick={() => {
                        setDevices((ds) =>
                          ds.map((x) =>
                            x.id === dev.id ? { ...x, status: "online", lat: 9, detail: "Reconnected · on Wi-Fi" } : x
                          )
                        );
                        toast(`${dev.name} reconnected`);
                      }}
                    >
                      Offline · Wake
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
