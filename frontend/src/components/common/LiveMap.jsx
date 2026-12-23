import React, { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import api from '../../services/api';

// City geographic coordinates dictionary for dynamic hub geolocation
const CITY_COORDINATES = {
  Dallas: { lat: 32.7767, lng: -96.797, type: 'Regional Logistics Hub' },
  'Little Rock': { lat: 34.7465, lng: -92.2896, type: 'Cross-Dock Facility' },
  Memphis: { lat: 35.1495, lng: -90.049, type: 'Intermodal Nexus' },
  Chicago: { lat: 41.8781, lng: -87.6298, type: 'Intermodal Rail Yard' },
  Atlanta: { lat: 33.749, lng: -84.388, type: 'Southeast Gateway' },
  'New York': { lat: 40.7128, lng: -74.006, type: 'Metropolitan Cargo Port' },
  'Los Angeles': { lat: 33.7432, lng: -118.2673, type: 'Deepwater Pacific Port' },
  Houston: { lat: 29.7604, lng: -95.3698, type: 'Gulf Intermodal Sea Port' },
  Denver: { lat: 39.7392, lng: -104.9903, type: 'Mountain Intermodal' },
  Seattle: { lat: 47.6062, lng: -122.3321, type: 'Northwest Air Terminal' },
  Miami: { lat: 25.7617, lng: -80.1918, type: 'Southeast Maritime Hub' },
  Phoenix: { lat: 33.4484, lng: -112.074, type: 'Southwest Freight Terminal' },
  Jajpur: { lat: 20.8481, lng: 86.3377, type: 'Eastern Industrial Hub' },
  Bhubaneswar: { lat: 20.2961, lng: 85.8245, type: 'Odisha Central Distribution Hub' },
  Cuttack: { lat: 20.4625, lng: 85.883, type: 'Regional Freight Hub' },
  Kolkata: { lat: 22.5726, lng: 88.3639, type: 'Eastern Port & Rail Hub' },
  Mumbai: { lat: 19.076, lng: 72.8777, type: 'Western Maritime Gateway' },
  Delhi: { lat: 28.7041, lng: 77.1025, type: 'Northern Logistics Nexus' },
  Bengaluru: { lat: 12.9716, lng: 77.5946, type: 'Southern Tech Freight Hub' },
  Hyderabad: { lat: 17.385, lng: 78.4867, type: 'Deccan Distribution Center' },
  Chennai: { lat: 13.0827, lng: 80.2707, type: 'Southern Coastal Port' },
  Pune: { lat: 18.5204, lng: 73.8567, type: 'Western Auto & Freight Hub' },
  Ahmedabad: { lat: 23.0225, lng: 72.5714, type: 'Gujarat Industrial Corridor' },
  Vizag: { lat: 17.6868, lng: 83.2185, type: 'Eastern Maritime Port' },
  Visakhapatnam: { lat: 17.6868, lng: 83.2185, type: 'Eastern Maritime Port' },
  Bhopal: { lat: 23.2599, lng: 77.4126, type: 'Central India Freight Hub' },
  MP: { lat: 23.2599, lng: 77.4126, type: 'Central India Corridor' },
  Indore: { lat: 22.7196, lng: 75.8577, type: 'Malwa Logistics Hub' },
  Nagpur: { lat: 21.1458, lng: 79.0882, type: 'Zero Mile Distribution Nexus' },
  Jaipur: { lat: 26.9124, lng: 75.7873, type: 'Rajasthan Freight Hub' },
  Surat: { lat: 21.1702, lng: 72.8311, type: 'Western Textile & Cargo Hub' },
  Kochi: { lat: 9.9312, lng: 76.2673, type: 'Malabar Coastal Port' },
  Lucknow: { lat: 26.8467, lng: 80.9462, type: 'Northern Distribution Center' },
  Patna: { lat: 25.5941, lng: 85.1376, type: 'Gangetic Freight Hub' },
  Guwahati: { lat: 26.1445, lng: 91.7362, type: 'Northeast Gateway' },
};

const lookupCityCoords = (cityName) => {
  if (!cityName || typeof cityName !== 'string') return null;
  const trimmed = cityName.trim();
  if (CITY_COORDINATES[trimmed]) return CITY_COORDINATES[trimmed];
  const lower = trimmed.toLowerCase();
  const matchedKey = Object.keys(CITY_COORDINATES).find(
    (k) => k.toLowerCase() === lower || lower.includes(k.toLowerCase())
  );
  return matchedKey ? CITY_COORDINATES[matchedKey] : null;
};

const interpolateCurve = (lat1, lng1, lat2, lng2, steps = 18) => {
  const pts = [];
  const dlat = lat2 - lat1;
  const dlng = lng2 - lng1;
  const dist = Math.hypot(dlat, dlng) || 1;
  const curveOffset = Math.min(dist * 0.08, 1.2);
  const perpLat = -dlng / dist;
  const perpLng = dlat / dist;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const arc = 4 * t * (1 - t) * curveOffset;
    pts.push([lat1 + dlat * t + perpLat * arc, lng1 + dlng * t + perpLng * arc]);
  }
  return pts;
};

