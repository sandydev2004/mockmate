"use client";

import React, { useEffect, useState } from "react";
import { X, LucideIcon } from "lucide-react";
import { Skeleton, SkeletonTableRow } from "@/components/loading";

export type BadgeTone = "neutral" | "indigo" | "success" | "warning" | "danger";

const TONE_MAP: Record<BadgeTone, string> = {
  neutral:
    "bg-muted text-secondary border-border",
  indigo:
    "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/80",
  success:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80",
  warning:
    "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/80",
  danger:
    "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/80",
};

export function AdminBadge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${TONE_MAP[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function AdminPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-1 min-w-0">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        <p className="text-xs sm:text-sm text-muted-foreground">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function AdminEmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="p-10 sm:p-12 text-center rounded-xl border border-border bg-card shadow-sm space-y-3">
      <div className="w-11 h-11 rounded-xl bg-muted border border-border text-muted-foreground flex items-center justify-center mx-auto">
        <Icon className="w-5 h-5" />
      </div>
      <div className="space-y-1 max-w-sm mx-auto">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function AdminTableSkeleton({ cols = 6, rows = 5 }: { cols?: number; rows?: number }) {
  return (
    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] text-left">
          <thead>
            <tr className="border-b border-border bg-surface">
              {Array.from({ length: cols }).map((_, i) => (
                <th key={i} className="py-3.5 px-4">
                  <Skeleton className="h-3 w-20" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }).map((_, r) => (
              <SkeletonTableRow key={r} cols={cols} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminTooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <span className="relative group/tip inline-flex items-center">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-md z-50"
      >
        {label}
      </span>
    </span>
  );
}

export function AdminDrawer({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-2xl h-full bg-card border-l border-border shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-4 bg-surface">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-base font-bold text-foreground truncate">{title}</h2>
            {subtitle && (
              <p className="text-xs text-muted-foreground truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-5">{children}</div>
      </div>
    </div>
  );
}

export function AdminSvgSeriesChart({
  title,
  subtitle,
  data,
  valueKey,
  strokeColor,
  fillColor,
}: {
  title: string;
  subtitle?: string;
  data: Array<{ date: string; [key: string]: any }>;
  valueKey: string;
  strokeColor: string;
  fillColor: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const safeData = data.length > 0 ? data : [{ date: "Today", [valueKey]: 0 }];
  const values = safeData.map((d) => Number(d[valueKey] || 0));
  const maxVal = Math.max(1, ...values);
  const width = 420;
  const height = 140;
  const padX = 12;
  const padTop = 14;
  const padBottom = 18;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const points = safeData.map((d, idx) => {
    const x =
      safeData.length === 1
        ? padX + plotW / 2
        : padX + (idx / (safeData.length - 1)) * plotW;
    const y = padTop + plotH - (Number(d[valueKey] || 0) / maxVal) * plotH;
    return { x, y, date: d.date, val: Number(d[valueKey] || 0) };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath =
    points.length > 0
      ? `M ${points[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L ${points
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" L ")} L ${points[points.length - 1].x.toFixed(1)},${(
          padTop + plotH
        ).toFixed(1)} Z`
      : "";

  const totalSum = values.reduce((a, b) => a + b, 0);
  const hovered = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="text-right">
          <span className="text-lg font-bold text-foreground">
            {hovered ? hovered.val : totalSum}
          </span>
          <p className="text-[11px] text-muted-foreground">
            {hovered ? hovered.date : "14d total"}
          </p>
        </div>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-36 overflow-visible"
          role="img"
          aria-label={title}
        >
          {/* Baseline gridlines */}
          {[0, 0.5, 1].map((step) => {
            const gy = padTop + plotH * step;
            return (
              <line
                key={step}
                x1={padX}
                x2={width - padX}
                y1={gy}
                y2={gy}
                stroke="currentColor"
                className="text-border"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            );
          })}

          {areaPath && <path d={areaPath} fill={fillColor} opacity={0.18} />}
          {polyline && (
            <polyline
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polyline}
            />
          )}

          {points.map((p, idx) => (
            <g key={p.date + idx}>
              <circle
                cx={p.x}
                cy={p.y}
                r={hoverIdx === idx ? 5 : 3}
                fill={strokeColor}
                className="transition-all"
              />
              <rect
                x={Math.max(0, p.x - plotW / Math.max(1, points.length) / 2)}
                y={0}
                width={plotW / Math.max(1, points.length)}
                height={height}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            </g>
          ))}
        </svg>

        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 px-1">
          <span>{safeData[0]?.date}</span>
          <span>{safeData[Math.floor(safeData.length / 2)]?.date}</span>
          <span>{safeData[safeData.length - 1]?.date}</span>
        </div>
      </div>
    </div>
  );
}
