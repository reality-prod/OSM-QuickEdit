/**
 * Curated catalogue of free, globally usable map and imagery layers.
 * Providers are contacted directly from the browser; attribution is mandatory.
 */

export type ImageryType = 'xyz' | 'quadkey';

export interface ImagerySource {
  id: string;
  name: string;
  category: 'Aerial' | 'Map' | 'Terrain' | 'Satellite' | 'None';
  type: ImageryType;
  url: string;
  attribution: string;
  minZoom: number;
  maxZoom: number;
  maxNativeZoom?: number;
  subdomains?: string[];
  termsUrl?: string;
  note?: string;
  icon: string;
}

const osmAttribution =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';

export const imagerySources: ImagerySource[] = [
  {
    id: 'none',
    name: 'No background',
    category: 'None',
    type: 'xyz',
    url: '',
    attribution: '',
    minZoom: 0,
    maxZoom: 22,
    icon: '⬜',
  },
  {
    id: 'esri-world-imagery',
    name: 'Esri World Imagery',
    category: 'Aerial',
    type: 'xyz',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution:
      'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> — Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
    minZoom: 0,
    maxZoom: 19,
    termsUrl: 'https://www.esri.com/en-us/legal/terms/full-master-agreement',
    note: 'Global high-resolution aerial imagery. Check the Esri terms and record imagery_used in your changeset.',
    icon: '🛰️',
  },
  {
    id: 'esri-world-topo',
    name: 'Esri World Topo Map',
    category: 'Map',
    type: 'xyz',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri — Esri, HERE, Garmin, FAO, NOAA, USGS, and the GIS User Community',
    minZoom: 0,
    maxZoom: 19,
    termsUrl: 'https://www.esri.com/en-us/legal/terms/full-master-agreement',
    icon: '🗺️',
  },
  {
    id: 'sentinel-2-cloudless',
    name: 'Sentinel-2 Cloudless (EOX)',
    category: 'Satellite',
    type: 'xyz',
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
    attribution:
      'EOxCloudless <a href="https://cloudless.eox.at/" target="_blank" rel="noopener">cloudless.eox.at</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)',
    minZoom: 0,
    maxZoom: 16,
    maxNativeZoom: 14,
    termsUrl: 'https://cloudless.eox.at/products/viewing',
    note: 'Global Sentinel-2 mosaic (CC BY-NC-SA 4.0); EOX explicitly permits OSM tracing with attribution.',
    icon: '🌍',
  },
  {
    id: 'nasa-viirs-nightlights',
    name: 'NASA Night Lights (VIIRS)',
    category: 'Satellite',
    type: 'xyz',
    url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_CityLights_2012/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg',
    attribution: 'NASA EOSDIS GIBS / NOAA VIIRS',
    minZoom: 0,
    maxZoom: 8,
    maxNativeZoom: 8,
    termsUrl: 'https://www.earthdata.nasa.gov/learn/gibs',
    note: 'NASA open data. Global nighttime lights composite — useful for settlement context, not for tracing roads.',
    icon: '🌃',
  },
  {
    id: 'osm-standard',
    name: 'OpenStreetMap Standard',
    category: 'Map',
    type: 'xyz',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: osmAttribution,
    minZoom: 0,
    maxZoom: 19,
    maxNativeZoom: 19,
    termsUrl: 'https://operations.osmfoundation.org/policies/tiles/',
    note: 'Respect the OSM tile usage policy: no bulk downloading or heavy automated use.',
    icon: '🏘️',
  },
  {
    id: 'carto-voyager',
    name: 'CARTO Voyager',
    category: 'Map',
    type: 'xyz',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: `${osmAttribution} &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>`,
    minZoom: 0,
    maxZoom: 20,
    maxNativeZoom: 19,
    subdomains: ['a', 'b', 'c', 'd'],
    termsUrl: 'https://carto.com/legal/',
    icon: '🧭',
  },
  {
    id: 'carto-positron',
    name: 'CARTO Positron',
    category: 'Map',
    type: 'xyz',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: `${osmAttribution} &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>`,
    minZoom: 0,
    maxZoom: 20,
    maxNativeZoom: 19,
    subdomains: ['a', 'b', 'c', 'd'],
    termsUrl: 'https://carto.com/legal/',
    icon: '⬜',
  },
  {
    id: 'opentopomap',
    name: 'OpenTopoMap',
    category: 'Terrain',
    type: 'xyz',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: ' + osmAttribution + ', SRTM | Map style: &copy; OpenTopoMap (CC-BY-SA)',
    minZoom: 0,
    maxZoom: 17,
    maxNativeZoom: 17,
    subdomains: ['a', 'b', 'c'],
    termsUrl: 'https://opentopomap.org/about',
    icon: '⛰️',
  },
  {
    id: 'hot-openaerialmap',
    name: 'HOT / OpenAerialMap',
    category: 'Aerial',
    type: 'xyz',
    url: 'https://global.imagery.hotosm.org/{z}/{x}/{y}.png',
    attribution:
      'Imagery from <a href="https://openaerialmap.org/" target="_blank" rel="noopener">OpenAerialMap</a> contributors (CC BY 4.0)',
    minZoom: 0,
    maxZoom: 20,
    termsUrl: 'https://openaerialmap.org/legal',
    note: 'Scattered but high-quality aerial imagery; at z0–13 you see a coverage grid. All imagery may be traced in OSM with attribution.',
    icon: '🪂',
  },
  {
    id: 'maptiler-satellite',
    name: 'MapTiler Satellite (API key)',
    category: 'Satellite',
    type: 'xyz',
    url: 'https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key={key}',
    attribution:
      '&copy; <a href="https://www.maptiler.com/" target="_blank" rel="noopener">MapTiler</a> &copy; OpenStreetMap contributors',
    minZoom: 0,
    maxZoom: 22,
    maxNativeZoom: 19,
    termsUrl: 'https://www.maptiler.com/terms/cloud/',
    note: 'Non-commercial free plan needs your own API key. Set it in the Layers panel; QuickEdit never ships a key.',
    icon: '🔑',
  },
];

