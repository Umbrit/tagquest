import { useEffect, useRef } from 'preact/hooks';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { FeatureCollection } from 'geojson';
import type { LatLng, ZoneShape } from '../../engine/types';
import { buildStyle, GAME_SOURCES, UK_MAX_BOUNDS, type GameSource, type MapTheme } from './style';
import { boundsOf } from './geojson';
import { tileUrlOverride } from '../config';
import { preloadPinDrawings, servePins } from './avatarIcons';
import { setupUkTiles } from './ukTiles';
import { AVATAR_URL } from '../brand/avatars';
import { avatarId } from '../../engine/words';

preloadPinDrawings();
setupUkTiles();

export interface SelfMarker {
  lat: number;
  lng: number;
  acc: number;
  heading?: number | null;
  /** Team colour: the ring, the pulse and the heading cone. */
  color: string;
  stale?: boolean;
  /** Your character and your own colour; without them you're a plain dot. */
  avatar?: string;
  fill?: string;
}

export interface MapApi {
  map: maplibregl.Map;
  setData(src: GameSource, data: FeatureCollection): void;
  setSelf(m: SelfMarker | null): void;
  fitShape(shape: ZoneShape, padding?: number): void;
  flyTo(ll: LatLng, zoom?: number): void;
  setBearing(deg: number): void;
}

interface Props {
  theme: MapTheme;
  center?: LatLng;
  zoom?: number;
  onReady?: (api: MapApi) => void;
  onClick?: (ll: LatLng) => void;
  onMoveStart?: () => void;
  interactive?: boolean;
  className?: string;
}

export function MapView({ theme, center, zoom, onReady, onClick, onMoveStart, interactive = true, className }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const data = useRef(new Map<GameSource, FeatureCollection>());
  const selfMarker = useRef<{ marker: maplibregl.Marker; el: HTMLDivElement } | null>(null);
  const clickRef = useRef(onClick);
  const moveRef = useRef(onMoveStart);
  clickRef.current = onClick;
  moveRef.current = onMoveStart;
  const themeRef = useRef(theme);

  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: buildStyle(theme, tileUrlOverride() ?? undefined),
      center: center ? [center.lng, center.lat] : [-1.9, 52.8],
      zoom: zoom ?? (center ? 15 : 5),
      maxBounds: UK_MAX_BOUNDS,
      minZoom: 4.5,
      maxZoom: 19.5,
      // No credit button on the map: the map credit is in You → About instead.
      attributionControl: false,
      interactive,
      dragRotate: true,
      pitchWithRotate: false,
      touchPitch: false,
      fadeDuration: 150,
    });
    mapRef.current = map;
    servePins(map);
    // Open maps, for browser tests and debugging.
    const open: Set<maplibregl.Map> = ((window as any).__tqMaps ??= new Set());
    open.add(map);
    const applyData = () => {
      for (const id of GAME_SOURCES) {
        const fc = data.current.get(id);
        const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
        if (fc && src) src.setData(fc);
      }
    };
    map.on('style.load', applyData);
    map.on('click', (e) => clickRef.current?.({ lat: e.lngLat.lat, lng: e.lngLat.lng }));
    map.on('dragstart', () => moveRef.current?.());
    map.on('error', (e) => {
      // Tiles failing (no signal) must never break the game; the zone and players still draw.
      if ((window as any).__tqDebug) console.warn('map error', e?.error?.message);
    });
    const api: MapApi = {
      map,
      setData(src, fc) {
        data.current.set(src, fc);
        const s = map.getSource(src) as maplibregl.GeoJSONSource | undefined;
        if (s) s.setData(fc);
      },
      setSelf(m) {
        if (!m) {
          selfMarker.current?.marker.remove();
          selfMarker.current = null;
          return;
        }
        if (!selfMarker.current) {
          const d = document.createElement('div');
          d.className = 'self-dot';
          d.innerHTML = '<div class="self-acc"></div><div class="self-cone"></div><div class="self-core"></div>';
          const marker = new maplibregl.Marker({ element: d, rotationAlignment: 'map' }).setLngLat([m.lng, m.lat]).addTo(map);
          selfMarker.current = { marker, el: d };
        }
        const { marker, el: d } = selfMarker.current;
        marker.setLngLat([m.lng, m.lat]);
        d.style.setProperty('--c', m.color);
        d.classList.toggle('stale', !!m.stale);
        // You, as your character: the badge in the middle, ringed in your team's colour.
        const core = d.querySelector('.self-core') as HTMLDivElement;
        d.classList.toggle('has-avatar', !!m.avatar);
        let face = core.querySelector('img');
        if (m.avatar) {
          const src = AVATAR_URL[avatarId(m.avatar)];
          if (!face) {
            face = document.createElement('img');
            face.alt = '';
            face.draggable = false;
            core.appendChild(face);
          }
          if (face.getAttribute('src') !== src) face.src = src;
          d.style.setProperty('--pc', m.fill ?? m.color);
        } else face?.remove();
        const cone = d.querySelector('.self-cone') as HTMLDivElement;
        if (m.heading != null && isFinite(m.heading)) {
          cone.style.display = 'block';
          cone.style.transform = `translate(-50%, -100%) rotate(${m.heading}deg)`;
        } else cone.style.display = 'none';
        // accuracy ring in pixels at this zoom
        const mpp = (156543.03392 * Math.cos((m.lat * Math.PI) / 180)) / Math.pow(2, map.getZoom());
        const px = Math.min(240, Math.max(18, (m.acc / mpp) * 2));
        const acc = d.querySelector('.self-acc') as HTMLDivElement;
        acc.style.width = acc.style.height = `${px}px`;
      },
      fitShape(shape, padding = 40) {
        const b = boundsOf(shape);
        if (b) map.fitBounds(b, { padding, duration: 600, maxZoom: 17.5 });
      },
      flyTo(ll, z) {
        map.easeTo({ center: [ll.lng, ll.lat], zoom: z ?? Math.max(map.getZoom(), 15.5), duration: 600 });
      },
      setBearing(deg) {
        map.rotateTo(deg, { duration: 250 });
      },
    };
    map.on('load', () => {
      applyData();
      onReady?.(api);
    });
    return () => {
      open.delete(map);
      map.remove();
      mapRef.current = null;
      selfMarker.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || themeRef.current === theme) return;
    themeRef.current = theme;
    map.setStyle(buildStyle(theme, tileUrlOverride() ?? undefined), { diff: false });
  }, [theme]);

  return <div ref={el} class={`map ${className ?? ''}`} />;
}
