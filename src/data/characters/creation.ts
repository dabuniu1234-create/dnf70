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
} as const satisfies Record<CharacterId, { story: string; skills: PreviewSkills }>;
