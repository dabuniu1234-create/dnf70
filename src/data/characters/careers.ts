import type { LegacyCharacterId as CharacterId } from './index';

export type ProfessionId = 'sword' | 'gun' | 'mage' | 'fighter' | 'priest';
export type GenderId = 'male' | 'female';

export interface ProfessionGenderOption {
  readonly gender: GenderId;
  readonly label: '男' | '女';
  readonly modelId: string;
  readonly hasSpriteArt: boolean;
  readonly story?: string;
}

export interface CareerPath {
  readonly id: string;
  readonly name: string;
  readonly style: string;
  readonly skills: readonly string[];
  readonly combatId?: CharacterId;
}

export interface BasicSkillInfo {
  readonly id: string;
  readonly skillDefId: string;
  readonly name: string;
  readonly category: string;
  readonly mp?: number;
  readonly cooldown?: string;
  readonly command?: string;
  readonly description: string;
}

export interface Profession {
  readonly id: ProfessionId;
  readonly name: string;
  readonly defaultGender: GenderId;
  readonly genders: readonly ProfessionGenderOption[];
  readonly style: string;
  readonly story: string;
  readonly basics: readonly string[];
  readonly basicSkills: readonly BasicSkillInfo[];
  readonly careers: readonly CareerPath[];
}

