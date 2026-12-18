"use client";

// 힘 전달 사슬 그래프: 부위별 운동 에너지를 각 정점 대비 비율(0~1)로 시간에 따라 표시함

import * as echarts from "echarts";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  EVENT_LABELS,
  EVENT_SHORT_LABELS,
  SEGMENT_LABELS,
  chainSegments,
  series,
  type Trial,
} from "@/lib/trial";

export const CHAIN_COLORS = ["#8b5cf6", "#c026d3", "#ec4899", "#f97316", "#facc15"];

type Props = {
  trial: Trial;
  currentMs: number;
  onSeek: (tMs: number) => void;
};

type TooltipItem = {
  seriesName?: string;
  marker?: string;
  value?: unknown;
};

function formatChartMs(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded === 0) return "0 ms";
  if (rounded < 0) return `−${Math.abs(rounded)} ms`;
  return `+${rounded} ms`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export default function EnergyChart({ trial, currentMs, onSeek }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const seekRef = useRef(onSeek);
  const currentMsRef = useRef(currentMs);
  const [chartWidth, setChartWidth] = useState(720);

  useEffect(() => {
    seekRef.current = onSeek;
  }, [onSeek]);

  const option = useMemo(() => {
    const t = series(trial, "t_ms") ?? new Float32Array();
    const eventValues = Object.values(trial.header.events_ms);
    // 동작 구간 표시(첫 이벤트 200 ms 전 ~ 기준 이벤트 250 ms 후)
    const tMin = Math.max(t[0] ?? 0, Math.min(...eventValues, 0) - 200);
    const tMax = Math.min(t[t.length - 1] ?? 0, 250);
    const span = tMax - tMin || 1;
    const segs = chainSegments(trial.motionType);

    const lines = segs.flatMap((seg, i) => {
      const ke = series(trial, `ke_${seg}`);
      if (!ke) return [];
      let max = 0;
      for (const v of ke) if (!Number.isNaN(v) && v > max) max = v;
      const data: [number, number | null][] = [];
      for (let f = 0; f < t.length; f++) {
        data.push([t[f], max > 0 && !Number.isNaN(ke[f]) ? ke[f] / max : null]);
      }
      return [
        {
          name: SEGMENT_LABELS[seg] ?? seg,
          type: "line" as const,
          showSymbol: false,
          smooth: true,
          lineStyle: { width: 2, color: CHAIN_COLORS[i] },
          itemStyle: { color: CHAIN_COLORS[i] },
          data,
        },
      ];
    });

    // 가까운 이벤트 라벨 겹침 방지를 위해 화면 폭 기준으로 높이를 단계별 분산 배치함
    const plotWidth = Math.max(chartWidth - 76, 200);
    const sortedEvents = Object.entries(trial.header.events_ms)
      .filter(([, v]) => v >= tMin && v <= tMax)
      .sort((a, b) => a[1] - b[1]);
    const rowLastX: number[] = [];
    const events = sortedEvents.map(([k, v]) => {
      const text = EVENT_SHORT_LABELS[k] ?? EVENT_LABELS[k] ?? k;
      const px = ((v - tMin) / span) * plotWidth;
      const estHalfWidth = Math.max(text.length * 6.5, 24);
      const isZero = Math.abs(v) < 0.5;
      let row = 0;
      while (row < rowLastX.length && px - estHalfWidth < rowLastX[row] + 8) {
        row += 1;
      }
      rowLastX[row] = px + estHalfWidth;

      const align: "left" | "center" | "right" =
        px + estHalfWidth > plotWidth + 10
          ? "right"
          : px - estHalfWidth < 0
            ? "left"
            : "center";

      return {
        xAxis: v,
        name: text,
        lineStyle: {
          color: isZero ? "#a9a9b8" : "#3a3a48",
          type: "dashed" as const,
          width: isZero ? 1.2 : 1,
        },
        label: {
          show: true,
          formatter: text,
          position: "end" as const,
          distance: 6 + row * 16,
          align,
          color: isZero ? "#ececf1" : "#a9a9b8",
          fontSize: 10,
          fontWeight: isZero ? 500 : 400,
        },
      };
    });

    const topPadding = 26 + Math.max(rowLastX.length, 1) * 16;

    return {
      backgroundColor: "transparent",
      animation: false,
      grid: { left: 48, right: 20, top: topPadding, bottom: 42 },
      textStyle: { fontFamily: "var(--font-geist-sans), var(--font-noto-kr), system-ui, sans-serif" },
      tooltip: {
        trigger: "axis" as const,
        confine: true,
        backgroundColor: "rgba(13, 13, 18, 0.96)",
        borderColor: "#33333f",
        borderWidth: 1,
        textStyle: { color: "#ececf1", fontSize: 12 },
        axisPointer: {
          lineStyle: { color: "#6e6e80", type: "dashed" as const },
        },
        formatter: (raw: unknown) => {
          const items = (Array.isArray(raw) ? raw : [raw]) as TooltipItem[];
          const visible = items.filter((p) => p.seriesName && !p.seriesName.startsWith("__"));
          if (visible.length === 0) return "";
          const first = visible.find((p) => Array.isArray(p.value) && typeof p.value[0] === "number");
          const tVal = first && Array.isArray(first.value) ? Number(first.value[0]) : null;
          const header =
            tVal !== null
              ? `<div style="margin-bottom:6px;font-weight:600;color:#ececf1;font-variant-numeric:tabular-nums">시간 · ${formatChartMs(tVal)}</div>`
              : "";
          const rows = visible
            .map((p) => {
              const val =
                Array.isArray(p.value) && typeof p.value[1] === "number"
                  ? `${Math.round(p.value[1] * 100)}%`
                  : "-";
              const name = escapeHtml(p.seriesName ?? "");
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;line-height:1.5"><span>${p.marker ?? ""}${name}</span><span style="font-family:monospace;font-variant-numeric:tabular-nums;color:#ececf1">${val}</span></div>`;
            })
            .join("");
          return header + rows;
        },
      },
      xAxis: {
        type: "value" as const,
        min: tMin,
        max: tMax,
        name: "시간(ms)",
        nameLocation: "middle" as const,
        nameGap: 24,
        nameTextStyle: { color: "#a9a9b8", fontSize: 11 },
        axisLabel: {
          color: "#6e6e80",
          fontSize: 11,
          showMinLabel: false,
          showMaxLabel: false,
          formatter: (v: number) => (v < 0 ? `−${Math.abs(Math.round(v))}` : `${Math.round(v)}`),
        },
        axisLine: { lineStyle: { color: "#33333f" } },
        axisTick: { show: false },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value" as const,
        min: 0,
        max: 1,
        interval: 0.5,
        name: "정점 대비",
        nameLocation: "end" as const,
        nameGap: 10,
        nameTextStyle: {
          color: "#a9a9b8",
          fontSize: 11,
          align: "left" as const,
          padding: [0, 0, 0, -34],
        },
        axisLine: { show: false, onZero: false },
        axisLabel: { color: "#6e6e80", fontSize: 11, formatter: (v: number) => `${v * 100}%` },
        splitLine: { lineStyle: { color: "#1c1c24" } },
      },
      series: [
        ...lines,
        {
          name: "__events",
          type: "line" as const,
          data: [],
          markLine: {
            symbol: "none",
            silent: true,
            data: events,
          },
        },
        {
          name: "__cursor",
          type: "line" as const,
          data: [],
          markLine: {
            symbol: "none",
            silent: true,
            animation: false,
            lineStyle: { color: "#ececf1", width: 1.5 },
            label: { show: false },
            data: [{ xAxis: 0 }],
          },
        },
      ],
    };
  }, [trial, chartWidth]);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: "canvas" });
    chart.current = c;
    const ro = new ResizeObserver((entries) => {
      c.resize();
      const nextWidth = Math.round(entries[0]?.contentRect.width ?? el.current?.clientWidth ?? 720);
      setChartWidth((prev) => (Math.abs(prev - nextWidth) > 24 ? nextWidth : prev));
    });
    ro.observe(el.current);
    c.getZr().on("click", (e) => {
      const p = c.convertFromPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY]);
      if (p && Number.isFinite(p[0])) seekRef.current(p[0]);
    });
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
    chart.current?.setOption({
      series: [{ name: "__cursor", markLine: { data: [{ xAxis: currentMsRef.current }] } }],
    });
  }, [option]);

  useEffect(() => {
    currentMsRef.current = currentMs;
    chart.current?.setOption({
      series: [{ name: "__cursor", markLine: { data: [{ xAxis: currentMs }] } }],
    });
  }, [currentMs]);

  return <div ref={el} className="h-64 w-full cursor-crosshair md:h-72" />;
}
