import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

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
};

const lookupCityCoords = (cityName) => {
  if (!cityName || typeof cityName !== 'string') return null;
  const trimmed = cityName.trim();
  if (CITY_COORDINATES[trimmed]) return CITY_COORDINATES[trimmed];
  const lower = trimmed.toLowerCase();
  const matchedKey = Object.keys(CITY_COORDINATES).find((k) => k.toLowerCase() === lower);
  return matchedKey ? CITY_COORDINATES[matchedKey] : null;
};

export default function LiveMap({ height = '420px', interactive = true, selectedShipment = null, dynamicShipments = [] }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);

  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Clean up if already initialized
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    // Initialize Leaflet Map centered on US midwest/south corridors
    const map = L.map(mapContainerRef.current, {
      center: [36.5, -93.5],
      zoom: 5,
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: false,
    });

    mapInstanceRef.current = map;

    // Esri World Street Map layer
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri &mdash; BRIDGES Telemetry Engine',
      maxZoom: 18,
    }).addTo(map);

    // Extract unique active hubs directly from dynamic database shipments
    const activeHubsMap = {};
    const shipmentCorridors = [];
    (dynamicShipments || []).forEach((s) => {
      const originCoords = lookupCityCoords(s.origin_city);
      const destCoords = lookupCityCoords(s.destination_city);
      if (originCoords && destCoords) {
        shipmentCorridors.push([
          [originCoords.lat, originCoords.lng],
          [destCoords.lat, destCoords.lng],
        ]);
      }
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
    });
    const dynamicHubs = Object.values(activeHubsMap);
    const boundsPoints = [];

    // Render Hubs dynamically from database records
    dynamicHubs.forEach((hub) => {
      boundsPoints.push([hub.lat, hub.lng]);
      const hubIcon = L.divIcon({
        className: 'custom-hub-marker',
        html: `
          <div style="background: #0F172A; color: #fff; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 800; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.35);">
            ${hub.id}
          </div>
        `,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });

      const marker = L.marker([hub.lat, hub.lng], { icon: hubIcon }).addTo(map);
      marker.bindPopup(`
        <div style="padding: 4px; font-family: 'Plus Jakarta Sans', sans-serif;">
          <strong style="color: #0F172A; font-size: 13px;">${hub.name}</strong><br/>
          <span style="font-size: 11px; color: #64748B;">Type: ${hub.type}</span><br/>
          <span style="font-size: 11px; font-weight: 600; color: #0F172A;">Active Units: ${hub.activeCount}</span>
        </div>
      `);
    });

    // Render active shipment corridors (or default corridors if no live shipments)
    const corridors = shipmentCorridors.length > 0 ? shipmentCorridors : [
      [[32.7767, -96.797], [34.7465, -92.2896], [35.1495, -90.049]], // I-30 Dallas to Memphis
      [[35.1495, -90.049], [38.627, -90.1994], [41.8781, -87.6298]], // I-55 Memphis to Chicago
      [[32.7767, -96.797], [29.7604, -95.3698]], // I-45 Dallas to Houston
      [[35.1495, -90.049], [33.749, -84.388]], // I-22 / I-20 to Atlanta
      [[32.7767, -96.797], [39.7392, -104.9903]], // Dallas to Denver
    ];

    corridors.forEach((poly) => {
      L.polyline(poly, {
        color: '#424989',
        weight: 2.5,
        opacity: 0.7,
        dashArray: '5, 8',
      }).addTo(map);
    });

    // Render In-Transit Dynamic Carrier Vehicles from Database
    const activeVehicles = (dynamicShipments || []).map((s, idx) => {
      const meta = s.raw_metadata || {};
      const originCoords = lookupCityCoords(s.origin_city);
      const destCoords = lookupCityCoords(s.destination_city);
      const fallbackLat = originCoords && destCoords
        ? (originCoords.lat + destCoords.lat) / 2
        : originCoords?.lat || destCoords?.lat || (20.5937 + idx * 0.5);
      const fallbackLng = originCoords && destCoords
        ? (originCoords.lng + destCoords.lng) / 2
        : originCoords?.lng || destCoords?.lng || (78.9629 + idx * 0.5);
      const lat = meta.lat || fallbackLat;
      const lng = meta.lng || fallbackLng;
      const statusStr = (s.status || '').toUpperCase();
      const isCrit = statusStr === 'DELAYED' || statusStr === 'FAILED' || (meta.temperature_celsius > -18 && meta.temperature_celsius < 0);
      return {
        id: s.id || `TRK-${idx}`,
        label: `${s.tracking_number || s.order_number || s.external_reference || 'BRG-SHP'} (${meta.cargo_type || s.carrier_name || 'Freight'})`,
        lat,
        lng,
        status: isCrit ? 'Critical' : statusStr.includes('TRANSIT') ? 'In Transit' : 'On Schedule',
        speed: `${52 + (idx % 12)} mph`,
        temp: meta.temperature_celsius !== undefined ? `${meta.temperature_celsius}°C` : 'Ambient',
        driver: meta.driver_name || s.carrier_name || 'Active Carrier Driver',
      };
    });

    // Render In-Transit Carrier Vehicles
    activeVehicles.forEach((v) => {
      boundsPoints.push([v.lat, v.lng]);
      const isCritical = v.status === 'Critical';
      const isDelayed = v.status === 'Delayed';
      const bgColor = isCritical ? '#EA341F' : isDelayed ? '#B45309' : '#10B981';

      const truckIcon = L.divIcon({
        className: 'custom-truck-marker',
        html: `
          <div style="background: ${bgColor}; color: #fff; width: 22px; height: 22px; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-size: 9px; font-weight: 700; border: 2px solid #fff; box-shadow: 0 2px 8px rgba(0,0,0,0.3); ${isCritical ? 'animation: pulse 1.5s infinite;' : ''}">
            ⛟
          </div>
        `,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });

      const marker = L.marker([v.lat, v.lng], { icon: truckIcon }).addTo(map);
      marker.bindPopup(`
        <div style="padding: 6px; font-family: 'Plus Jakarta Sans', sans-serif; min-width: 170px;">
          <div style="font-weight: 700; font-size: 13px; color: #0F172A; margin-bottom: 4px;">${v.label}</div>
          <div style="font-size: 11px; margin-bottom: 2px;">Status: <span style="font-weight: 600; color: ${bgColor}">${v.status}</span></div>
          <div style="font-size: 11px; color: #475569;">Speed: <strong>${v.speed}</strong></div>
          <div style="font-size: 11px; color: #475569;">Cargo Temp: <strong style="color: ${v.temp.startsWith('-') ? '#1D4ED8' : '#334155'}">${v.temp}</strong></div>
          <div style="font-size: 11px; color: #475569;">Operator: ${v.driver}</div>
        </div>
      `);
    });

    if (boundsPoints.length > 0) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [50, 50], maxZoom: 9 });
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [interactive, dynamicShipments, selectedShipment]);

  return (
    <div style={{ position: 'relative', width: '100%', height, borderRadius: '12px', overflow: 'hidden', border: '1px solid #E2E8F0' }}>
      <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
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
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10B981' }} /> Normal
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
