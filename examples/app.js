import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import iconUrl from 'leaflet/dist/images/marker-icon.png';
import { InfoControl } from './info-control.js';

// The usual 1.x fix for marker images that go missing behind a bundler.
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({ iconUrl });

const map = L.map('map', {
  crs: L.CRS.EPSG3857,
  preferCanvas: true,
  touchZoom: true,
}).setView([48.8566, 2.3522], 12);

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap contributors',
}).addTo(map);

L.control.scale({ metric: true }).addTo(map);
new InfoControl('Cafes near the river').addTo(map);

const cafes = [
  { name: 'Le Petit Pont', lat: 48.8534, lng: 2.3488 },
  { name: 'Cafe de Flore', lat: 48.8541, lng: 2.3326 },
  { name: 'Les Deux Magots', lat: 48.854, lng: 2.3338 },
];

const group = L.layerGroup().addTo(map);

cafes.forEach((cafe) => {
  const marker = L.marker(L.latLng(cafe.lat, cafe.lng), { title: cafe.name });
  marker.bindPopup(`<b>${cafe.name}</b>`);
  marker.on('mouseover', function () {
    const el = marker.getElement();
    L.DomUtil.addClass(el, 'highlight');
  });
  marker.on('mouseout', () => L.DomUtil.removeClass(marker.getElement(), 'highlight'));
  marker.addTo(group);
});

// Clicking is the same in 2.0, so leafhop leaves this one alone.
map.on('click', (e) => {
  L.circle(e.latlng, 150, { color: 'red' }).addTo(map);
});

const options = L.extend({}, { zoom: 12 }, { zoom: 14 });
const onMove = L.bind(function () {
  console.log('moved', options.zoom);
}, window);
map.on({ mousemove: onMove, mouseup: onMove });

if (L.Browser.mobile) {
  map.removeControl(map.zoomControl);
}
