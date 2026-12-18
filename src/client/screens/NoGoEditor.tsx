// No-go areas: the host taps the map to mark spots players must keep out of (a busy road, a car park, a
// building site). During a round, a phone that walks into one buzzes and shows a warning.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { LatLng, ZoneShape } from '../../engine/types';
import { DEFAULT_CENTRE, MAX_NOGO, NOGO_RADIUS_STEPS } from '../../engine/settings';
import { formatDistance } from '../../engine/geo';
import { isInside } from '../../engine/zone';
import { MapView, type MapApi } from '../map/MapView';
import { maskFC, nogoFC, zoneFC } from '../map/geojson';
import { Btn, Icon, Stepper } from '../ui/kit';
import { mapTheme, useLocator } from '../hooks';

export function NoGoEditor({
  initial,
  zone,
  units,
  onSave,
  onClose,
}: {
  initial: ZoneShape[];
  zone: ZoneShape;
  units: 'metric' | 'imperial';
  onSave: (list: ZoneShape[]) => void;
  onClose: () => void;
}) {
  const loc = useLocator();
  const [list, setList] = useState<ZoneShape[]>(initial);
  const [r, setR] = useState(40);
  // The area just dropped: the size control resizes it, never one that was already saved.
  const [fresh, setFresh] = useState<ZoneShape | null>(null);
  const api = useRef<MapApi | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const m = api.current;
    if (!m) return;
    m.setData('tq-zone', zoneFC(zone.kind === 'none' ? null : zone));
    m.setData('tq-mask', maskFC(zone.kind === 'none' ? null : zone));
    m.setData('tq-nogo', nogoFC(list));
  }, [ready, list]);

  useEffect(() => {
    if (ready && api.current && zone.kind !== 'none') api.current.fitShape(zone, 40);
  }, [ready]);

  const onMapClick = (ll: LatLng) => {
    // Tapping an existing no-go area removes it; tapping elsewhere adds one.
    const hit = list.findIndex((z) => isInside(z, ll, 0));
    if (hit >= 0) return setList(list.filter((_, i) => i !== hit));
    if (list.length >= MAX_NOGO) return;
    const added: ZoneShape = { kind: 'circle', c: ll, r };
    setFresh(added);
    setList([...list, added]);
  };

  // The size control changes the newest area too, so you can drop one and then size it.
  const setSize = (v: number) => {
    setR(v);
    const last = list[list.length - 1];
    if (last && last === fresh && last.kind === 'circle') {
      const resized: ZoneShape = { ...last, r: v };
      setFresh(resized);
      setList([...list.slice(0, -1), resized]);
    }
  };

  const centre = zone.kind === 'circle' ? zone.c : zone.kind === 'poly' ? zone.pts[0] : loc.fix ? { lat: loc.fix.lat, lng: loc.fix.lng } : DEFAULT_CENTRE;

  return (
    <div class="fullscreen zone-editor nogo-editor">
      <MapView
        theme={mapTheme()}
        center={centre}
        zoom={16}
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
        <div class="ze-title">
          <Icon name="nogo" size={18} /> No-go areas
        </div>
      </div>
      <div class="ze-hint">Tap the map on roads, car parks or anywhere players must stay out of. Tap an area again to remove it.</div>
      <div class="ze-panel">
        <div class="ze-size">
          <Icon name="nogo" size={18} /> {list.length ? `${list.length} of ${MAX_NOGO} areas` : 'None yet'}
        </div>
        <Stepper label="Size" value={r} steps={NOGO_RADIUS_STEPS} onChange={setSize} format={(v) => `${formatDistance(v * 2, units)} across`} />
        <div class="row gap">
          <Btn kind="ghost" icon="back" disabled={!list.length} onClick={() => setList(list.slice(0, -1))}>
            Undo
          </Btn>
          <Btn kind="ghost" icon="trash" disabled={!list.length} onClick={() => setList([])}>
            Clear
          </Btn>
        </div>
        <Btn icon="check" block onClick={() => onSave(list)}>
          Save no-go areas
        </Btn>
      </div>
    </div>
  );
}
