// Public catalog shared with both STAGE screens. Only data is served as JS.
export const plans = Object.freeze([
  {capacity:1, mxn:300},
  {capacity:3, mxn:499},
  {capacity:5, mxn:699},
  {capacity:8, mxn:899},
  {capacity:10, mxn:1100}
].map(item=>Object.freeze(item)));
