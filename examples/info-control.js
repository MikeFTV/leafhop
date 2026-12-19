import L from 'leaflet';

// A small title box, written the 1.x way with Control.extend and initialize.
export const InfoControl = L.Control.extend({
  options: { position: 'topright' },

  initialize(title, options) {
    this._title = title;
    L.setOptions(this, options);
  },

  onAdd() {
    const div = L.DomUtil.create('div', 'info');
    div.textContent = this._title;
    return div;
  },
});
