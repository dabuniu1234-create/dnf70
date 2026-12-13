export const VILLAGE = 'painful-village';
export const BELL = 2;
export const CISTERN = 4;
export const VILLAGE_ROUTE = [
  { name: '封村栅门', stage: VILLAGE, col: 0, row: 1, next: [1] },
  { name: '灰烬集市', stage: VILLAGE + '-market', col: 1, row: 1, next: [3, BELL] },
  { name: '丧钟楼', stage: VILLAGE + '-bell', col: 1, row: 0, next: [1] },
  { name: '黑水磨坊', stage: VILLAGE + '-mill', col: 2, row: 1, next: [5, CISTERN] },
  { name: '地下净水池', stage: VILLAGE + '-cistern', col: 2, row: 2, next: [3] },
  { name: '裂镜长廊', stage: VILLAGE + '-mirror', col: 3, row: 1, next: [6] },
  { name: '逆风祭坛', stage: VILLAGE + '-altar', col: 4, row: 1, next: [] },
] as const;
