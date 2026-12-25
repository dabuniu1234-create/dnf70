import type { LegacyCharacterId as CharacterId } from './index';

export const NEW_CHARACTER_LEVEL = 1;
export const NEW_CHARACTER_GOLD = 100;

type PreviewSkills = readonly [string, string, string, string, string];

export const CHARACTER_CREATION = {
  swordmaster: {
    story: '鬼手发作的那一夜，他折断了佩剑。此后他戴上铁环，从木剑练起，走访各地的铸剑师与武馆。听说艾尔文防线再次出现了异常波动，他带上新铸的剑，想查清当年失控的缘由。',
    skills: ['sm_basic_1', 'sm_uppercut', 'sm_ghostslash', 'sm_silver', 'sm_triple'],
  },
  berserker: {
    story: '边境村庄遭袭时，他为了救出同伴，解开了压制鬼手的铁链。那一夜之后，血气随每次心跳涌进手臂。他背着旧巨剑来到艾尔文防线，寻找能让他清醒握剑的办法。',
    skills: ['bz_basic_1', 'bz_bengshan', 'bz_shizijian', 'bz_shihun_zhishou', 'bz_siwang_kangju'],
  },
  asura: {
    story: '失去视力后，他曾靠听水滴落地练习辨位，后来连岩层下的震动也能察觉。近日，来自格兰之森的怪异波动打乱了这份平静。他循着震动来到艾尔文防线，打算亲自走进林中。',
    skills: ['as_basic_1', 'as_dilie', 'as_bingren', 'as_baoyan', 'as_xieguang'],
  },
  'soul-bender': {
    story: '他解开了束缚左臂的抑制铁环，与徘徊在幽冥边境的九大鬼神定下契约。循着艾尔文防线深处渗出的暗影波动，他展开鬼阵步入迷雾。',
    skills: ['sb_basic_1', 'sb_ghost_slash', 'sb_kazan', 'sb_bremen', 'sb_saya'],
  },
  ghostblade: {
    story: '在濒死之际与怨鬼合二为一的剑士，获得了操纵幻鬼与本体双线协同的鬼神剑术。他提刀踏入艾尔文防线，以迅疾无双的鬼步斩断一切异变。',
    skills: ['gb_basic_1', 'gb_guibu', 'gb_lianzhuan', 'gb_huangui_lianzhan', 'gb_gongming_lihun'],
  },
  launcher: {
    story: '出身天界重火器工坊的精锐炮手，肩扛巨型手炮与激光兵装穿越天空之城降临阿拉德。无论前方涌来多少魔物，都能以纵深贯穿的炽热炮火一扫而空。',
    skills: ['ln_basic_1', 'ln_anti_tank', 'ln_gatling', 'ln_flamethrower', 'ln_laser'],
  },
  elementalist: {
    story: '自幼在魔界元素潮汐中觉醒四系亲和的天才魔法师，能随心驾驭火、冰、光、暗四种元素。为了追寻失落的古代魔力源头，她步入格兰之森展开元素洪流。',
    skills: ['el_basic_1', 'el_jack_o_lantern', 'el_frosty_head', 'el_pluto', 'el_sun_burst'],
  },
} as const satisfies Record<CharacterId, { story: string; skills: PreviewSkills }>;
