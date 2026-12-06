/**
 * 十字斩 · 行为：缺省 2 段；在第 3 段有效帧开始前一直按住技能键，则追加第三下（S02「按住技能键追加第三下」）。
 * 分段伤害 / 出血见 BERSERKER_HIT_TABLES[bz_shizijian]。
 */

import { activeStartOf, hitCountOf } from '../../../core/frame-data';
import { SLOT_ACTIONS, type ActiveCast } from '../../../combat/skills';
import type { CombatEntity } from '../../../core/entity';
import type { Action } from '../../../input';
import { BERSERKER_CAST_RULES, BZ } from '../../../../data/characters/berserker';
import type { SkillBehavior } from '../behavior';
import type { BerserkerCombatWorld } from '../world';

export const shizijian: SkillBehavior = {
  skillId: BZ.shizijian,
  onCastFrame(_world: BerserkerCombatWorld, _entity: CombatEntity, cast: ActiveCast, held: ReadonlySet<Action> | undefined): void {
    const max = hitCountOf(cast.def.frame);
    const def = BERSERKER_CAST_RULES[BZ.shizijian]?.hitsByDefault ?? max;
    if (cast.hits >= max) return;
    const thirdStart = activeStartOf(cast.def.frame, def);
    if (cast.frame >= thirdStart) return; // 已进入（或越过）追加段起点，段数锁定
    cast.hits = held?.has(SLOT_ACTIONS[cast.slot] ?? 'attack') ? max : def;
  },
};
