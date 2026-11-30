export const ALL_TRANSPORT_MODES = [
  { value: 'ROAD', label: 'Ground (Road & Rail)', category: 'Ground' },
  { value: 'AIR', label: 'Air (Air Cargo)', category: 'Air' },
  { value: 'OCEAN', label: 'Water (Ocean / Sea)', category: 'Water' },
];

export function getAllowedTransportModes(carrierTypesOrCategory) {
  const raw = Array.isArray(carrierTypesOrCategory)
    ? carrierTypesOrCategory
    : String(carrierTypesOrCategory || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

  if (raw.length === 0) return ALL_TRANSPORT_MODES;
  const lower = raw.map((t) => t.toLowerCase());
  const allowed = ALL_TRANSPORT_MODES.filter((m) => lower.includes(m.category.toLowerCase()));
  return allowed.length > 0 ? allowed : ALL_TRANSPORT_MODES;
}