export default function LiveMap({ height = '420px', interactive = true, selectedShipment = null, dynamicShipments = [] }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const corridorsLayerRef = useRef(null);
  const routeFocusLayerRef = useRef(null);
  const markersLayerRef = useRef(null);
  const allBoundsRef = useRef(null);

  const [activeShipmentId, setActiveShipmentId] = useState(selectedShipment?.id || null);
  const [routeDetail, setRouteDetail] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);

  useEffect(() => {
    if (selectedShipment?.id) {
      setActiveShipmentId(selectedShipment.id);
    }
  }, [selectedShipment]);

  const clearSelection = useCallback(() => {
    setActiveShipmentId(null);
    setRouteDetail(null);
    if (mapInstanceRef.current && allBoundsRef.current) {
      mapInstanceRef.current.flyToBounds(allBoundsRef.current, { padding: [50, 50], maxZoom: 9, duration: 0.75 });
    }
  }, []);

  // 1. Initialize persistent Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return undefined;

    const map = L.map(mapContainerRef.current, {
      center: [21.5, 79.0],
      zoom: 5,
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri &mdash; BRIDGES Telemetry Engine',
      maxZoom: 18,
    }).addTo(map);

    corridorsLayerRef.current = L.layerGroup().addTo(map);
    routeFocusLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    map.on('click', () => {
      setActiveShipmentId(null);
      setRouteDetail(null);
    });

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setActiveShipmentId(null);
        setRouteDetail(null);
      }
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      window.removeEventListener('keydown', handleKey);
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [interactive]);

  // 2. Fetch live route geometry & breadcrumbs when a shipment is selected
  useEffect(() => {
    if (!activeShipmentId) {
      setRouteDetail(null);
      return undefined;
    }
    let cancelled = false;
    setRouteLoading(true);
    api
      .getShipmentRoutePath(activeShipmentId)
      .then((res) => {
        if (!cancelled && res?.ok && res?.data?.data) {
          setRouteDetail(res.data.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRouteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeShipmentId]);

  // 3. Render hubs, corridors, vehicle markers, and focused interactive route without tearing down the map
  useEffect(() => {
    const map = mapInstanceRef.current;
    const corridorsLayer = corridorsLayerRef.current;
    const routeLayer = routeFocusLayerRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !corridorsLayer || !routeLayer || !markersLayer) return;

    corridorsLayer.clearLayers();
    routeLayer.clearLayers();
    markersLayer.clearLayers();

    const activeHubsMap = {};
    const boundsPoints = [];
    const vehicles = [];

    (dynamicShipments || []).forEach((s, idx) => {
      const meta = s.raw_metadata || {};
      const originCoords = lookupCityCoords(s.origin_city);
      const destCoords = lookupCityCoords(s.destination_city);

      [s.origin_city, s.destination_city].forEach((city) => {
        if (city && typeof city === 'string') {
          const trimmed = city.trim();
          const coords = lookupCityCoords(trimmed) || { lat: 20.5937, lng: 78.9629, type: 'Regional Depot' };
          if (!activeHubsMap[trimmed]) {
            activeHubsMap[trimmed] = {
              id: trimmed.substring(0, 3).toUpperCase(),
              name: `${trimmed} Facility`,
              lat: coords.lat,
              lng: coords.lng,
              type: coords.type,
              activeCount: 0,
            };
          }
          activeHubsMap[trimmed].activeCount += 1;
        }
      });

      const fallbackLat = originCoords && destCoords
        ? (originCoords.lat + destCoords.lat) / 2
        : originCoords?.lat || destCoords?.lat || 20.5937 + idx * 0.4;
      const fallbackLng = originCoords && destCoords
        ? (originCoords.lng + destCoords.lng) / 2
        : originCoords?.lng || destCoords?.lng || 78.9629 + idx * 0.4;

      const lat = Number(meta.lat || fallbackLat);
      const lng = Number(meta.lng || fallbackLng);
      const statusStr = (s.status || '').toUpperCase();
      const isCrit = statusStr === 'FAILED' || (meta.temperature_celsius > -18 && meta.temperature_celsius < 0);
      const isDelayed = statusStr === 'DELAYED';

      const vObj = {
        id: s.id,
        label: `${s.tracking_number || s.order_number || s.external_reference || 'BRG-SHP'}`,
        carrier: s.carrier_name || s.carrier_code || 'Freight',
        route: `${s.origin_city || 'Origin'} → ${s.destination_city || 'Destination'}`,
        originCoords,
        destCoords,
        lat,
        lng,
        status: isCrit ? 'Critical' : isDelayed ? 'Delayed' : statusStr.includes('TRANSIT') ? 'In Transit' : s.status || 'Scheduled',
        isCrit,
        isDelayed,
        speed: meta.speed_mph ? `${meta.speed_mph} mph` : 'Live GPS',
        temp: meta.temperature_celsius !== undefined ? `${meta.temperature_celsius}°C` : 'Ambient',
        driver: meta.driver_name || 'Assigned Driver',
        raw: s,
      };
      vehicles.push(vObj);

      if (originCoords && destCoords) {
        const isFocused = activeShipmentId && String(activeShipmentId) === String(s.id);
        const curvePts = interpolateCurve(originCoords.lat, originCoords.lng, destCoords.lat, destCoords.lng, 16);
        const poly = L.polyline(curvePts, {
          color: isFocused ? '#2563EB' : '#475569',
          weight: isFocused ? 2 : 2,
          opacity: activeShipmentId ? (isFocused ? 0.25 : 0.16) : 0.55,
          dashArray: '5, 7',
        }).addTo(corridorsLayer);

        poly.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          setActiveShipmentId(s.id);
        });
      }
    });

    // Render Hubs
    Object.values(activeHubsMap).forEach((hub) => {
      boundsPoints.push([hub.lat, hub.lng]);
      const hubIcon = L.divIcon({
        className: 'custom-hub-marker',
        html: `
          <div style="background: #0F172A; color: #fff; width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 9px; font-weight: 800; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.35); opacity: ${activeShipmentId ? 0.6 : 1};">
            ${hub.id}
          </div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      const marker = L.marker([hub.lat, hub.lng], { icon: hubIcon }).addTo(markersLayer);
      marker.bindTooltip(`<strong>${hub.name}</strong> • ${hub.type}`, { direction: 'top', offset: [0, -10] });
    });

    // Render Focused Route Track (Completed breadcrumbs + Animated Remaining Route)
    const focusedVehicle = vehicles.find((v) => activeShipmentId && String(v.id) === String(activeShipmentId));
    if (focusedVehicle) {
      const originLatLng = routeDetail?.origin
        ? [routeDetail.origin.lat, routeDetail.origin.lng]
        : focusedVehicle.originCoords
          ? [focusedVehicle.originCoords.lat, focusedVehicle.originCoords.lng]
          : [focusedVehicle.lat, focusedVehicle.lng];
      const destLatLng = routeDetail?.destination
        ? [routeDetail.destination.lat, routeDetail.destination.lng]
        : focusedVehicle.destCoords
          ? [focusedVehicle.destCoords.lat, focusedVehicle.destCoords.lng]
          : [focusedVehicle.lat, focusedVehicle.lng];
      const curLatLng = routeDetail?.current
        ? [routeDetail.current.lat, routeDetail.current.lng]
        : [focusedVehicle.lat, focusedVehicle.lng];

      const completedPts =
        routeDetail?.completed_path?.length >= 2
          ? routeDetail.completed_path
          : interpolateCurve(originLatLng[0], originLatLng[1], curLatLng[0], curLatLng[1], 10);

      const remainingPts =
        routeDetail?.remaining_path?.length >= 2
          ? routeDetail.remaining_path
          : interpolateCurve(curLatLng[0], curLatLng[1], destLatLng[0], destLatLng[1], 18);

      // Soft outer glow under completed path
      L.polyline(completedPts, {
        color: '#10B981',
        weight: 8,
        opacity: 0.22,
        lineCap: 'round',
      }).addTo(routeLayer);

      // Solid completed leg
      L.polyline(completedPts, {
        color: '#10B981',
        weight: 4,
        opacity: 0.95,
        lineCap: 'round',
      })
        .bindTooltip('Completed Leg (Origin → Current Position)', { sticky: true })
        .addTo(routeLayer);

      // Soft backdrop under remaining leg
      L.polyline(remainingPts, {
        color: focusedVehicle.isCrit ? '#EA341F' : '#2563EB',
        weight: 5,
        opacity: 0.18,
        lineCap: 'round',
      }).addTo(routeLayer);

      // Animated marching-ants remaining leg
      L.polyline(remainingPts, {
        color: focusedVehicle.isCrit ? '#EA341F' : '#2563EB',
        weight: 3.5,
        opacity: 0.95,
        dashArray: '10, 8',
        className: 'route-marching-ants',
      })
        .bindTooltip(`Active Route to ${focusedVehicle.raw?.destination_city || 'Destination'}`, { sticky: true })
        .addTo(routeLayer);

      // GPS Breadcrumbs along completed path
      (routeDetail?.breadcrumbs || []).forEach((b, i) => {
        L.circleMarker([b.lat, b.lng], {
          radius: 4.5,
          color: '#FFFFFF',
          weight: 1.5,
          fillColor: '#10B981',
          fillOpacity: 1,
        })
          .bindTooltip(
            `Checkpoint #${i + 1}${b.location ? `: ${b.location}` : ''}${b.status ? ` (${b.status})` : ''}`,
            { direction: 'top' }
          )
          .addTo(routeLayer);
      });

      // Highlighted START & DEST pins
      const startPin = L.divIcon({
        className: 'route-endpoint-pin',
        html: `<div style="background:#059669;color:#fff;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:800;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;">START</div>`,
        iconSize: [44, 20],
        iconAnchor: [22, 10],
      });
      const destPin = L.divIcon({
        className: 'route-endpoint-pin',
        html: `<div style="background:#1D4ED8;color:#fff;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:800;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;">DEST</div>`,
        iconSize: [40, 20],
        iconAnchor: [20, 10],
      });
      L.marker(originLatLng, { icon: startPin }).addTo(routeLayer);
      L.marker(destLatLng, { icon: destPin }).addTo(routeLayer);

      const routeBounds = L.latLngBounds([...completedPts, ...remainingPts]);
      map.flyToBounds(routeBounds, { padding: [60, 60], maxZoom: 9, duration: 0.85 });
    }

    // Render Vehicle Markers
    vehicles.forEach((v) => {
      boundsPoints.push([v.lat, v.lng]);
      const bgColor = v.isCrit ? '#EA341F' : v.isDelayed ? '#B45309' : '#10B981';
      const isFocused = activeShipmentId && String(activeShipmentId) === String(v.id);
      const scaleStyle = isFocused ? 'transform: scale(1.25); box-shadow: 0 0 0 4px rgba(37,99,235,0.32), 0 4px 12px rgba(0,0,0,0.35);' : 'box-shadow: 0 2px 8px rgba(0,0,0,0.3);';

      const truckIcon = L.divIcon({
        className: 'custom-truck-marker',
        html: `
          <div style="background: ${bgColor}; color: #fff; width: 24px; height: 24px; border-radius: 7px; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; border: 2px solid #fff; transition: transform 0.2s ease; ${scaleStyle}">
            ⛟
          </div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const marker = L.marker([v.lat, v.lng], { icon: truckIcon, zIndexOffset: isFocused ? 500 : 100 }).addTo(markersLayer);
      marker.bindTooltip(`${v.label} (${v.route}) • Click to trace route`, { direction: 'top', offset: [0, -12] });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        setActiveShipmentId(v.id);
      });
    });

    if (boundsPoints.length > 0) {
      allBoundsRef.current = L.latLngBounds(boundsPoints);
      if (!activeShipmentId) {
        map.fitBounds(allBoundsRef.current, { padding: [50, 50], maxZoom: 9 });
      }
    }
  }, [dynamicShipments, activeShipmentId, routeDetail]);

  const activeVehicle = (dynamicShipments || []).find((s) => activeShipmentId && String(s.id) === String(activeShipmentId));

  return (
    <div style={{ position: 'relative', width: '100%', height, borderRadius: '12px', overflow: 'hidden', border: '1px solid #E2E8F0' }}>
      <style>{`
        @keyframes routeDashFlow {
          to { stroke-dashoffset: -36; }
        }
        .route-marching-ants {
          animation: routeDashFlow 1.1s linear infinite;
        }
      `}</style>

      <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />

      {/* Interactive Route Inspector Overlay when a transit shipment is clicked */}
      {activeVehicle ? (
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 450,
            width: 278,
            background: 'rgba(255, 255, 255, 0.96)',
            backdropFilter: 'blur(8px)',
            border: '1px solid #CBD5E1',
            borderRadius: 10,
            padding: '11px 13px',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0F172A' }}>
              {activeVehicle.tracking_number || activeVehicle.external_reference || 'Shipment Route'}
            </div>
            <button
              type="button"
              onClick={clearSelection}
              style={{
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                color: '#334155',
                borderRadius: 999,
                padding: '2px 8px',
                fontSize: 10.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Show All
            </button>
          </div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: '#334155' }}>
            {activeVehicle.origin_city || 'Origin'} → {activeVehicle.destination_city || 'Destination'}
          </div>
          <div style={{ fontSize: 11, color: '#64748B' }}>
            {activeVehicle.carrier_name || activeVehicle.carrier_code || 'Carrier'} • {activeVehicle.transport_mode || 'Road'}
          </div>
          {routeLoading ? (
            <div style={{ fontSize: 11, color: '#2563EB', fontWeight: 600 }}>Tracing live road corridor...</div>
          ) : routeDetail ? (
            <>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                  <span>Progress: {routeDetail.progress_pct}%</span>
                  <span>{routeDetail.remaining_km} km left</span>
                </div>
                <div style={{ width: '100%', height: 6, borderRadius: 999, background: '#E2E8F0', overflow: 'hidden' }}>
                  <div style={{ width: `${routeDetail.progress_pct}%`, height: '100%', background: '#10B981', transition: 'width 0.4s ease' }} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#64748B' }}>
                <span>Total: {routeDetail.distance_km} km</span>
                <span>{routeDetail.route_source === 'OSRM_ROAD_NETWORK' ? 'Live Road Path' : 'Corridor Path'}</span>
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 400,
            background: 'rgba(255, 255, 255, 0.92)',
            border: '1px solid #E2E8F0',
            borderRadius: 999,
            padding: '5px 11px',
            fontSize: 11,
            fontWeight: 600,
            color: '#334155',
            boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
          }}
        >
          Click any shipment vehicle or corridor to trace its live route
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          bottom: 10,
          left: 12,
          zIndex: 400,
          background: 'rgba(255, 255, 255, 0.94)',
          backdropFilter: 'blur(4px)',
          padding: '6px 12px',
          borderRadius: '8px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          fontSize: '11px',
          fontWeight: 600,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#0F172A' }} /> Central Hubs
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10B981' }} /> Normal / Covered
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#2563EB' }} /> Active Route
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#B45309' }} /> Delayed
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#EA341F' }} /> Critical / SLA
        </span>
      </div>
    </div>
  );
}
