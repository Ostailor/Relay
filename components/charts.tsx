import { useState, useId } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CircleAlert,
  Clock3,
  Expand,
  Layers3,
} from "lucide-react";
import type { Metrics } from "@/lib/types";
import { compact, fmt, rate, uptime, Modal, Empty } from "./ui";

export function Spark({
  values,
  color,
  bars = false,
}: {
  values: number[];
  color: string;
  bars?: boolean;
}) {
  const id = useId().replaceAll(":", "");
  const rows = values.length > 1 ? values : [values[0] || 0, values[0] || 0];
  const min = Math.min(...rows),
    max = Math.max(...rows),
    span = max - min || 1;
  const path = rows
    .map(
      (n, i) =>
        (i ? "L" : "M") +
        ((i * 110) / (rows.length - 1)).toFixed(2) +
        " " +
        (36 - ((n - min) * 32) / span).toFixed(2),
    )
    .join(" ");
  return bars ? (
    <svg
      className="trend"
      viewBox="0 0 110 26"
      preserveAspectRatio="none"
      aria-hidden
    >
      {rows.map((n, i) => {
        const height = 2 + (max ? (n * 23) / max : 0);
        return (
          <rect
            key={i}
            x={(110 * i) / rows.length}
            y={26 - height}
            width={Math.max(1, 110 / rows.length - 1.7)}
            height={height}
            rx="0.8"
            fill={color}
            opacity={0.48 + height / 50}
          />
        );
      })}
    </svg>
  ) : (
    <svg
      className="spark"
      viewBox="0 0 110 46"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".36" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + " L110 46 L0 46 Z"} fill={"url(#" + id + ")"} />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="1.7"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
export function Stats({ data, hours }: { data: Metrics; hours: number }) {
  const { total: t, prior: p, points } = data;
  const period = hours >= 24 * 7 ? hours / 24 + "d" : hours + "h";
  const delta = (n: number, old: number) => (old ? (100 * (n - old)) / old : 0);
  const stats = [
    {
      name: "Total requests",
      Icon: Layers3,
      value: compact(t.requests),
      diff: delta(t.requests, p.requests),
      color: "#a583ff",
      series: points.map((v) => v.requests),
    },
    {
      name: "Error rate",
      Icon: CircleAlert,
      value: t.requests ? rate(t).toFixed(2) + "%" : "–",
      diff: delta(rate(t), rate(p)),
      color: "#ff687b",
      series: points.map(rate),
    },
    {
      name: "P95 latency",
      Icon: Clock3,
      value: t.requests ? fmt(Math.round(t.p95)) : "–",
      diff: delta(t.p95, p.p95),
      color: "#fbb659",
      series: points.map((v) => v.p95),
    },
    {
      name: "Uptime",
      Icon: Activity,
      value: t.requests ? uptime(t).toFixed(2) + "%" : "–",
      diff: p.requests && t.requests ? uptime(t) - uptime(p) : 0,
      color: "#42d7a2",
      series: points.map(uptime),
    },
  ];
  return (
    <div className="stats">
      {stats.map(({ name, Icon, value, diff, color, series }, i) => {
        const good = i === 0 || i === 3 ? diff >= 0 : diff <= 0;
        const samples = series.filter(
          (_, index) => i === 0 || points[index].requests > 0,
        );
        const values =
          samples.length > 60 ? samples.filter((_, j) => j % 3 === 2) : samples;
        const comparable =
          p.requests > 0 &&
          (i === 0 || (t.requests > 0 && (i !== 1 || p.errors > 0)));
        return (
          <div className="panel stat" key={name}>
            <div className="stat-name">
              <Icon size={17} color={color} />
              {name}
            </div>
            <div className="stat-value">
              {value}
              {i === 2 && t.requests > 0 && <span>ms</span>}
            </div>
            {t.requests > 0 && <Spark values={values} color={color} />}
            <div className="change">
              {comparable ? (
                <>
                  <strong className={good ? "green" : "red"}>
                    {diff >= 0 ? <ArrowUpRight /> : <ArrowDownRight />}
                    {Math.abs(diff).toFixed(i === 3 ? 2 : 1)}
                    {i === 3 ? " pp" : "%"}
                  </strong>{" "}
                  vs prev. {period}
                </>
              ) : (
                <>{p.requests ? "No comparison" : "No prior requests"}</>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
const series = {
  volume: [
    ["requests", "Requests", "#a383ff"],
    ["prev", "Previous period", "#737186"],
  ],
  latency: [
    ["p50", "P50", "#4edbc3"],
    ["p95", "P95", "#a383ff"],
    ["p99", "P99", "#ffb45a"],
  ],
  errors: [
    ["errors", "Errors", "#ff667b"],
    ["prev", "Previous period", "#777686"],
  ],
} as const;
export function Chart({
  data,
  kind,
  hours,
}: {
  data: Metrics;
  kind: keyof typeof series;
  hours: number;
}) {
  const [large, setLarge] = useState(false),
    [hidden, hide] = useState<string[]>([]);
  const title = {
    volume: "Request volume",
    latency: "Response time",
    errors: "Error volume",
  }[kind];
  const isLatency = kind === "latency";
  const id = useId().replaceAll(":", "");
  const rows = data.points.map((v, i) => ({
    ...v,
    index: i,
    // Empty buckets have no sample percentile. Show gaps instead of zero-duration requests.
    p50: v.requests ? v.p50 : null,
    p95: v.requests ? v.p95 : null,
    p99: v.requests ? v.p99 : null,
    prev: data.previous[i]?.[kind === "errors" ? "errors" : "requests"] || 0,
  }));
  const hasData = isLatency
    ? data.total.requests > 0
    : kind === "errors"
      ? data.total.errors + data.prior.errors > 0
      : data.total.requests + data.prior.requests > 0;
  const sparse = isLatency && rows.some((row) => !row.requests);
  const steps = hours === 24 ? 6 : hours === 6 ? 6 : hours === 168 ? 7 : 5;
  const labels = Array.from({ length: steps + 1 }, (_, i) =>
    Math.min(rows.length - 1, Math.round((i * rows.length) / steps)),
  );
  const timeLabel = (i: number, detail = false) => {
    const date = new Date(rows[i]?.time ?? 0);
    if (!detail && i === rows.length - 1) return "Now";
    return date.toLocaleString("en-US", {
      ...(hours > 24 || detail ? { month: "short", day: "numeric" } : {}),
      ...(hours <= 24 || detail
        ? { hourCycle: "h23", hour: "2-digit", minute: "2-digit" }
        : {}),
    });
  };
  const legend = (
    <div className="legend">
      {series[kind].map(([key, label, color]) => (
        <button
          key={key}
          aria-pressed={!hidden.includes(key)}
          onClick={() =>
            hide(
              hidden.includes(key)
                ? hidden.filter((x) => x !== key)
                : [...hidden, key],
            )
          }
        >
          <i
            className={key === "prev" ? "dash" : ""}
            style={{ borderColor: color }}
          />
          {label}
        </button>
      ))}
    </div>
  );
  const draw = (full: boolean) => (
    <>
      {legend}
      <div className="graph">
        {hasData ? (
          <ResponsiveContainer
            width="100%"
            height="100%"
            minWidth={0}
            minHeight={0}
          >
            <ComposedChart
              data={rows}
              margin={{ top: 8, right: 15, bottom: 0, left: 0 }}
            >
              <defs>
                <linearGradient id={id + full} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0"
                    stopColor={series[kind][0][2]}
                    stopOpacity=".38"
                  />
                  <stop
                    offset="1"
                    stopColor={series[kind][0][2]}
                    stopOpacity=".025"
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="#303037"
                strokeDasharray="3 4"
              />
              <XAxis
                dataKey="index"
                type="category"
                allowDuplicatedCategory={false}
                ticks={labels}
                tickFormatter={(i) => timeLabel(i)}
                tick={{
                  fill: "#92929f",
                  fontSize: 11,
                  fontFamily: "var(--mono)",
                }}
                tickLine={false}
                axisLine={false}
                tickMargin={11}
                minTickGap={9}
              />
              <YAxis
                width={isLatency ? 61 : 48}
                tickCount={5}
                allowDecimals={isLatency}
                tickMargin={10}
                axisLine={false}
                tick={{
                  fill: "#92929f",
                  fontSize: 11,
                  fontFamily: "var(--mono)",
                }}
                tickLine={false}
                tickFormatter={(v) =>
                  isLatency
                    ? Number(v.toFixed(1)) + "ms"
                    : v >= 1000
                      ? Number((v / 1000).toFixed(1)) + "k"
                      : String(v)
                }
              />
              <Tooltip
                isAnimationActive={false}
                cursor={{ stroke: "#858493", strokeDasharray: "4 3" }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <div className="tooltip">
                      <b>{timeLabel(Number(label), true)}</b>
                      {payload.map((p) => (
                        <div key={String(p.dataKey)}>
                          <span style={{ color: p.color }}>{p.name}</span>{" "}
                          {fmt(Number(p.value))}
                          {isLatency ? "ms" : ""}
                        </div>
                      ))}
                    </div>
                  ) : null
                }
              />
              {series[kind].map(([key, name, color]) => {
                const props = {
                  type: "monotone" as const,
                  dataKey: key,
                  name,
                  stroke: color,
                  strokeWidth: key === "prev" ? 1.4 : 1.9,
                  dot: sparse
                    ? { r: 2.5, strokeWidth: 0, fill: color }
                    : (false as const),
                  activeDot: { r: 4, stroke: "#16161b", strokeWidth: 2 },
                  hide: hidden.includes(key),
                  isAnimationActive: false,
                };
                return key === "requests" || key === "errors" ? (
                  <Area
                    key={key}
                    {...props}
                    fill={"url(#" + id + full + ")"}
                    fillOpacity={1}
                  />
                ) : (
                  <Line
                    key={key}
                    {...props}
                    strokeDasharray={key === "prev" ? "4 4" : undefined}
                  />
                );
              })}
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <Empty>No events in this period</Empty>
        )}
      </div>
    </>
  );
  return (
    <section className="panel chart">
      <div className="hrow">
        <h2>{title}</h2>
        <button
          className="icon"
          aria-label={"Expand " + title}
          onClick={() => setLarge(true)}
        >
          <Expand size={16} />
        </button>
      </div>
      {draw(false)}
      {large && (
        <Modal close={() => setLarge(false)} title={title} wide>
          {draw(true)}
        </Modal>
      )}
    </section>
  );
}
