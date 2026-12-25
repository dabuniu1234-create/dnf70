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
  heroAnchorFor,
  HERO_ANCHOR_SPECS,
  resolveAppearance,
  resolveWeaponArtKey,
  weaponArtPath,
  shouldOverlayWeaponArt,
  WEAPON_ART_KEYS,
  WEAPON_TYPE_SCALE,
} from './appearance';
import { modelIdFor } from './characters/careers';
import {
  extractAndEraseHeroBlade,
  extractAndEraseSwordmasterBlade,
  armorHelmetPaletteOf,
  recolorHeroFramePixels,
} from './appearance-pixels';
import { createEpic12Bag } from '../ui/inventory-data';

describe('统一角色外观解析与换装', () => {
  it('角色预览显示恶魔的奴隶本体，装扮预览仍显示碧海冲浪', () => {
    const bag = createEpic12Bag('swordmaster');
    bag.equipFromBag(bag.add('codex_emo_nuli').uid, 'weapon');
    const wardrobe = createInitialWardrobeState();
    wardrobe.equippedWeaponCosmetic = '碧海冲浪';
    const base = resolveAppearance('swordmaster', bag, wardrobe, undefined, { weaponCosmetic: null });
    const dressed = resolveAppearance('swordmaster', bag, wardrobe);
    expect(weaponArtPath(base.weaponArtKey!)).toBe('./assets/icons/equipment/codex_emo_nuli.webp');
    expect(dressed.weaponArtKey).toBe('summer_greatsword');
    expect(base.bodyKey).not.toBe(dressed.bodyKey);
    expect(wardrobe.equippedWeaponCosmetic).toBe('碧海冲浪');
  });

  it('默认从 +12 史诗背包解析出装备品级、武器模型 key 与强化流光等级', () => {
    const bag = createEpic12Bag('swordmaster');
    const wardrobe = createInitialWardrobeState();
    const app = resolveAppearance('swordmaster', bag, wardrobe);

    expect(app.topSet).toBeNull();
    expect(app.armorRarities.top).toBe('ss');
    expect(app.armorSlots.top.armorType).toBe('重甲');
    expect(app.weaponRarity).toBe('ss');
    expect(app.weaponArtKey).toBe('item:ss_qiannian');
    expect(weaponArtPath(app.weaponArtKey!)).toBe('./assets/icons/equipment/ss_qiannian.webp');
    expect(app.weaponEnhance).toBe(12);
    expect(enhanceGlowStyle(app.weaponEnhance)?.level).toBe(12);
  });

  it('resolveWeaponArtKey 覆盖 5 类武器×品级、具名屠戮之刃、武器装扮与空手', () => {
    expect(WEAPON_ART_KEYS.length).toBe(56);
    const keys = ['relic_scale_blade','ss_qiannian'].map(id => resolveWeaponArtKey('光剑','ss',id,null));
    expect(new Set(keys).size).toBe(2);
    expect(weaponArtPath(resolveWeaponArtKey('巨剑','blue','wp_blue60_greatsword',null)!)).toBe('./assets/icons/items/item_w_greatsword.webp');
    expect(resolveWeaponArtKey(null, null, null, null)).toBeNull();
    expect(resolveWeaponArtKey('光剑', 'ss', 'ss_qiannian', null)).toBe('item:ss_qiannian');
    expect(resolveWeaponArtKey('太刀', 'ss', 'ss_yueguang', null)).toBe('item:ss_yueguang');
    expect(resolveWeaponArtKey('太刀', 'pink', 'wp_tulu', null)).toBe('item:wp_tulu');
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
    expect(blueApp.armorSlots.top).toMatchObject({ rarity: 'blue', armorType: '重甲' });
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

  it('基础五职业切换武器装扮时 bodyKey 同步更新，且 extractAndEraseHeroBlade 支持基础鬼剑士长剑替换', () => {
    for (const id of ['sword', 'gun', 'mage', 'fighter', 'priest'] as const) {
      const bag = createEpic12Bag('swordmaster');
      const w0 = createInitialWardrobeState();
      const w1 = createInitialWardrobeState();
      w1.equippedWeaponCosmetic = '炎龙啸天';
      const a0 = resolveAppearance(id, bag, w0);
      const a1 = resolveAppearance(id, bag, w1);
      expect(a1.weaponCosmetic).toBe('炎龙啸天');
      expect(a1.bodyKey).not.toBe(a0.bodyKey);
    }

    // 合成基础鬼剑士持剑单帧：躯干中心 x=60，斜向右下延伸银灰剑刃
    const w = 160;
    const h = 160;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 16; y < 140; y++) {
      for (let x = 52; x <= 68; x++) {
        const i = (y * w + x) * 4;
        data[i] = 48;
        data[i + 1] = 42;
        data[i + 2] = 52;
        data[i + 3] = 255;
      }
    }
    // 红色鬼手
    for (let y = 78; y <= 88; y++) {
      for (let x = 54; x <= 60; x++) {
        const i = (y * w + x) * 4;
        data[i] = 175;
        data[i + 1] = 45;
        data[i + 2] = 48;
        data[i + 3] = 255;
      }
    }
    // 悬空斜向右下银灰剑身
    for (let t = 0; t < 48; t++) {
      const bx = 84 + t;
      const by = 92 + t;
      for (let dy = -1; dy <= 1; dy++) {
        const i = ((by + dy) * w + bx) * 4;
        data[i] = 185;
        data[i + 1] = 188;
        data[i + 2] = 196;
        data[i + 3] = 255;
      }
    }

    const span = extractAndEraseHeroBlade('sword', data, w, { x: 0, y: 0, width: w, height: h });
    expect(span).not.toBeNull();
    expect(span!.tipX).toBeGreaterThan(span!.hiltX + 40);
    expect(data[(110 * w + 102) * 4 + 3]).toBe(0);
    expect(data[(50 * w + 60) * 4 + 3]).toBe(255);
  });

  it('剑魂预览握持在右手掌心（near hand），同时擦除原左手护手和柄尾并保留手指', () => {
    const data = new Uint8ClampedArray(102 * 134 * 4);
    const pixel = (x: number, y: number) => (y * 102 + x) * 4;
    for (let t = 0; t < 50; t++) data.set([0, 236, 255, 255], pixel(68 + Math.floor(t / 2), 58 - t));
    data.set([80, 90, 120, 255], pixel(66, 62));
    data.set([80, 90, 120, 255], pixel(60, 76));
    data.set([210, 150, 118, 255], pixel(64, 69));
    const span = extractAndEraseHeroBlade('swordmaster', data, 102, { x: 0, y: 0, width: 102, height: 134 }, 'preview');
    expect(span).toMatchObject({ hiltX: 28, hiltY: 81, behindHand: false });
    expect(data[pixel(66, 62) + 3]).toBe(0);
    expect(data[pixel(60, 76) + 3]).toBe(0);
    expect(data[pixel(64, 69) + 3]).toBe(255);
  });

  it('剑魂奔跑斜下后拖帧识别近躯干端为握柄，且全职业配置奔跑头/背锚点偏移', () => {
    const w = 192;
    const h = 144;
    const data = new Uint8ClampedArray(w * h * 4);
    // 前倾躯干与头部（居中偏右 x=100..136, y=32..118）
    for (let y = 32; y <= 118; y++) {
      for (let x = 100; x <= 136; x++) {
        const i = (y * w + x) * 4;
        data[i] = 60;
        data[i + 1] = 60;
        data[i + 2] = 80;
        data[i + 3] = 255;
      }
    }
    // 斜左下后拖青色光剑（握柄靠近右手 (68, 72)，剑尖向外下延伸到 (24, 116)）
    for (let t = 0; t <= 44; t++) {
      const bx = 68 - t;
      const by = 72 + t;
      const ci = (by * w + bx) * 4;
      data[ci] = 45;
      data[ci + 1] = 215;
      data[ci + 2] = 248;
      data[ci + 3] = 255;
      const wi = (by * w + (bx + 1)) * 4;
      data[wi] = 240;
      data[wi + 1] = 250;
      data[wi + 2] = 255;
      data[wi + 3] = 255;
    }

    const span = extractAndEraseSwordmasterBlade(data, w, { x: 0, y: 0, width: w, height: h });
    expect(span).not.toBeNull();
    expect(span!.hiltY).toBeLessThan(span!.tipY);
    expect(span!.hiltX).toBeGreaterThan(span!.tipX + 30);
    expect(data[(94 * w + 46) * 4 + 3]).toBe(0);
    expect(data[(94 * w + 47) * 4 + 3]).toBe(0);
    expect(data[(70 * w + 115) * 4 + 3]).toBe(255);

    for (const spec of Object.values(HERO_ANCHOR_SPECS)) {
      expect(Number.isFinite(spec.runHeadDx)).toBe(true);
      expect(Number.isFinite(spec.runHeadDy)).toBe(true);
      expect(Number.isFinite(spec.runBackDx)).toBe(true);
      expect(Number.isFinite(spec.runBackDy)).toBe(true);
    }
  });

  it('五个基础职业的另一性别形象支持模型选择和外观锚点', () => {
    expect(modelIdFor('fighter', 'female')).toBe('fighter-female');
    expect(modelIdFor('fighter', 'male')).toBe('fighter');
    expect(modelIdFor('sword', 'female')).toBe('sword-female');
    expect(modelIdFor('gun', 'male')).toBe('gun-male');
    expect(modelIdFor('mage', 'male')).toBe('mage-male');
    expect(modelIdFor('priest', 'female')).toBe('priest-female');

    const bag = createEpic12Bag('swordmaster');
    const wardrobe = createInitialWardrobeState();
    wardrobe.equippedWeaponCosmetic = '炎龙啸天';
    const sfApp = resolveAppearance('sword', bag, wardrobe, undefined, undefined, 'sword-female');
    expect(sfApp.modelId).toBe('sword-female');
    expect(shouldOverlayWeaponArt(sfApp)).toBe(true);

    for (const altId of ['sword-female', 'gun-male', 'mage-male', 'fighter-female', 'priest-female'] as const) {
      const anchor = heroAnchorFor(altId, 'sword');
      expect(anchor.headDy).toBeLessThan(-70);
      expect(Number.isFinite(anchor.runHeadDx)).toBe(true);
    }
  });

  it('剑魂在 preview / idle / walk 姿态下返回剑锋朝右下方的 BladeSpan', () => {
    const w = 192;
    const h = 144;
    for (const pose of ['preview', 'idle', 'walk'] as const) {
      const buf = new Uint8ClampedArray(w * h * 4);
      for (let y = 30; y <= 120; y++) {
        for (let x = 70; x <= 115; x++) {
          const i = (y * w + x) * 4;
          buf[i] = 80;
          buf[i + 1] = 80;
          buf[i + 2] = 95;
          buf[i + 3] = 255;
        }
      }
      for (let t = 0; t <= 44; t++) {
        const bx = 118 + Math.round(t * 0.45);
        const by = 70 - t;
        const i = (by * w + bx) * 4;
        buf[i] = 45;
        buf[i + 1] = 215;
        buf[i + 2] = 248;
        buf[i + 3] = 255;
      }
      const spanRight = extractAndEraseSwordmasterBlade(buf.slice(), w, { x: 0, y: 0, width: w, height: h }, pose, 1);
      expect(spanRight).not.toBeNull();
      expect(spanRight!.tipX).toBeGreaterThan(spanRight!.hiltX);
      expect(spanRight!.tipY).toBeGreaterThan(spanRight!.hiltY);
      expect(spanRight!.hiltX).toBeLessThan(96);
      expect(spanRight!.behindHand).toBe(false);

      const spanLeft = extractAndEraseSwordmasterBlade(buf.slice(), w, { x: 0, y: 0, width: w, height: h }, pose, -1);
      expect(spanLeft).not.toBeNull();
      expect(spanLeft!.hiltX).toBe(pose === 'preview' ? 62 : 118);
      expect(spanLeft!.behindHand).toBe(true);
    }
    // move 姿态：朝右用近侧右手，朝左用远侧手（flipX 后仍是右手），且剑锋均斜向后下方
    const moveBuf = new Uint8ClampedArray(w * h * 4);
    for (let t = 0; t <= 44; t++) {
      const bx = 76 - t;
      const by = 72 + Math.round(t * 0.7);
      const i = (by * w + bx) * 4;
      moveBuf[i] = 45;
      moveBuf[i + 1] = 215;
      moveBuf[i + 2] = 248;
      moveBuf[i + 3] = 255;
    }
    const mRight = extractAndEraseSwordmasterBlade(moveBuf.slice(), w, { x: 0, y: 0, width: w, height: h }, 'move', 1);
    const mLeft = extractAndEraseSwordmasterBlade(moveBuf.slice(), w, { x: 0, y: 0, width: w, height: h }, 'move', -1);
    expect(mRight).toMatchObject({ hiltX: 79, hiltY: 71, behindHand: false });
    expect(mLeft).toMatchObject({ hiltX: 79, hiltY: 71, behindHand: false });
    expect(mRight!.tipX).toBeLessThan(mRight!.hiltX);
    expect(mRight!.tipY).toBeGreaterThan(mRight!.hiltY);
    expect(mLeft!.tipX).toBeLessThan(mLeft!.hiltX);
    expect(mLeft!.tipY).toBeGreaterThan(mLeft!.hiltY);
  });

  it('穿戴星辉战甲时在头部解析头盔配色，并将手臂/胸甲染为绯红金边且不污染轮廓外像素', () => {
    const bag = createEpic12Bag('swordmaster');
    const wardrobe = createInitialWardrobeState();
    const app = resolveAppearance('swordmaster', bag, wardrobe);
    expect(app.armorSlots.top.setId).toBe('set_ss_dawn_armor');
    expect(app.bodyKey).toContain('set_ss_dawn_armor');
    expect(armorHelmetPaletteOf(app)).not.toBeNull();

    const withHat = resolveAppearance('swordmaster', bag, wardrobe, { hat: 'sky1' });
    expect(armorHelmetPaletteOf(withHat)).toBeNull();

    const w = 100;
    const h = 120;
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 10; y <= 110; y++) {
      for (let x = 35; x <= 65; x++) {
        const i = (y * w + x) * 4;
        buf[i] = 140;
        buf[i + 1] = 142;
        buf[i + 2] = 148;
        buf[i + 3] = 255;
      }
    }
    recolorHeroFramePixels(buf, w, { x: 0, y: 0, width: w, height: h }, app);
    // 上身/手臂区域应呈绯红主导色（R > B + 40）
    const armChestIdx = (38 * w + 38) * 4;
    expect(buf[armChestIdx]!).toBeGreaterThan(buf[armChestIdx + 2]! + 40);
    // 轮廓外像素必须保持完全透明（无跑动横条残影）
    const outsideIdx = (60 * w + 10) * 4;
    expect(buf[outsideIdx + 3]).toBe(0);

    // 仅穿戴头盔（卸下上衣）时，只解析头盔配色，绝不把肩膀/上衣染红
    const helmOnlyBag = createEpic12Bag('swordmaster');
    helmOnlyBag.unequipToBag('top');
    const helmOnlyApp = resolveAppearance('swordmaster', helmOnlyBag, wardrobe);
    expect(helmOnlyApp.armorSlots.shoulder.setId).toBe('set_ss_dawn_armor');
    expect(helmOnlyApp.armorSlots.top.setId).toBeNull();
    expect(armorHelmetPaletteOf(helmOnlyApp)).not.toBeNull();
    const helmOnlyBuf = new Uint8ClampedArray(w * h * 4);
    for (let y = 10; y <= 110; y++) {
      for (let x = 35; x <= 65; x++) {
        const i = (y * w + x) * 4;
        helmOnlyBuf[i] = 140;
        helmOnlyBuf[i + 1] = 142;
        helmOnlyBuf[i + 2] = 148;
        helmOnlyBuf[i + 3] = 255;
      }
    }
    recolorHeroFramePixels(helmOnlyBuf, w, { x: 0, y: 0, width: w, height: h }, helmOnlyApp);
    const helmOnlyTorso = (38 * w + 38) * 4;
    expect(helmOnlyBuf[helmOnlyTorso]).toBe(140);
    expect(helmOnlyBuf[helmOnlyTorso + 1]).toBe(142);
    expect(helmOnlyBuf[helmOnlyTorso + 2]).toBe(148);
  });
});
