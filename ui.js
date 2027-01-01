const WEAPON_SHAPES = {
  sword: 'M3 25l8-6 3 3 4-4-2-2 5-4 2 3L44 4l-6 10-13 9-3-3-8 7-3-3-5 4z',
  smg: 'M2 12h9l3-4h17l3 3h10v4H32l-3 4h-8l-3 8h-6l2-8h-4l-3-3H2z M22 5h6v3h-6z',
  sniper: 'M1 15h10l4-4h22l2 2h12v3H37l-3 3H22l-4 6h-5l3-7H8l-3 5H1z M22 6h12v4H22z',
  shotgun: 'M1 12h11l4-4h23v2h10v6H35l-3 4H20l-4 5h-4l3-8h-5l-5 4H1z'
};

const PERK_SHAPES = {
  dmg: 'M24 1l5 12 13-6-4 13 12 5-13 6 3 12-12-5-5 11-5-12-12 5 3-13L0 23l13-5L9 6l12 7z',
  rate: 'M27 0L9 26h13l-3 21 23-28H27z',
  hp: 'M18 3h13v15h15v13H31v15H18V31H3V18h15z',
  speed: 'M1 7h12l17 17-17 17H1l17-17zm20 0h12l17 17-17 17H21l17-17z',
  reload: 'M40 8l8-2-1 18-17-4 6-5A15 15 0 1 0 40 33l7 3A23 23 0 1 1 40 8z',
  crit: 'M24 3l21 21-21 21L3 24zm0 10L13 24l11 11 11-11zm-4 7h8v8h-8z',
  pierce: 'M13 15h25l12 9-12 9H13z M1 18h9v3H1zm4 5h5v3H5zm-3 5h8v3H2z',
  ricochet: 'M3 42l17-19h12L42 9l-8 1 14-9 1 17-5-5-9 17H23L8 46z',
  lifesteal: 'M1 15C4 2 19 2 24 13 31 1 47 4 48 16c1 10-12 20-24 30C13 36 0 26 1 15z M21 15v8h-8v6h8v8h6v-8h8v-6h-8v-8z',
  dash_charge: 'M3 3h16v17L11 39 3 20zm28 0h16v17l-8 19-8-19z M21 16h8v12h-8z',
  dash_shock: 'M29 4l-4 13 14 1-7 13h12l-2 6H23l7-13-11-1-6 12H1v-5h8l7-16h9l-3-10zm10 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  sword_arc: 'M37 0c7 19-2 32-22 34l-5 8-7-4 7-9-3-4 5-5 4 4C30 19 36 10 37 0z M45 4c9 21-2 36-24 40 20-11 23-25 24-40z',
  frost: 'M22 0h5v19l16-10 3 5-17 10 17 10-3 5-16-10v19h-5V29L6 39l-3-5 17-10L3 14l3-5 16 10z',
  arc: 'M30 0L10 22h10l-9 26 27-31H27L38 0z M3 6l7 5-4 2 6 6-10-5 4-2z M46 28l-6 5 4 2-5 6 9-5-4-2z',
  split: 'M21 47V26L6 12v8L0 6 14 0v6h-5l15 14L39 6h-5V0l14 6-6 14v-8L27 26v21z',
  drone: 'M25 14l11 7v9l-11 8-11-8v-9z M21 23v5h8v-5z M2 6h14v4h-5l4 8-4 2-5-10H2z M48 6H34v4h5l-4 8 4 2 5-10h4z M15 39l4 3-5 6h-5z M35 39l-4 3 5 6h5z',
  surge: 'M17 0h16v5h-3v9l9 9v21l-6 4H17l-6-4V23l9-9V5h-3z M16 27v12h18V27z M23 28h4v4h4v3h-4v3h-4v-3h-4v-3h4z',
  explosive: 'M25 0l5 14 14-9-5 14 11 5-11 5 5 14-14-9-5 14-5-14-14 9 5-14-11-5 11-5L6 5l14 9z M16 20v8h16l5-4-5-4z',
  second_wind: 'M24 1l20 8v14c0 11-10 20-20 25C14 43 4 34 4 23V9zm3 8L14 27h9l-3 13 16-19H25z'
};

function silhouette(shape, box, className) {
  return `<svg class="${className}" viewBox="${box}" aria-hidden="true"><path fill-rule="evenodd" d="${shape}"/></svg>`;
}

export function weaponIcon(id) {
  return silhouette(WEAPON_SHAPES[id], '0 0 52 30', 'weapon-icon');
}

export function perkIcon(id) {
  return silhouette(PERK_SHAPES[id], '0 0 50 48', 'perk-icon');
}

export function updateVolumeLabel(slider) {
  slider.nextElementSibling.value = `${Math.round(Number(slider.value) * 100)}%`;
}
