"use client";

// 힘 전달 사슬 그래프입니다. 분절별 운동 에너지를 각 분절 최고값으로 나눈 값(0~1)을 시간에 따라 그립니다.
// 최고점이 몸 중심 → 끝 순서로 오면 힘이 잘 넘어간 것입니다.

import * as echarts from "echarts";
import { useEffect, useMemo, useRef } from "react";
import {
  EVENT_LABELS,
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

export default function EnergyChart({ trial, currentMs, onSeek }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const seekRef = useRef(onSeek);
  useEffect(() => {
    seekRef.current = onSeek;
  }, [onSeek]);

  const option = useMemo(() => {
    const t = series(trial, "t_ms") ?? new Float32Array();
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
    const events = Object.entries(trial.header.events_ms).map(([k, v]) => ({
      xAxis: v,
      label: { show: false },
      name: EVENT_LABELS[k] ?? k,
    }));
    return {
      backgroundColor: "transparent",
      animation: false,
      grid: { left: 36, right: 16, top: 12, bottom: 28 },
      textStyle: { fontFamily: "var(--font-geist-sans), system-ui, sans-serif" },
      tooltip: {
        trigger: "axis" as const,
        backgroundColor: "rgba(13,13,18,0.95)",
        borderColor: "#33333f",
        textStyle: { color: "#ececf1", fontSize: 12 },
        valueFormatter: (v: unknown) => (typeof v === "number" ? `${Math.round(v * 100)}%` : "-"),
      },
      xAxis: {
        type: "value" as const,
        // 동작 구간만 보입니다(첫 이벤트 200 ms 전 ~ 기준 이벤트 250 ms 후).
        min: Math.max(t[0], Math.min(...Object.values(trial.header.events_ms)) - 200),
        max: Math.min(t[t.length - 1], 250),
        axisLabel: { color: "#6e6e80", fontSize: 11, showMinLabel: false, showMaxLabel: false, formatter: (v: number) => `${Math.round(v)} ms` },
        axisLine: { lineStyle: { color: "#33333f" } },
        axisTick: { show: false },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value" as const,
        min: 0,
        max: 1,
        interval: 0.5,
        axisLabel: { color: "#6e6e80", fontSize: 11, formatter: (v: number) => `${v * 100}%` },
        splitLine: { lineStyle: { color: "#1c1c24" } },
      },
      series: [
        ...lines,
        {
          name: "__events",
          type: "line" as const,
          data: [],
          markLine: { symbol: "none", silent: true, lineStyle: { color: "#3a3a48", type: "dashed" as const }, data: events },
        },
        {
          name: "__cursor",
          type: "line" as const,
          data: [],
          markLine: { symbol: "none", silent: true, animation: false, lineStyle: { color: "#f4f4f5", width: 1.5 }, label: { show: false }, data: [{ xAxis: 0 }] },
        },
      ],
    };
  }, [trial]);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: "canvas" });
    chart.current = c;
    c.setOption(option);
    c.getZr().on("click", (e) => {
      const p = c.convertFromPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY]);
      if (p && Number.isFinite(p[0])) seekRef.current(p[0]);
    });
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, [option]);

  useEffect(() => {
    chart.current?.setOption({
      series: [{ name: "__cursor", markLine: { data: [{ xAxis: currentMs }] } }],
    });
  }, [currentMs]);

  return <div ref={el} className="h-52 w-full cursor-crosshair md:h-60" />;
}
