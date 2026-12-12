import { describe, expect, it } from 'vitest';
import {
  buyCashGoods,
  createInitialWardrobeState,
  equipCashGoods,
  findCashGoods,
  unequipAvatarSlot,
  unequipCashCosmetic,
} from './cash-shop';
import {
  accessoryForSlot,
  enhanceGlowStyle,
  resolveAppearance,
  resolveWeaponArtKey,
  WEAPON_ART_KEYS,
  WEAPON_TYPE_SCALE,
} from './appearance';
import { extractAndEraseSwordmasterBlade, recolorHeroFramePixels } from './appearance-pixels';
import { createEpic12Bag } from '../ui/inventory-data';

describe('统一角色外观解析与换装', () => {
  it('默认从 +12 史诗背包解析出装备品级、武器模型 key 与强化流光等级', () => {
    const bag = createEpic12Bag('swordmaster');
    const wardrobe = createInitialWardrobeState();
    const app = resolveAppearance('swordmaster', bag, wardrobe);

    expect(app.topSet).toBeNull();
    expect(app.armorRarities.top).toBe('ss');
    expect(app.armorSlots.top.armorType).toBe('重甲');
    expect(app.weaponRarity).toBe('ss');
    expect(app.weaponArtKey).toBe('ep_lightsaber');
    expect(app.weaponEnhance).toBe(12);
    expect(enhanceGlowStyle(app.weaponEnhance)?.level).toBe(12);
  });

  it('resolveWeaponArtKey 覆盖 5 类武器×品级、具名屠戮之刃、武器装扮与空手', () => {
    expect(WEAPON_ART_KEYS.length).toBe(56);
    expect(resolveWeaponArtKey(null, null, null, null)).toBeNull();
    expect(resolveWeaponArtKey('光剑', 'ss', 'ss_qiannian', null)).toBe('ep_lightsaber');
    expect(resolveWeaponArtKey('太刀', 'ss', 'ss_yueguang', null)).toBe('ep_katana');
    expect(resolveWeaponArtKey('太刀', 'pink', 'wp_tulu', null)).toBe('ep_katana2');
    expect(resolveWeaponArtKey('巨剑', 'blue', 'wp_blue60', null)).toBe('greatsword');
    expect(resolveWeaponArtKey('短剑', 'purple', 'wp_purple60', null)).toBe('shortsword_r2');
    expect(resolveWeaponArtKey('钝器', 'pink', 'wp_pink65', null)).toBe('club_r3');
    expect(resolveWeaponArtKey('光剑', 'brave', 'wp_brave', null)).toBe('lightsaber_r4');
    // 武器装扮优先于物理武器纹理
    expect(resolveWeaponArtKey('太刀', 'ss', 'ss_yueguang', '圣翼苍穹')).toBe('holywing_katana');
    // 空手时不凭空长出武器
    expect(resolveWeaponArtKey(null, null, null, '圣翼苍穹')).toBeNull();
  });

  it('支持脱下防具/武器、切换防具与单件时装混搭，并驱动 bodyKey 变化', () => {
    const bag = createEpic12Bag('swordmaster');
    const wardrobe = createInitialWardrobeState();
    const baseKey = resolveAppearance('swordmaster', bag, wardrobe).bodyKey;

    // 脱下武器变为空手
    bag.unequipToBag('weapon');
    const unarmed = resolveAppearance('swordmaster', bag, wardrobe);
    expect(unarmed.weaponArtKey).toBeNull();
    expect(unarmed.bodyKey).not.toBe(baseKey);

    // 穿上背包里的 60 蓝重甲上衣
    const blueTop = bag.list().find((item) => item.itemId === 'ar_blue60_heavy_top')!;
    bag.equipFromBag(blueTop.uid, 'top');
    const blueApp = resolveAppearance('swordmaster', bag, wardrobe);
    expect(blueApp.armorSlots.top).toEqual({ rarity: 'blue', armorType: '重甲' });
    expect(blueApp.bodyKey).not.toBe(unarmed.bodyKey);

    // 穿全套苍穹之翼（天1）再混搭夏日下装并单卸帽子
    expect(buyCashGoods(wardrobe, 'set_sky1').ok).toBe(true);
    expect(buyCashGoods(wardrobe, 'av_bottom_summer').ok).toBe(true);
    const mixed = resolveAppearance('swordmaster', bag, wardrobe);
    expect(mixed.topSet).toBe('sky1');
    expect(mixed.bottomSet).toBe('summer');
    expect(mixed.shoesSet).toBe('sky1');
    expect(mixed.wingStyle).toBe('sky1');
    expect(accessoryForSlot('hat', mixed.hatSet)?.key).toBe('sky1_hat');

    unequipAvatarSlot(wardrobe, 'hat');
    const noHat = resolveAppearance('swordmaster', bag, wardrobe);
    expect(noHat.hatSet).toBeNull();
    expect(noHat.topSet).toBe('sky1');
    expect(noHat.bottomSet).toBe('summer');

    equipCashGoods(wardrobe, findCashGoods('pet_fox')!);
    equipCashGoods(wardrobe, findCashGoods('aura_spring')!);
    expect(resolveAppearance('swordmaster', bag, wardrobe).petId).toBe('fox');
    unequipCashCosmetic(wardrobe, 'pet');
    expect(resolveAppearance('swordmaster', bag, wardrobe).petId).toBeNull();
    expect(resolveAppearance('swordmaster', bag, wardrobe).auraId).toBe('spring');
  });

  it('recolorHeroFramePixels 按肩/衣/腰/裤/鞋分段着色，且 extractAndEraseSwordmasterBlade 精准提取并擦除原剑', () => {
    const bag = createEpic12Bag('swordmaster');
    const wardrobe = createInitialWardrobeState();
    buyCashGoods(wardrobe, 'set_sky1');
    buyCashGoods(wardrobe, 'av_bottom_summer');
    const app = resolveAppearance('swordmaster', bag, wardrobe);

    const w = 10;
    const h = 100;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (x === 0) {
          data[i] = 10;
          data[i + 1] = 10;
          data[i + 2] = 10;
          data[i + 3] = 255;
        } else if (x === 1 && y < 24) {
          data[i] = 230;
          data[i + 1] = 178;
          data[i + 2] = 148;
          data[i + 3] = 255;
        } else {
          data[i] = 110;
          data[i + 1] = 110;
          data[i + 2] = 120;
          data[i + 3] = 255;
        }
      }
    }

    recolorHeroFramePixels(data, w, { x: 0, y: 0, width: w, height: h }, app);
    expect(data[0]).toBe(10);
    const skinIdx = (10 * w + 1) * 4;
    expect([data[skinIdx], data[skinIdx + 1], data[skinIdx + 2]]).toEqual([230, 178, 148]);
    const topIdx = (42 * w + 4) * 4;
    expect(data[topIdx]!).toBeGreaterThan(170);
    const botIdx = (68 * w + 4) * 4;
    expect(data[botIdx + 2]!).toBeGreaterThan(data[botIdx]! + 60);

    // 剑魂光剑提取 + 擦除测试
    const bw = 20;
    const bh = 30;
    const bladeData = new Uint8ClampedArray(bw * bh * 4);
    for (let y = 2; y <= 22; y++) {
      const cyanI = (y * bw + 10) * 4;
      bladeData[cyanI] = 40;
      bladeData[cyanI + 1] = 210;
      bladeData[cyanI + 2] = 245;
      bladeData[cyanI + 3] = 255;
      // 紧邻 1px 白亮剑芯
      const coreI = (y * bw + 11) * 4;
      bladeData[coreI] = 235;
      bladeData[coreI + 1] = 250;
      bladeData[coreI + 2] = 255;
      bladeData[coreI + 3] = 255;
    }
    // 远端非光剑皮肤像素
    const keepI = (26 * bw + 3) * 4;
    bladeData[keepI] = 225;
    bladeData[keepI + 1] = 175;
    bladeData[keepI + 2] = 140;
    bladeData[keepI + 3] = 255;

    const span = extractAndEraseSwordmasterBlade(bladeData, bw, { x: 0, y: 0, width: bw, height: bh });
    expect(span).not.toBeNull();
    expect(span!.tipY).toBeLessThan(span!.hiltY);
    expect(bladeData[(12 * bw + 10) * 4 + 3]).toBe(0);
    expect(bladeData[(12 * bw + 11) * 4 + 3]).toBe(0);
    expect(bladeData[keepI + 3]).toBe(255);
  });

  it('extractAndEraseSwordmasterBlade 在奔跑拖刀姿态下按身体质心正确识别右上握柄与左下剑尖，且五系长度倍率符合加长标准', () => {
    expect(WEAPON_TYPE_SCALE['巨剑']!).toBeGreaterThanOrEqual(1.65);
    expect(WEAPON_TYPE_SCALE['太刀']!).toBeGreaterThanOrEqual(1.4);
    expect(WEAPON_TYPE_SCALE['光剑']!).toBeGreaterThanOrEqual(1.3);
    expect(WEAPON_TYPE_SCALE['巨剑']!).toBeGreaterThan(WEAPON_TYPE_SCALE['太刀']!);
    expect(WEAPON_TYPE_SCALE['太刀']!).toBeGreaterThan(WEAPON_TYPE_SCALE['光剑']!);
    expect(WEAPON_TYPE_SCALE['光剑']!).toBeGreaterThan(WEAPON_TYPE_SCALE['钝器']!);
    expect(WEAPON_TYPE_SCALE['钝器']!).toBeGreaterThan(WEAPON_TYPE_SCALE['短剑']!);

    const w = 120;
    const h = 100;
    const buf = new Uint8ClampedArray(w * h * 4);
    // 右侧放置角色身体暗色像素块（中心约 x=88, y=50）
    for (let y = 30; y <= 70; y++) {
      for (let x = 76; x <= 100; x++) {
        const i = (y * w + x) * 4;
        buf[i] = 48;
        buf[i + 1] = 46;
        buf[i + 2] = 62;
        buf[i + 3] = 255;
      }
    }
    // 从右手 (68, 46) 往左下方拖刀至剑尖 (24, 82)
    for (let t = 0; t <= 44; t++) {
      const x = Math.round(68 - t);
      const y = Math.round(46 + t * 0.82);
      for (let dy = -1; dy <= 1; dy++) {
        const i = ((y + dy) * w + x) * 4;
        buf[i] = 42;
        buf[i + 1] = 212;
        buf[i + 2] = 248;
        buf[i + 3] = 255;
      }
    }

    const span = extractAndEraseSwordmasterBlade(buf, w, { x: 0, y: 0, width: w, height: h });
    expect(span).not.toBeNull();
    // 握柄在右上方（更靠近身体），剑尖在左下方
    expect(span!.hiltX).toBeGreaterThan(span!.tipX + 25);
    expect(span!.hiltY).toBeLessThan(span!.tipY - 20);
  });
});
