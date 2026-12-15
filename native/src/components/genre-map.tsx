// Carte des genres : continents de genres, zoom et deplacement aux doigts, brouillard sur ce que tu n'as pas explore.
// Tout est dessine dans une image Skia (en coordonnees de la carte), refaite seulement quand le niveau de zoom, la zone
// visible ou les filtres changent ; pendant le geste, on ne fait que deplacer et agrandir cette image.
import {
  BlendMode,
  Canvas,
  Circle,
  Group,
  PaintStyle,
  Picture,
  Skia,
  TileMode,
  createPicture,
  matchFont,
  vec,
  type SkCanvas,
  type SkFont,
} from '@shopify/react-native-skia';
import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  withDecay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Colors } from '@/constants/theme';
import type { GenreMap, MapGenre } from '@/lib/brain';

/** zoom (par rapport a la carte entiere) a partir duquel chaque niveau de genres a son nom */
const TIER_ZOOM = [1.7, 2.8, 5, 9];
const MAX_ZOOM = 28;
/** les noms des continents s'effacent au-dela */
const CONTINENT_NAMES_UNTIL = 3.4;
const LABEL_PX = 12;
const FOG = 'rgba(11, 11, 13, 0.66)';

export type GenreMapHandle = { flyTo: (mbid: string, zoom?: number) => void; fit: () => void };

type Props = {
  data: GenreMap;
  explored: Set<string>;
  /** naissance <= annee (null : toutes les epoques) */
  year: number | null;
  /** pays d'origine (ISO), null : tous */
  country: string | null;
  selected: string | null;
  onSelect: (g: MapGenre | null) => void;
};

type View_ = { b: number; qx: number; qy: number };

function bounds(data: GenreMap) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const c of data.continents) {
    x0 = Math.min(x0, c.x - c.r);
    y0 = Math.min(y0, c.y - c.r - 60);
    x1 = Math.max(x1, c.x + c.r);
    y1 = Math.max(y1, c.y + c.r);
  }
  return { x0, y0, x1, y1 };
}

/** 0..1 : a quel point le genre ressort avec les filtres (1 = pleinement) */
export function lit(g: MapGenre, year: number | null, country: string | null): number {
  if (year != null) {
    if (g.yr == null) return 0.1;
    if (g.yr > year) return 0.03;
  }
  if (country && !g.cc.includes(country)) return 0.06;
  return 1;
}

