/** 数组按主线与支线入口交错排列，领主保持末位。 */
export const PIRATE_ROUTE = [
  { name: '货运甲板', stage: 'pirates-train', col: 0, row: 1, next: [1] },
  { name: '绞盘货舱', stage: 'pirates-train-winch', col: 1, row: 1, next: [3, 2] },
  { name: '风帆瞭望台', stage: 'pirates-train-lookout', col: 1, row: 0, next: [1] },
  { name: '蒸汽动力室', stage: 'pirates-train-engine', col: 2, row: 1, next: [5, 4] },
  { name: '潮汐密舱', stage: 'pirates-train-tide', col: 2, row: 2, next: [3] },
  { name: '落日驾驶舱', stage: 'pirates-train-helm', col: 3, row: 1, next: [] },
] as const;
export const LOOKOUT = 2;
export const TIDE = 4;