/** 职业与技能展示数据来自 docs/design/70/class-roster-plan.md。只有已接入战斗的路线声明 combatId。 */
export const PROFESSIONS: readonly Profession[] = [
  {
    id: 'sword',
    name: '鬼剑士',
    defaultGender: 'male',
    genders: [
      { gender: 'male', label: '男', modelId: 'sword', hasSpriteArt: true },
      {
        gender: 'female',
        label: '女',
        modelId: 'sword-female',
        hasSpriteArt: true,
        story: '曾被帝国实验改造右臂、历经魔剑转移风暴幸存下来的女鬼剑士。她将异变的魔手与反抗军剑术融为一体，佩剑踏入艾尔文防线寻找彻底解放魔剑之力的道路。',
      },
    ],
    style: '用上挑制造浮空，用短连段和下劈衔接进攻。',
    story: '左臂因鬼手异变而寄宿着鬼神之力的剑士。他戴上沉重的抑制铁环，从木剑起日复一日磨砺剑技；闻听艾尔文防线涌现异常波动后，他佩剑前往林间探寻鬼手与灾变的真相。',
    basics: ['普通攻击', '上挑', '格挡', '鬼斩', '银光落刃'],
    basicSkills: [
      { id: 'base_sword_atk', skillDefId: 'sw_basic_1', name: '普通攻击', category: '普攻', command: 'X', description: '挥剑打出三段连续斩击，第 3 击将前方敌人重斩击退；冲刺与跳跃中也可接续突刺或下劈。' },
      { id: 'base_sword_upslash', skillDefId: 'sw_upslash', name: '上挑', category: '物理', mp: 10, cooldown: '2秒', command: 'Z', description: '从下向上挑斩，将敌人挑浮至空中。发动瞬间附带霸体，是浮空连击的经典起手技。' },
      { id: 'base_sword_guard', skillDefId: 'sw_guard', name: '格挡', category: '防御', mp: 5, cooldown: '2秒', description: '举剑抵挡来自正面的攻击（物理伤害吸收较高，魔法伤害吸收较少）；按住技能键可持续保持格挡姿态。' },
      { id: 'base_sword_ghost', skillDefId: 'sw_ghost', name: '鬼斩', category: '暗属性魔法', mp: 18, cooldown: '6秒', description: '将左臂鬼神之力附着于剑刃，向前斩出暗属性鬼气剑波，击飞并击倒前方敌人。' },
      { id: 'base_sword_silver', skillDefId: 'sw_silver', name: '银光落刃', category: '物理 · 空中', mp: 12, cooldown: '4秒', command: '跳跃中 Z', description: '跳跃或后跳中持剑向下急刺。下落高度越高伤害越强，落地瞬间产生震地冲击波击倒周围敌人。' },
    ],
    careers: [
      { id: 'swordmaster', name: '剑魂', combatId: 'swordmaster', style: '切换武器改变剑招，以高速连段追击敌人。', skills: ['里·鬼剑术', '流心系列', '拔刀斩', '幻影剑舞', '万剑归宗'] },
      { id: 'berserker', name: '狂战士', combatId: 'berserker', style: '用血气强化近战，在血量压力下寻找爆发机会。', skills: ['血之狂暴', '暴走', '怒气爆发', '崩山裂地斩', '血魔·弑天'] },
      { id: 'asura', name: '阿修罗', combatId: 'asura', style: '积累波动刻印，交替使用波动控场与刻印终结。', skills: ['波动刻印', '鬼印珠', '冰刃·波动剑', '邪光波动阵', '不动明王阵'] },
      { id: 'soul-bender', name: '鬼泣', combatId: 'soul-bender', style: '用鬼阵限制走位，把敌人集中到持续伤害区域。', skills: ['侵蚀之普戾蒙', '冰霜之萨亚', '鬼影鞭', '冥炎之卡洛', '第7鬼神：怖拉修'] },
      { id: 'ghostblade', name: '剑影', combatId: 'ghostblade', style: '让幻鬼先行落位，配合本体突进和共鸣夹击。', skills: ['鬼步', '幻鬼：一闪', '幻鬼：连击', '共鸣：离魂一闪', '冥灵断魂斩'] },
    ],
  },
  {
    id: 'gun',
    name: '神枪手',
    defaultGender: 'female',
    genders: [
      {
        gender: 'male',
        label: '男',
        modelId: 'gun-male',
        hasSpriteArt: true,
        story: '来自无法地带、性格沉稳果敢的天界男枪手。他精通精密火器改造与高速体术射击，跨越天空之海来到阿拉德大陆，以冷静精准的火力压制迎击强敌。',
      },
      { gender: 'female', label: '女', modelId: 'gun', hasSpriteArt: true },
    ],
    style: '以体术拉开距离，沿射线控制中远程战斗。',
    story: '出身天界精密枪械工坊与反抗军的女枪手，既精通远程火力压制，也擅长以凌厉腿法化解近身危机。她穿越天空之城的封锁降临阿拉德，用弹雨与体术在混战中掌控节奏。',
    basics: ['后撩踢', '浮空弹', '钉刺射', '刺踢', '上旋踢'],
    basicSkills: [
      { id: 'base_gun_knee', skillDefId: 'gn_knee', name: '后撩踢', category: '物理', mp: 10, cooldown: '2.1秒', command: 'Z', description: '抬腿向上猛踢，将身前敌人踢上空中。发动瞬间附带霸体，按住前方向键可向前滑步踢击。' },
      { id: 'base_gun_launch', skillDefId: 'gn_launch', name: '浮空弹', category: '物理', mp: 12, cooldown: '3.8秒', description: '射出一发特制重弹，命中的敌人会被高高打向空中，为后续空中连射或接技创造充裕时间。' },
      { id: 'base_gun_stomp', skillDefId: 'gn_stomp', name: '钉刺射', category: '物理 · 抓取', mp: 30, cooldown: '6秒', description: '滑铲将敌人铲倒并踩住（可抓取霸体敌人），随后向下连续补枪射击，冲击波波及周围目标。' },
      { id: 'base_gun_flash', skillDefId: 'gn_flash', name: '刺踢', category: '物理', mp: 18, cooldown: '4.4秒', description: '快速向前踢出一记直踢，将敌人远远踢开，并有一定几率使其陷入眩晕状态。' },
      { id: 'base_gun_spin', skillDefId: 'gn_spin', name: '上旋踢', category: '物理', mp: 20, cooldown: '4.5秒', description: '旋转身体向上连续踢击 3 次，击飞身侧敌人；滑铲或倒地时按攻击键可触发起身上旋踢。' },
    ],
    careers: [
      { id: 'ranger', name: '漫游枪手', style: '在中近距离交替使用左轮和枪刃，边射击边调整站位。', skills: ['花式枪术', '致命射击', '锁链截击', '枪舞', '移动射击'] },
      { id: 'launcher', name: '枪炮师', combatId: 'launcher', style: '对准纵深，用贯穿重炮清理同一条线上的敌人。', skills: ['反坦克炮', '激光炮', '聚焦喷火器', '量子爆弹', '远古粒子炮'] },
      { id: 'mechanic', name: '机械师', style: '切换无人机维持输出，并在适当时机引爆部署装置。', skills: ['机械改良', '机械引爆', 'G-1 科罗纳', 'G-2 旋雷者', 'G-3 捕食者', '空投支援'] },
      { id: 'spitfire', name: '弹药专家', style: '按敌群选择弹种，配合空中投掷和异常效果。', skills: ['超负荷装填', '感电手雷', '冰冻手雷', '聚合弹', '凝固汽油弹'] },
      { id: 'paramedic', name: '协战师', style: '轮转战服模件，在护盾、净化和火力之间切换。', skills: ['军械强化', '保护模件', '战服·护盾冲击', '战服·开拓射线', '系统·区域防御'] },
    ],
  },
  {
    id: 'mage',
    name: '魔法师',
    defaultGender: 'female',
    genders: [
      {
        gender: 'male',
        label: '男',
        modelId: 'mage-male',
        hasSpriteArt: true,
        story: '重获不死秘术「黑暗之眼」的魔界少年魔法师。他能毫不停歇地抽取元素魔力并化为连绵不绝的法术轰击，带着桀骜不驯的锐气来到艾尔文防线历练。',
      },
      { gender: 'female', label: '女', modelId: 'mage', hasSpriteArt: true },
    ],
    style: '用短施法和位移保持距离，等到安全窗口再出手。',
    story: '从魔界元素裂隙间走出的年轻魔法师，自幼在魔力潮汐中磨练出灵敏的直觉。为了追寻失落的古代魔力源头，她带着法杖来到艾尔文防线，以灵巧位移与元素魔法应对险境。',
    basics: ['普通攻击', '魔法星弹', '天击', '魔法护盾', '替身草人'],
    basicSkills: [
      { id: 'base_mage_atk', skillDefId: 'mg_basic_1', name: '普通攻击', category: '普攻', command: 'X', description: '挥舞法杖进行三段近战打击，第 3 击双手重挥击退敌人；跳跃或前冲时可顺势扫击挑空。' },
      { id: 'base_mage_orb', skillDefId: 'mg_orb', name: '魔法星弹', category: '光属性魔法', mp: 6, cooldown: '0.5秒', description: '发射带轻微追踪效果的星形魔法弹，飞行途中可用上下方向键微调弹道，命中后有几率穿透敌人。' },
      { id: 'base_mage_sky', skillDefId: 'mg_sky', name: '天击', category: '物理', mp: 10, cooldown: '2秒', command: 'Z', description: '挥杖向上猛挑，将敌人击飞至空中。施放时按住上或下方向键可先侧滑一步再出手。' },
      { id: 'base_mage_shield', skillDefId: 'mg_shield', name: '魔法护盾', category: '增益开关', mp: 30, cooldown: '5秒', description: '在全身展开一层魔力薄膜护盾，持续降低受到的物理与魔法伤害；再次施放即可关闭效果。' },
      { id: 'base_mage_phase', skillDefId: 'mg_phase', name: '替身草人', category: '脱身', mp: 20, cooldown: '30秒', command: '受击中 Space', description: '受击或倒地时瞬间瞬移脱身，原地留下替身草人并获得短暂无敌，拾取草人还可获得移速与攻速加成。' },
    ],
    careers: [
      { id: 'elementalist', name: '元素师', combatId: 'elementalist', style: '轮转四种元素，先聚怪再施放大范围魔法。', skills: ['元素点燃', '烈焰冲击', '冰墙', '天雷', '湮灭黑洞', '极冰盛宴'] },
      { id: 'summoner', name: '召唤师', style: '维持精灵和契约兽，标记目标使召唤物集中火力。', skills: ['下级精灵召唤', '魔力印记', '召唤兽狂化', '精灵献祭', '伊伽贝拉'] },
      { id: 'battle-mage', name: '战斗法师', style: '以矛棍贴身连击生成炫纹，积累后集中引爆。', skills: ['炫纹', '圆舞棍', '碎霸', '炫纹强压', '煌龙偃月'] },
      { id: 'witch', name: '魔道学者', style: '骑扫把变换位置，以药剂和实验装置持续封锁区域。', skills: ['扫把掌握', '熔岩药瓶', '魔道酸雨云', '电鳗碰撞机', '冰霜钻孔车'] },
      { id: 'enchantress', name: '小魔女', style: '消耗人偶资源治疗或增益，派出疯熊协助攻击。', skills: ['小魔女的偏爱', '禁忌诅咒', '细心缝补', '苦痛庭院', '疯熊守护'] },
    ],
  },
  {
    id: 'fighter',
    name: '格斗家',
    defaultGender: 'male',
    genders: [
      { gender: 'male', label: '男', modelId: 'fighter', hasSpriteArt: true },
      {
        gender: 'female',
        label: '女',
        modelId: 'fighter-female',
        hasSpriteArt: true,
        story: '在德罗斯与虚祖武道圣地修行的女格斗家。她把全身灵气与敏捷步法练至化境，面对格兰之森涌出的魔物，随时准备以疾风骤雨般的踢技与拳劲撕开防线。',
      },
    ],
    style: '用步法贴近对手，以短拳和踢击衔接连段。',
    story: '曾在虚祖山野与各地武馆锤炼筋骨的格斗家，将全身锻造为最可靠的兵器。面对格兰之森蔓延出的魔物骚动，他受邀驰援边境防线，准备以疾风般的步法与重踢破开重围。',
    basics: ['普通攻击', '上踢', '前踢', '下段踢', '瞬步'],
    basicSkills: [
      { id: 'base_fighter_atk', skillDefId: 'fg_basic_1', name: '普通攻击', category: '普攻', command: 'X', description: '以快拳接下段踢、中段踢与下劈收尾的四段体术连击，前冲肩撞后还可无缝衔接追击。' },
      { id: 'base_fighter_highkick', skillDefId: 'fg_highkick', name: '上踢', category: '物理', mp: 10, cooldown: '2秒', command: 'Z', description: '向前滑出一小步后竖直向上猛踢，将敌人踢浮至空中，动作前半段附带固定霸体判定。' },
      { id: 'base_fighter_hammer', skillDefId: 'fg_hammer', name: '前踢', category: '物理', mp: 10, cooldown: '2.7秒', description: '侧身踢出一记强力前踢，将身前敌人远远踹飞；按住前方向键可进一步延伸踢击距离。' },
      { id: 'base_fighter_lowkick', skillDefId: 'fg_lowkick', name: '下段踢', category: '物理', mp: 10, cooldown: '1.8秒', description: '贴近地面的高速低扫踢，可命中倒地敌人并造成严重硬直，命中后还会震出小范围冲击波。' },
      { id: 'base_fighter_flash', skillDefId: 'fg_flash', name: '瞬步', category: '位移', mp: 14, cooldown: '5秒', description: '瞬间向前疾冲突进 210px，若途中遭遇敌人则直接停在其身前，快速拉近近战距离。' },
    ],
    careers: [
      { id: 'nen-master', name: '气功师', style: '以念气保护自身，在中距离输出与近身压制之间切换。', skills: ['蓄念炮', '念气环绕', '念气罩', '狮子吼', '念兽·龙虎啸'] },
      { id: 'striker', name: '散打', style: '用柔化取消后摇，在短窗口内衔接重拳和踢击。', skills: ['强拳', '柔化肌肉', '闪步', '冲膝', '闪电之舞'] },
      { id: 'brawler', name: '街霸', style: '用投掷物施加异常，再用罗网聚拢敌人。', skills: ['强化投掷', '毒瓶投掷', '砖块投掷', '罗网投掷', '毒雷引爆'] },
      { id: 'grappler', name: '柔道家', style: '滑步切入后抓取投抛，重排敌人位置并串起后续投技。', skills: ['暴力抓取', '滑行抓取', '抛投调整', '空绞锤', '地狱风火轮'] },
    ],
  },
  {
    id: 'priest',
    name: '圣职者',
    defaultGender: 'male',
    genders: [
      { gender: 'male', label: '男', modelId: 'priest', hasSpriteArt: true },
      {
        gender: 'female',
        label: '女',
        modelId: 'priest-female',
        hasSpriteArt: true,
        story: '承受神圣启示洗礼、信念坚定的教团女圣职者。她手持神圣长法杖与十字圣徽踏出修道院，既能以神圣祝福守护同伴，也能用虔诚烈焰净化一切黑暗伪装者。',
      },
    ],
    style: '用重击争取先手，在交战间隙恢复体力。',
    story: '隶属圣职者教团的年轻修士，肩扛沉重巨兵行走在伪装者出没的荒野之中。他既能用神圣祝福为战友治愈伤痛，也能挥舞十字架与图腾以雷霆之势粉碎一切邪祟。',
    basics: ['普通攻击', '空斩打', '虎袭', '直拳冲击', '缓慢愈合'],
    basicSkills: [
      { id: 'base_priest_atk', skillDefId: 'pr_basic_1', name: '普通攻击', category: '普攻', command: 'X', description: '先以三段重拳贴身压制，第 4 击抡起巨兵由上而下重砸地面，将前方敌人狠狠击退。' },
      { id: 'base_priest_launcher', skillDefId: 'pr_launcher', name: '空斩打', category: '物理', mp: 0, cooldown: '2秒', command: 'Z', description: '用巨兵自下而上挑飞身前敌人并顺势回扫砸地，全程霸体且可在普通攻击中取消施放。' },
      { id: 'base_priest_smasher', skillDefId: 'pr_smasher', name: '虎袭', category: '物理 · 抓取', mp: 15, cooldown: '5秒', description: '抓取前方敌人推着冲刺一段距离后掷出，可抓起霸体与格挡目标，撞击并砸伤沿途敌人。' },
      { id: 'base_priest_lucky', skillDefId: 'pr_lucky', name: '直拳冲击', category: '物理', mp: 15, cooldown: '3秒', description: '连续挥出三记沉重直拳，最后一击附带额外暴击率加成并将敌人击退，可用方向键微调身位。' },
      { id: 'base_priest_slowheal', skillDefId: 'pr_slowheal', name: '缓慢愈合', category: '恢复', mp: 28, cooldown: '10秒', description: '施放神圣祈祷为自己或范围内生命比例最低的队友附加 20 秒持续回复，体力越高回复量越强。' },
    ],
    careers: [
      { id: 'crusader', name: '圣骑士', style: '用护盾、治疗与祝福支援，也能转入单人审判打法。', skills: ['荣誉祝福', '圣光守护', '圣愈之风', '圣灵之槌', '圣光沁盾'] },
      { id: 'infighter', name: '蓝拳圣使', style: '插下图腾进入拳击姿态，以俯冲和摆动躲招接拳。', skills: ['意念驱动', '俯冲直拳', '俯冲翔拳', '圣拳连击', '幻影化身'] },
      { id: 'exorcist', name: '驱魔师', style: '用重兵器压制横轴，配合式神与法阵封锁纵深。', skills: ['星落打', '封魔莲华', '式神：地之玄武', '式神：空之白虎', '法阵·万悟'] },
      { id: 'avenger', name: '复仇者', style: '攻击积累恶魔能量，变身后集中打出爆发。', skills: ['恶魔之力', '半魔化强化', '回旋飞镰', '黑暗之触', '魔化：末日审判者'] },
    ],
  },
];

export function professionForCombat(id: string): Profession | undefined {
  return PROFESSIONS.find((profession) => profession.careers.some((career) => career.combatId === id));
}

/** 按基础职业 ID 与性别解析实际使用的美术模型 ID（无独立性别图集时回退基础职业 ID） */
export function modelIdFor(classId: string, gender?: GenderId): string {
  const profession = PROFESSIONS.find((entry) => entry.id === classId);
  if (!profession) return classId;
  const preferred = gender ? profession.genders.find((entry) => entry.gender === gender) : undefined;
  const option = preferred ?? profession.genders.find((entry) => entry.gender === profession.defaultGender) ?? profession.genders[0];
  return option?.hasSpriteArt ? option.modelId : classId;
}