export const GenreMapView = forwardRef<GenreMapHandle, Props>(function GenreMapView(
  { data, explored, year, country, selected, onSelect },
  ref,
) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useMemo(() => bounds(data), [data]);
  const fit = size.w ? Math.min(size.w / (box.x1 - box.x0), size.h / (box.y1 - box.y0)) * 0.96 : 1;
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const sc = useSharedValue(1);
  const [view, setView] = useState<View_>({ b: 0, qx: 0, qy: 0 });
  const byId = useMemo(() => new Map(data.genres.map((g) => [g.m, g])), [data]);
  const color = useMemo(() => new Map(data.continents.map((c) => [c.id, c.color])), [data]);

  const fitAll = useCallback(() => {
    if (!size.w) return;
    const cx = (box.x0 + box.x1) / 2;
    const cy = (box.y0 + box.y1) / 2;
    sc.value = withTiming(fit, { duration: 500 });
    tx.value = withTiming(size.w / 2 - cx * fit, { duration: 500 });
    ty.value = withTiming(size.h / 2 - cy * fit, { duration: 500 });
  }, [box, fit, size, sc, tx, ty]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const first = !size.w;
    setSize({ w: width, h: height });
    if (first) {
      const f = Math.min(width / (box.x1 - box.x0), height / (box.y1 - box.y0)) * 0.96;
      sc.value = f;
      tx.value = width / 2 - ((box.x0 + box.x1) / 2) * f;
      ty.value = height / 2 - ((box.y0 + box.y1) / 2) * f;
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      flyTo: (mbid, zoom = 7) => {
        const g = byId.get(mbid);
        if (!g || !size.w) return;
        cancelAnimation(tx);
        cancelAnimation(ty);
        const s = Math.max(sc.value, fit * zoom);
        const opts = { duration: 700, easing: Easing.inOut(Easing.cubic) };
        sc.value = withTiming(s, opts);
        tx.value = withTiming(size.w / 2 - g.x * s, opts);
        // un peu au-dessus du centre : la fiche du genre prend le bas de l'ecran
        ty.value = withTiming(size.h * 0.36 - g.y * s, opts);
      },
      fit: fitAll,
    }),
    [byId, fit, fitAll, sc, size, tx, ty],
  );

  // zone visible arrondie (demi-ecran) et niveau de zoom par demi-octave : l'image n'est refaite qu'a ces changements
  useAnimatedReaction(
    () => {
      if (!size.w) return { b: 0, qx: 0, qy: 0 };
      const z = sc.value / fit;
      const b = Math.round(Math.log2(Math.max(z, 1)) * 2) / 2;
      const step = size.w / (fit * Math.pow(2, b)) / 2;
      const cx = (size.w / 2 - tx.value) / sc.value;
      const cy = (size.h / 2 - ty.value) / sc.value;
      return { b, qx: Math.round(cx / step), qy: Math.round(cy / step) };
    },
    (v, prev) => {
      if (!prev || v.b !== prev.b || v.qx !== prev.qx || v.qy !== prev.qy) scheduleOnRN(setView, v);
    },
    [size, fit],
  );

  const scaleB = fit * Math.pow(2, view.b);
  const fonts = useMemo(() => {
    const f = (px: number, weight: '600' | '800') =>
      matchFont({ fontFamily: 'Helvetica Neue', fontSize: px / scaleB, fontWeight: weight });
    return { label: f(LABEL_PX, '600'), big: f(13.5, '800'), continent: f(15, '800') };
  }, [scaleB]);

  const picture = useMemo(() => {
    const zoom = scaleB / fit;
    const step = size.w ? size.w / scaleB / 2 : 0;
    // noms : la zone visible plus un ecran autour (le prochain redessin arrive avant qu'on l'atteigne)
    const win = { x0: view.qx * step - 4 * step, x1: view.qx * step + 4 * step, y0: 0, y1: 0 };
    const hStep = size.h / scaleB / 2;
    win.y0 = view.qy * step - 2 * hStep - 2 * step;
    win.y1 = view.qy * step + 2 * hStep + 2 * step;
    const filtered = year != null || country != null;
    return createPicture(
      (canvas) =>
        drawMap(canvas, {
          data,
          byId,
          color,
          explored,
          year,
          country,
          zoom,
          px: 1 / scaleB,
          win,
          fog: !filtered,
          fonts,
        }),
      { x: box.x0 - 200, y: box.y0 - 200, width: box.x1 - box.x0 + 400, height: box.y1 - box.y0 + 400 },
    );
  }, [data, byId, color, explored, year, country, scaleB, fit, view, size, fonts, box]);

  const transform = useDerivedValue(() => [{ translateX: tx.value }, { translateY: ty.value }, { scale: sc.value }]);

  const tap = useCallback(
    (x: number, y: number, ox: number, oy: number, s: number) => {
      const wx = (x - ox) / s;
      const wy = (y - oy) / s;
      const reach = 22 / s;
      let best: MapGenre | null = null;
      let bestD = Infinity;
      for (const g of data.genres) {
        const d = Math.hypot(g.x - wx, g.y - wy) - g.s;
        if (d < reach && d < bestD) {
          best = g;
          bestD = d;
        }
      }
      onSelect(best);
    },
    [data, onSelect],
  );

  const minScale = fit * 0.7;
  const maxScale = fit * MAX_ZOOM;
  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .onBegin(() => {
        cancelAnimation(tx);
        cancelAnimation(ty);
        cancelAnimation(sc);
      })
      .onChange((e) => {
        tx.value += e.changeX;
        ty.value += e.changeY;
      })
      .onEnd((e) => {
        tx.value = withDecay({ velocity: e.velocityX, deceleration: 0.994 });
        ty.value = withDecay({ velocity: e.velocityY, deceleration: 0.994 });
      });
    const pinch = Gesture.Pinch().onChange((e) => {
      const next = Math.min(maxScale, Math.max(minScale, sc.value * e.scaleChange));
      const f = next / sc.value;
      tx.value = e.focalX - (e.focalX - tx.value) * f;
      ty.value = e.focalY - (e.focalY - ty.value) * f;
      sc.value = next;
    });
    const single = Gesture.Tap()
      .maxDuration(250)
      .onEnd((e, ok) => {
        if (ok) scheduleOnRN(tap, e.x, e.y, tx.value, ty.value, sc.value);
      });
    // double tape : on se rapproche, la ou on a tape
    const double = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd((e, ok) => {
        if (!ok) return;
        const next = Math.min(maxScale, sc.value * 2.2);
        const f = next / sc.value;
        tx.value = withTiming(e.x - (e.x - tx.value) * f, { duration: 300 });
        ty.value = withTiming(e.y - (e.y - ty.value) * f, { duration: 300 });
        sc.value = withTiming(next, { duration: 300 });
      });
    return Gesture.Race(Gesture.Simultaneous(pan, pinch), Gesture.Exclusive(double, single));
  }, [tx, ty, sc, minScale, maxScale, tap]);

  const sel = selected ? byId.get(selected) : undefined;
  const selParent = sel?.p ? byId.get(sel.p) : undefined;
  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.fill} onLayout={onLayout}>
        {size.w > 0 && (
          <Canvas style={styles.fill}>
            <Group transform={transform}>
              <Picture picture={picture} />
              {sel && (
                <>
                  {selParent && (
                    <Circle
                      cx={selParent.x}
                      cy={selParent.y}
                      r={selParent.s + 5 / scaleB}
                      color={Colors.textSecondary}
                      style="stroke"
                      strokeWidth={1.2 / scaleB}
                    />
                  )}
                  <Circle cx={sel.x} cy={sel.y} r={sel.s + 14 / scaleB} color={color.get(sel.c)} opacity={0.25} />
                  <Circle
                    cx={sel.x}
                    cy={sel.y}
                    r={sel.s + 6 / scaleB}
                    color={Colors.text}
                    style="stroke"
                    strokeWidth={2 / scaleB}
                  />
                </>
              )}
            </Group>
          </Canvas>
        )}
      </View>
    </GestureDetector>
  );
});

