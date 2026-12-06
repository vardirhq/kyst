// Forecast points. Towns get a label and a panel; sea points only feed the
// wind, cloud and rain fields between them. `rank` decides which labels win
// when they collide (lower shows first).

export const TOWNS = [
  { id: 'oslo', name: 'Oslo', lat: 59.9139, lon: 10.7522, rank: 1 },
  { id: 'bergen', name: 'Bergen', lat: 60.3913, lon: 5.3221, rank: 1 },
  { id: 'trondheim', name: 'Trondheim', lat: 63.4305, lon: 10.3951, rank: 1 },
  { id: 'tromso', name: 'Tromsø', lat: 69.6492, lon: 18.9553, rank: 1 },
  { id: 'bodo', name: 'Bodø', lat: 67.2804, lon: 14.4049, rank: 1 },
  { id: 'stavanger', name: 'Stavanger', lat: 58.9700, lon: 5.7331, rank: 1 },
  { id: 'kristiansand', name: 'Kristiansand', lat: 58.1467, lon: 7.9956, rank: 1 },
  { id: 'nordkapp', name: 'Nordkapp', lat: 71.1685, lon: 25.7838, rank: 1 },
  { id: 'kirkenes', name: 'Kirkenes', lat: 69.7271, lon: 30.0450, rank: 2 },
  { id: 'alesund', name: 'Ålesund', lat: 62.4722, lon: 6.1495, rank: 2 },
  { id: 'svolvaer', name: 'Svolvær', lat: 68.2342, lon: 14.5683, rank: 2 },
  { id: 'hammerfest', name: 'Hammerfest', lat: 70.6634, lon: 23.6821, rank: 2 },
  { id: 'vardo', name: 'Vardø', lat: 70.3706, lon: 31.1107, rank: 2 },
  { id: 'lindesnes', name: 'Lindesnes', lat: 57.9826, lon: 7.0467, rank: 2 },
  { id: 'kristiansund', name: 'Kristiansund', lat: 63.1105, lon: 7.7279, rank: 2 },
  { id: 'narvik', name: 'Narvik', lat: 68.4385, lon: 17.4272, rank: 3 },
  { id: 'alta', name: 'Alta', lat: 69.9689, lon: 23.2716, rank: 3 },
  { id: 'andenes', name: 'Andenes', lat: 69.3143, lon: 16.1194, rank: 3 },
  { id: 'reine', name: 'Reine', lat: 67.9324, lon: 13.0886, rank: 3 },
  { id: 'mo', name: 'Mo i Rana', lat: 66.3128, lon: 14.1428, rank: 3 },
  { id: 'bronnoysund', name: 'Brønnøysund', lat: 65.4740, lon: 12.2124, rank: 3 },
  { id: 'namsos', name: 'Namsos', lat: 64.4664, lon: 11.4957, rank: 3 },
  { id: 'floro', name: 'Florø', lat: 61.5996, lon: 5.0328, rank: 3 },
  { id: 'haugesund', name: 'Haugesund', lat: 59.4138, lon: 5.2680, rank: 3 },
  { id: 'arendal', name: 'Arendal', lat: 58.4615, lon: 8.7724, rank: 3 },
  { id: 'halden', name: 'Halden', lat: 59.1243, lon: 11.3875, rank: 4 },
  { id: 'lillehammer', name: 'Lillehammer', lat: 61.1153, lon: 10.4662, rank: 3 },
  { id: 'roros', name: 'Røros', lat: 62.5747, lon: 11.3842, rank: 3 },
  { id: 'finse', name: 'Finse', lat: 60.6019, lon: 7.5036, rank: 4 },
  { id: 'kautokeino', name: 'Kautokeino', lat: 69.0126, lon: 23.0412, rank: 4 },
  { id: 'harstad', name: 'Harstad', lat: 68.7983, lon: 16.5417, rank: 4 },
];

export const SEA = [
  [57.60, 5.50], [57.70, 9.50], [58.80, 3.80], [60.40, 3.60], [61.80, 3.80],
  [62.90, 5.20], [63.90, 7.80], [64.90, 9.60], [66.20, 11.00], [67.60, 11.60],
  [68.90, 13.50], [69.90, 15.80], [70.60, 18.80], [71.40, 22.00], [71.60, 27.00],
  [71.00, 31.50], [59.30, 10.60],
].map(([lat, lon], i) => ({ id: 'sea' + i, lat, lon, sea: true }));

export const POINTS = TOWNS.concat(SEA);