export const defaultImageryId = 'esri-world-imagery';

export function findImagery(id: string): ImagerySource {
  return imagerySources.find((source) => source.id === id) ?? imagerySources[0];
}

export interface TileCoordinate {
  x: number;
  y: number;
  z: number;
}

/** Expand iD/Rapid-compatible template tokens into a tile URL. */
export function tileUrl(source: ImagerySource, coord: TileCoordinate, retina = false): string {
  if (!source.url) return '';
  if (source.type === 'quadkey') {
    let quadkey = '';
    for (let zoom = coord.z; zoom > 0; zoom--) {
      let digit = 0;
      const mask = 1 << (zoom - 1);
      if ((coord.x & mask) !== 0) digit++;
      if ((coord.y & mask) !== 0) digit += 2;
      quadkey += digit.toString();
    }
    return source.url.replace('{quadkey}', quadkey);
  }
  const subdomains = source.subdomains ?? ['a'];
  return source.url
    .replace(/\{s\}/g, subdomains[(coord.x + coord.y) % subdomains.length])
    .replace(/\{z(oom)?\}/g, String(coord.z))
    .replace(/\{x\}/g, String(coord.x))
    .replace(/\{y\}/g, String(coord.y))
    .replace(/\{-y\}|\{ty\}/g, String(2 ** coord.z - coord.y - 1))
    .replace(/\{@2x\}|\{r\}/g, retina ? '@2x' : '')
    .replace(/\{key\}|\{apikey\}/g, () =>
      typeof localStorage === 'undefined' ? '' : localStorage.getItem('quickedit.maptilerKey') ?? '',
    );
}

export function imageryUsedLabel(source: ImagerySource): string {
  return source.id === 'none' ? '' : source.name;
}