type DrawOpts = {
  data: GenreMap;
  byId: Map<string, MapGenre>;
  color: Map<string, string>;
  explored: Set<string>;
  year: number | null;
  country: string | null;
  zoom: number;
  /** un pixel de l'ecran, en unites de la carte */
  px: number;
  win: { x0: number; x1: number; y0: number; y1: number };
  fog: boolean;
  fonts: { label: SkFont; big: SkFont; continent: SkFont };
};

function drawMap(canvas: SkCanvas, o: DrawOpts) {
  const { data, byId, color, explored, year, country, zoom, px, win, fog, fonts } = o;
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  const col = (hex: string, a: number) => {
    const c = Skia.Color(hex);
    c[3] = a;
    return c;
  };

  // terres : un halo doux par continent
  for (const c of data.continents) {
    const g = Skia.Paint();
    g.setShader(
      Skia.Shader.MakeRadialGradient(
        vec(c.x, c.y),
        c.r * 1.08,
        [col(c.color, 0.13), col(c.color, 0.05), col(c.color, 0)],
        [0, 0.75, 1],
        TileMode.Clamp,
      ),
    );
    canvas.drawCircle(c.x, c.y, c.r * 1.08, g);
  }

  // routes : chaque genre relie a son parent, une fois qu'on s'est rapproche
  if (zoom >= 2.6) {
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(px);
    for (const g of data.genres) {
      const p = g.p ? byId.get(g.p) : undefined;
      if (!p) continue;
      const a = Math.min(lit(g, year, country), lit(p, year, country));
      paint.setColor(col(color.get(g.c) ?? '#888888', 0.2 * a));
      canvas.drawLine(g.x, g.y, p.x, p.y, paint);
    }
    paint.setStyle(PaintStyle.Fill);
  }

  // points : les genres explores brillent
  const minR = 1.4 * px;
  for (const g of data.genres) {
    const a = lit(g, year, country);
    const hex = color.get(g.c) ?? '#888888';
    const fresh = year != null && g.yr != null && g.yr <= year && g.yr > year - 5;
    if (explored.has(g.m) || fresh) {
      paint.setColor(col(hex, (fresh ? 0.45 : 0.22) * a));
      canvas.drawCircle(g.x, g.y, g.s * (fresh ? 3.2 : 2.3), paint);
    }
    paint.setColor(col(hex, a));
    canvas.drawCircle(g.x, g.y, Math.max(g.s, minR), paint);
  }

  // brouillard : un voile sur toute la carte, perce autour de chaque genre explore
  if (fog) {
    canvas.saveLayer();
    const veil = Skia.Paint();
    veil.setColor(Skia.Color(FOG));
    canvas.drawRect({ x: -1e5, y: -1e5, width: 2e5, height: 2e5 }, veil);
    const hole = Skia.Paint();
    hole.setBlendMode(BlendMode.DstOut);
    for (const m of explored) {
      const g = byId.get(m);
      if (!g) continue;
      const r = 55 + g.s * 4;
      hole.setShader(
        Skia.Shader.MakeRadialGradient(
          vec(g.x, g.y),
          r,
          [Skia.Color('rgba(0,0,0,1)'), Skia.Color('rgba(0,0,0,0.85)'), Skia.Color('rgba(0,0,0,0)')],
          [0, 0.45, 1],
          TileMode.Clamp,
        ),
      );
      canvas.drawCircle(g.x, g.y, r, hole);
    }
    canvas.restore();
  }

  // noms : les plus connus d'abord, sans chevauchement, seulement dans la zone visible
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const cell = 120 * px;
  const grid = new Map<string, number[]>();
  const free = (r: { x0: number; y0: number; x1: number; y1: number }) => {
    for (let gx = Math.floor(r.x0 / cell); gx <= Math.floor(r.x1 / cell); gx++)
      for (let gy = Math.floor(r.y0 / cell); gy <= Math.floor(r.y1 / cell); gy++)
        for (const i of grid.get(`${gx},${gy}`) ?? []) {
          const q = placed[i];
          if (r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0) return false;
        }
    return true;
  };
  const keep = (r: { x0: number; y0: number; x1: number; y1: number }) => {
    placed.push(r);
    for (let gx = Math.floor(r.x0 / cell); gx <= Math.floor(r.x1 / cell); gx++)
      for (let gy = Math.floor(r.y0 / cell); gy <= Math.floor(r.y1 / cell); gy++) {
        const k = `${gx},${gy}`;
        const l = grid.get(k);
        if (l) l.push(placed.length - 1);
        else grid.set(k, [placed.length - 1]);
      }
  };
  const text = Skia.Paint();
  text.setAntiAlias(true);
  const filtered = year != null || country != null;
  for (const g of data.genres) {
    if (zoom < TIER_ZOOM[g.t]) continue;
    if (g.x < win.x0 || g.x > win.x1 || g.y < win.y0 || g.y > win.y1) continue;
    const a = lit(g, year, country);
    if (filtered && a < 1) continue;
    const font = g.t === 0 ? fonts.big : fonts.label;
    const w = font.measureText(g.n).width;
    const h = (g.t === 0 ? 13.5 : LABEL_PX) * px;
    const x = g.x + Math.max(g.s, 1.4 * px) + 4 * px;
    const y = g.y + h * 0.36;
    const r = { x0: x - 2 * px, y0: y - h, x1: x + w + 2 * px, y1: y + 3 * px };
    if (!free(r)) continue;
    keep(r);
    const on = explored.has(g.m) || filtered;
    text.setColor(Skia.Color(on ? Colors.text : 'rgba(167, 167, 178, 0.55)'));
    canvas.drawText(g.n, x, y, text, font);
  }

  // noms des continents, de loin
  if (zoom < CONTINENT_NAMES_UNTIL) {
    for (const c of data.continents) {
      const label = c.name.toUpperCase();
      const w = fonts.continent.measureText(label).width;
      text.setColor(col(c.color, Math.min(1, (CONTINENT_NAMES_UNTIL - zoom) / 1.2)));
      canvas.drawText(label, c.x - w / 2, c.y - c.r - 14 * px, text, fonts.continent);
    }
  }
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
