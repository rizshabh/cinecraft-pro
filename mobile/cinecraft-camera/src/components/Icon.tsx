import React from 'react';
import Svg, {Circle, Ellipse, Line, Path, Polygon, Polyline, Rect} from 'react-native-svg';
import {ICONS, type IconName} from './icons';
import {theme} from '../theme';

const EL: Record<string, React.ComponentType<any>> = {
  path: Path, circle: Circle, rect: Rect, line: Line, polyline: Polyline, polygon: Polygon, ellipse: Ellipse,
};

/** Line icons (Lucide geometry), one stroke style across the app. */
export const Icon = React.memo(function Icon({name, size = 20, color = theme.text, stroke = 2}: {
  name: IconName; size?: number; color?: string; stroke?: number;
}) {
  const els = ICONS[name] as unknown as Array<[string, Record<string, string>]>;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round">
      {els.map(([tag, attrs], i) => {
        const C = EL[tag];
        const props: Record<string, string> = {};
        for (const [k, v] of Object.entries(attrs)) props[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
        return C ? <C key={i} {...props} /> : null;
      })}
    </Svg>
  );
});

export type {IconName};
