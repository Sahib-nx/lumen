import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line as SvgLine, Polyline, Rect } from 'react-native-svg';

export function useFont() {
  return { size: 11 };
}

export const Skia = {
  PathBuilder: {
    Make: () => ({
      addArc: () => ({
        detach: () => ({}),
      }),
    }),
  },
};

export function Canvas({ style, children }) {
  return React.createElement(View, { style }, children);
}

export function Path({ color, strokeWidth = 10, end = 1 }) {
  const pct = typeof end === 'number' ? end : 0.72;
  const r = 44;
  const c = 2 * Math.PI * r;
  return React.createElement(
    Svg,
    { viewBox: '0 0 100 100', style: StyleSheet.absoluteFill },
    React.createElement(Circle, {
      cx: 50,
      cy: 50,
      r,
      stroke: color || '#0F5C55',
      strokeWidth,
      strokeDasharray: `${c * Math.max(0, Math.min(1, pct))} ${c}`,
      strokeLinecap: 'round',
      fill: 'none',
      transform: 'rotate(-90 50 50)',
    })
  );
}

export function PolarChart({ data = [], valueKey = 'amountMinor', colorKey = 'color', children }) {
  const total = data.reduce((acc, item) => acc + (Number(item[valueKey]) || 0), 0);
  if (!total) {
    return React.createElement(View, { style: { flex: 1 } }, typeof children === 'function' ? children() : null);
  }
  const r = 40;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = data.map((item, idx) => {
    const val = Number(item[valueKey]) || 0;
    const len = (val / total) * c;
    const el = React.createElement(Circle, {
      key: idx,
      cx: 50,
      cy: 50,
      r,
      fill: 'none',
      stroke: item[colorKey] || '#0F5C55',
      strokeWidth: 16,
      strokeDasharray: `${len} ${c}`,
      strokeDashoffset: -offset,
      transform: 'rotate(-90 50 50)',
    });
    offset += len;
    return el;
  });
  return React.createElement(
    View,
    { style: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' } },
    React.createElement(Svg, { viewBox: '0 0 100 100', width: '100%', height: '100%' }, arcs)
  );
}

export const Pie = {
  Chart: ({ children }) => React.createElement(View, null, typeof children === 'function' ? children() : children),
  Slice: () => null,
};

export function CartesianChart({ data = [], xKey, yKeys = [], xAxis, children }) {
  const yKey = yKeys[0];
  const values = data.map((d) => Number(d[yKey]) || 0);
  const maxVal = Math.max(1, ...values);
  const minVal = Math.min(0, ...values);
  const range = Math.max(1, maxVal - minVal);
  const pts = values.map((v, i) => {
    const x = values.length <= 1 ? 150 : 20 + (i / (values.length - 1)) * 260;
    const y = 130 - ((v - minVal) / range) * 100;
    const rawX = data[i]?.[xKey];
    const formatted =
      xAxis && typeof xAxis.formatXLabel === 'function'
        ? xAxis.formatXLabel(rawX)
        : String(rawX ?? '');
    return { x, y, value: v, label: formatted };
  });

  const pointsArg = yKey ? { [yKey]: pts } : {};
  const boundsArg = { left: 20, right: 280, top: 20, bottom: 130 };
  const childEl = typeof children === 'function' ? children({ points: pointsArg, chartBounds: boundsArg }) : null;

  return React.createElement(
    View,
    { style: { flex: 1, width: '100%', height: '100%' } },
    React.createElement(
      Svg,
      { viewBox: '0 0 300 150', width: '100%', height: '100%' },
      React.createElement(SvgLine, { x1: 16, y1: 132, x2: 288, y2: 132, stroke: '#D5E0DD', strokeWidth: 1 }),
      childEl
    ),
    React.createElement(
      View,
      { style: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 } },
      pts.slice(0, 4).map((p, idx) =>
        React.createElement(
          Text,
          { key: idx, style: { fontSize: 10, color: '#5E706D' } },
          p.label
        )
      )
    )
  );
}

export function Line({ points = [], color = '#0F5C55', strokeWidth = 2.5 }) {
  const poly = points.map((p) => `${p.x},${p.y}`).join(' ');
  return React.createElement(G, null, React.createElement(Polyline, { points: poly, fill: 'none', stroke: color, strokeWidth }));
}

export function Bar({ points = [], color = '#0F5C55', barWidth = 30 }) {
  return React.createElement(
    G,
    null,
    points.map((p, idx) =>
      React.createElement(Rect, {
        key: idx,
        x: p.x - barWidth / 2,
        y: Math.min(130, p.y),
        width: barWidth,
        height: Math.max(4, 130 - p.y),
        rx: 6,
        fill: color,
      })
    )
  );
}
