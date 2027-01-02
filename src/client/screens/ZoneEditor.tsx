// Host's zone editor: a circle you place and size, a shape you draw corner by corner, or no zone.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { LatLng, ZoneShape } from '../../engine/types';
import { DEFAULT_CENTRE, MAX_POLY_POINTS, RADIUS_STEPS, validZone } from '../../engine/settings';
import { formatDistance, polygonAreaM2 } from '../../engine/geo';
import { MapView, type MapApi } from '../map/MapView';
import { EMPTY_FC, editFC, maskFC, pointFC, zoneFC } from '../map/geojson';
import { Btn, Icon, Segmented, Stepper } from '../ui/kit';
import { mapTheme, useLocator } from '../hooks';

type Kind = ZoneShape['kind'];

export function ZoneEditor({ initial, units, onSave, onClose }: { initial: ZoneShape; units: 'metric' | 'imperial'; onSave: (z: ZoneShape) => void; onClose: () => void }) {
  const loc = useLocator();
  const here = loc.fix ? { lat: loc.fix.lat, lng: loc.fix.lng } : null;
  const [kind, setKind] = useState<Kind>(initial.kind);
  const [centre, setCentre] = useState<LatLng>(initial.kind === 'circle' ? initial.c : here ?? DEFAULT_CENTRE);
  const [r, setR] = useState(initial.kind === 'circle' ? initial.r : 400);
  const [pts, setPts] = useState<LatLng[]>(initial.kind === 'poly' ? initial.pts : []);
  const api = useRef<MapApi | null>(null);
  const [ready, setReady] = useState(false);

  const shape: ZoneShape = kind === 'circle' ? { kind: 'circle', c: centre, r } : kind === 'poly' ? { kind: 'poly', pts } : { kind: 'none' };
  const err = kind === 'poly' && pts.length < 3 ? null : validZone(shape);
  const canSave = kind !== 'poly' ? !err : pts.length >= 3 && !err;

  useEffect(() => {
    const m = api.current;
    if (!m) return;
    const show = kind === 'circle' || (kind === 'poly' && pts.length >= 3) ? shape : null;
    m.setData('tq-zone', zoneFC(show));
    m.setData('tq-mask', maskFC(show));
    m.setData('tq-edit', kind === 'poly' ? editFC(pts, pts.length >= 3) : kind === 'circle' ? pointFC(centre) : EMPTY_FC);
  }, [ready, kind, centre.lat, centre.lng, r, pts]);

  useEffect(() => {
    if (!ready || !api.current) return;
    if (initial.kind !== 'none') api.current.fitShape(initial, 50);
  }, [ready]);

  const onMapClick = (ll: LatLng) => {
    if (kind === 'circle') setCentre(ll);
    else if (kind === 'poly' && pts.length < MAX_POLY_POINTS) setPts([...pts, ll]);
  };

  const size =
    kind === 'circle'
      ? `${formatDistance(r * 2, units)} across`
      : kind === 'poly' && pts.length >= 3
        ? `${(polygonAreaM2(pts) / 1e6).toFixed(2)} km² · ${pts.length} corners`
        : kind === 'poly'
          ? `${pts.length} corner${pts.length === 1 ? '' : 's'}`
          : 'Play anywhere';

  return (
    <div class="fullscreen zone-editor">
      <MapView
        theme={mapTheme()}
        center={kind === 'circle' ? centre : here ?? centre}
        zoom={15}
        onReady={(a) => {
          api.current = a;
          setReady(true);
        }}
        onClick={onMapClick}
      />
      <div class="ze-top">
        <button class="icon-btn solid" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        <Segmented<Kind>
          value={kind}
          onChange={setKind}
          options={[
            { id: 'circle', label: 'Circle', icon: 'zone' },
            { id: 'poly', label: 'Draw', icon: 'edit' },
            { id: 'none', label: 'No zone', icon: 'map' },
          ]}
        />
      </div>
      <div class="ze-hint">
        {kind === 'circle' && 'Tap the map to move the centre.'}
        {kind === 'poly' && (pts.length < 3 ? 'Tap the map to add corners. Follow paths and park edges.' : 'Keep tapping to add corners, or save.')}
        {kind === 'none' && 'No boundary. Pings and tags still work. Best for small, agreed areas.'}
      </div>
      <div class="ze-panel">
        <div class="ze-size">
          <Icon name="zone" size={18} /> {size}
        </div>
        {kind === 'circle' && <Stepper label="Radius" value={r} steps={RADIUS_STEPS} onChange={setR} format={(v) => formatDistance(v, units)} />}
        {kind === 'poly' && (
          <div class="row gap">
            <Btn kind="ghost" icon="back" disabled={!pts.length} onClick={() => setPts(pts.slice(0, -1))}>
              Undo
            </Btn>
            <Btn kind="ghost" icon="trash" disabled={!pts.length} onClick={() => setPts([])}>
              Clear
            </Btn>
          </div>
        )}
        {err && <div class="form-error">{err}</div>}
        <div class="row gap">
          {here && kind === 'circle' && (
            <Btn
              kind="ghost"
              icon="locate"
              onClick={() => {
                setCentre(here);
                api.current?.flyTo(here, 15);
              }}
            >
              Centre on me
            </Btn>
          )}
          <Btn icon="check" disabled={!canSave} onClick={() => onSave(shape)} class="grow">
            Use this zone
          </Btn>
        </div>
      </div>
    </div>
  );
}
