// Minimal stand-ins for the browser app's modules. The 3D renderer only needs `NEUTRAL` at
// runtime; the rest of this page feeds it precomputed HumanFrame/articulator data.
export const NEUTRAL = {
  jaw: 0.6,
  tbX: 2.9,
  tbY: 6.85,
  ttX: 6.45,
  ttY: 7.3,
  ttCurl: 0.0,
  root: 0.0,
  lipAp: 0.7,
  lipProt: 0.2,
  lipWidth: 0.5,
  labiodental: 0.0,
  velum: -0.15,
  larynx: 0.0,
  epilarynx: 0.0,
  ventricular: 0.0,
  lateral: 0.0,
  dorsum: 0.0,
};
