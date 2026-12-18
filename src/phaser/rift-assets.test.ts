import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { stageThemesForDungeon, themeForDungeonRoom } from './pixel/themes';
import { hasStageArt, stageBackdropPath, stageFloorPath } from './assets';
import { ghostArtFor, CITY_ART, KINGDOM_ART } from './ghost-train-art';
import { CITY, KINGDOM } from '../sim/otherworld';
import { createDungeonRun } from '../sim/dungeon-run';

it.each([CITY,KINGDOM])('%s 实战房间、舞台资源、怪物与战车图集一致', id=>{
  const rooms=createDungeonRun(id).rooms;
  const stages=stageThemesForDungeon(id);
  const hashes=new Set<string>();
  expect(stages).toHaveLength(rooms.length);
  rooms.forEach((room,i)=>{
    const theme=themeForDungeonRoom(id,i);
    expect(stages[i]).toBe(theme);
    expect(theme.name).toBe(room.name);
    expect(hasStageArt(theme.id)).toBe(true);
    for(const path of [stageBackdropPath(theme.id),stageFloorPath(theme.id)]) {
      hashes.add(createHash('sha256').update(readFileSync('public/'+path)).digest('hex'));
    }
    for(const s of room.spawns) expect(ghostArtFor(id,s.name),s.name).toBeDefined();
  });
  expect(hashes.size).toBe(12);
  const art=id===CITY ? CITY_ART : KINGDOM_ART;
  if(id===KINGDOM) expect(art.some(a=>a.id==='cart')).toBe(true);
  for(const spec of art) {
    const data=readFileSync('public/'+spec.path);
    expect([data.readUInt32BE(16),data.readUInt32BE(20),data[25]]).toEqual([1536,960,6]);
  }
});
