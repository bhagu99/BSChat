"use client";
// Battery level of the device that runs BSChat, read from the server every
// half minute. Shows nothing where the device reports no battery.
import { useEffect, useState } from "react";
import { api, type SystemInfo } from "../lib/api";
import { IconBattery } from "./Icons";

export function describeBattery(s: SystemInfo): { label: string; detail: string; charging: boolean; low: boolean } | null {
  if (s.battery_percent === null) return null;
  const status = (s.battery_status ?? "").toLowerCase();
  const charging = status === "charging";
  const low = s.battery_percent <= 15 && !charging;
  let label = "Not charging";
  if (charging) label = "Charging";
  else if (status === "full") label = "Full";
  // Plugged in but the battery is still draining: the supply gives less than the device uses.
  // Plugged in but the battery is still draining: the supply gives less than the device uses.
  const weak = !charging && status !== "full" && s.external_power === true;
  if (weak) label = "Plugged in, draining";
  const detail = weak ? "Plugged in, but the supply gives less than the device is using" : label;
  return { label, detail, charging, low };
}

export default function Battery() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.system().then((s) => alive && setInfo(s)).catch(() => {});
    load();
    const timer = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  const b = info && describeBattery(info);
  if (!info || !b) return null;
  return (
    <span role="img" aria-label={`Battery ${info.battery_percent}%, ${b.detail.toLowerCase()}`} title={b.detail} className={`flex shrink-0 items-center gap-1 px-1 text-sm tabular-nums ${b.low ? "text-red-600" : "text-muted"}`}>
      <IconBattery level={info.battery_percent ?? 0} bolt={b.charging} />
      <span className="leading-tight">
        {info.battery_percent}%
        <span className="block whitespace-nowrap text-[10px] leading-none">{b.label}</span>
      </span>
    </span>
  );
}
