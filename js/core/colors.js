// Palettes by job: amounts, above/below, and categories. Category sets were checked for
// color-blind separation in both themes (see tests/unit.mjs).
export const ramps = {
  blue: { light: ['#cfe4fb', '#9dc8f7', '#6aabf1', '#338ced', '#1b64be', '#0e3d7e'], dark: ['#17304b', '#134a8c', '#1b64be', '#338ced', '#79b4f4', '#c3dcfa'] },
  amber: { light: ['#fde5cf', '#fbc595', '#f59d58', '#e0742b', '#b04f12', '#6f2f08'], dark: ['#3a2617', '#6b3610', '#a04c14', '#d96f28', '#f3a062', '#fbd3ad'] },
  green: { light: ['#d9efdd', '#a5d8b0', '#69b982', '#35965c', '#17703f', '#0a4726'], dark: ['#17301f', '#1d5233', '#237a48', '#3fa567', '#7fcd98', '#c8efd1'] },
  heat: { light: ['#f9cdb9', '#f19a7c', '#e0654c', '#bd3430', '#7f1722'], dark: ['#55211f', '#8c2a2a', '#cc4536', '#f08055', '#fccb9c'] },
};
export const diverging = {
  light: ['#1b64be', '#84b9f3', '#e6e7e8', '#f0a08c', '#c23a30'],
  dark: ['#79b4f4', '#2a64a8', '#3d4146', '#a34637', '#f28c78'],
};
export const categories = {
  light: ['#257de0', '#f47230', '#00b894', '#8a3fb0'],
  dark: ['#4a9cf0', '#e76624', '#00a888', '#a845b8'],
};
export const other = { light: '#8b9096', dark: '#8b9096' };
export const noData = { light: '#c9ccd0', dark: '#4a4f56' };
// rows: second variable low to high; columns: first variable low to high
export const bivariate = [['#e4e4e6', '#a5dcd8', '#5ac8c0'], ['#dcb0d2', '#a4a4ca', '#5698b9'], ['#be64ac', '#8c62aa', '#3b4994']];
