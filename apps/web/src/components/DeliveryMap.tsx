import { useLanguage } from '@/components/Language';
import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import { Dialog } from './AuthProfileModal';
import type { OrderDetail } from '@/lib/types';

type Route = NonNullable<OrderDetail['route']>;
type Point = [number, number];

function RouteView({ route, order }: { route: Route; order: OrderDetail }) {
  const { t } = useLanguage();
  const div = useRef<HTMLDivElement>(null);
  const [offline, setOffline] = useState(false);
  const [failed, setFailed] = useState(false);
  const [distance, setDistance] = useState(0);
  const [progress, setProgress] = useState(0);
  const marker = useRef<import('leaflet').Marker | null>(null);
  const fit = useRef<() => void>(() => {});
  const { pickup, drop } = route;
  const position = useRef<Point>(pickup);
  const key = JSON.stringify([pickup, drop]);
  useEffect(() => {
    let closed = false;
    let map: import('leaflet').Map | undefined;
    void import('leaflet')
      .then((L) => {
        if (closed || !div.current) return;
        const view = L.map(div.current, { scrollWheelZoom: false });
        map = view;
        const bounds = L.latLngBounds([pickup, drop]);
        fit.current = () => view.fitBounds(bounds, { padding: [46, 46], maxZoom: 16 });
        fit.current();
        setDistance(L.latLng(pickup).distanceTo(drop));
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        })
          .on('tileerror', () => {
            if (!closed) setOffline(true);
          })
          .addTo(view);
        L.polyline([pickup, drop], { color: 'white', weight: 9 }).addTo(view);
        L.polyline([pickup, drop], { color: '#d95411', weight: 5, dashArray: '8 7' }).addTo(view);
        for (const point of [pickup, drop]) {
          L.circleMarker(point, { radius: 8, color: 'white', fillColor: '#184230', fillOpacity: 1 })
            .addTo(view)
            .bindTooltip(point === pickup ? 'Kitchen' : 'Delivery', {
              permanent: true,
              direction: 'bottom',
            });
        }
        marker.current = L.marker(position.current, {
          title: 'Simulated rider',
          icon: L.divIcon({
            html: '<span style="display:grid;place-items:center;background:#fff;border:2px solid #f86d1b;border-radius:50%;width:38px;height:38px;font-size:23px">🛵</span>',
            className: 'rider',
            iconSize: [38, 38],
            iconAnchor: [19, 33],
          }),
        }).addTo(view);
      })
      .catch(() => {
        if (!closed) setFailed(true);
      });
    return () => {
      closed = true;
      marker.current = null;
      map?.remove();
    };
  }, [key]);
  useEffect(() => {
    function update() {
      const t =
        order.status === 'DELIVERED'
          ? 1
          : order.status === 'OUT_FOR_DELIVERY'
            ? Math.min(
                0.98,
                Math.max(0, (Date.now() - Date.parse(order.updated_at)) / Math.max(1, route.stepMs)),
              )
            : 0;
      setProgress(Math.round(t * 100));
      position.current = pickup.map((n, i) => n + (drop[i] - n) * t) as Point;
      marker.current?.setLatLng(position.current);
    }
    update();
    if (order.status !== 'OUT_FOR_DELIVERY') return;
    const timer = window.setInterval(update, 200);
    return () => clearInterval(timer);
  }, [key, order.updated_at, order.status, route.stepMs]);
  return (
    <>
      <div className="between mb-3">
        <b>{t(order.status).replaceAll('_', ' ')}</b>
        <button className="edit" onClick={() => fit.current()}>
          {t("Recenter")} </button>
      </div>
      <div
        ref={div}
        className="rounded-xl"
        style={{ height: 'min(42dvh, 340px)', backgroundColor: '#f3efe3' }}
        aria-label={t("Delivery route")}
      />
      {offline && <small>{t("Street tiles unavailable. Showing the route only.")}</small>}
      {failed && <p role="alert">{t("Map unavailable. Check the order timeline for updates.")}</p>}
      <div className="between mt-3">
        <b>{order.restaurant_name}</b>
        <span>{(distance / 1000).toFixed(1)}  {t("km")}</span>
      </div>
      <p>{order.delivery_address}</p>
      <progress
        className="w-full accent-orange-600"
        max="100"
        value={progress}
        aria-label={t("Rider progress")}
      />
      <small>{t("Simulation ·")} {progress}{t("% of straight-line distance · No real courier")}</small>
    </>
  );
}

export function DeliveryMap({ order, close }: { order: OrderDetail; close: () => void }) {
  const { t } = useLanguage();
  if (!order.route) return null;
  return (
    <Dialog title={t("Delivery map")} close={close}>
      {order.status === 'CANCELLED' ? (
        <p>{t("Order cancelled")}</p>
      ) : (
        <RouteView order={order} route={order.route} />
      )}
    </Dialog>
  );
}
