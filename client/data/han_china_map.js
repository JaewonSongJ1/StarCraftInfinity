// Later Han 13-Province Watermark Labels & Major Rivers (Yellow River & Yangtze River)
// Overlaid on top of the high-resolution China GeoJSON coastline in client/data/maps.js
window.MAP_PROVINCE_LABELS = window.MAP_PROVINCE_LABELS || {};
window.MAP_RIVERS = window.MAP_RIVERS || {};

window.MAP_PROVINCE_LABELS.china = [
  { id: "you",  name: "유주", lon: 118.2, lat: 40.6 },
  { id: "bing", name: "병주", lon: 112.1, lat: 38.2 },
  { id: "ji",   name: "기주", lon: 115.6, lat: 37.8 },
  { id: "qing", name: "청주", lon: 119.2, lat: 36.8 },
  { id: "yan",  name: "연주", lon: 116.0, lat: 35.5 },
  { id: "xu",   name: "서주", lon: 118.4, lat: 34.4 },
  { id: "yu",   name: "예주", lon: 114.6, lat: 33.4 },
  { id: "sili", name: "사례", lon: 111.0, lat: 34.8 },
  { id: "liang",name: "량주", lon: 103.8, lat: 36.4 },
  { id: "yi",   name: "익주", lon: 104.8, lat: 30.2 },
  { id: "jing", name: "형주", lon: 112.2, lat: 29.8 },
  { id: "yang", name: "양주", lon: 118.0, lat: 29.8 },
  { id: "jiao", name: "교주", lon: 110.5, lat: 23.2 }
];

// Stylized geographic paths for Yellow River (황하) & Yangtze River (장강)
window.MAP_RIVERS.china = [
  {
    name: "황하 (Yellow River)",
    points: [
      [102.8, 35.9], [103.8, 36.1], [105.6, 37.5], [106.4, 38.8], [108.5, 39.3],
      [110.9, 39.2], [110.6, 37.2], [110.3, 34.6], [112.5, 34.8], [114.3, 34.9], [116.4, 36.2], [118.6, 37.7]
    ]
  },
  {
    name: "장강 (Yangtze River)",
    points: [
      [101.8, 26.8], [104.6, 28.8], [106.5, 29.6], [109.5, 31.0], [111.3, 30.7],
      [112.2, 30.3], [113.9, 29.8], [114.3, 30.6], [116.0, 29.7], [117.8, 31.0],
      [118.8, 32.1], [121.6, 31.4]
    ]
  }
];
