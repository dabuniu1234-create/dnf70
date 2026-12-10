#!/usr/bin/env node
/**
 * 武器图鉴 HTML 生成器：把 72 把 55–70 级粉 / 史诗武器（docs/design/70/weapons-55-70.md）做成
 * 一张**单文件**图鉴页（5 页签 + 像素图标 base64 内联），直接双击就能看、也能发给别人。
 *
 * 用法：node tools/build-weapon-codex-html.js [--no-icons] [--strict-icons]
 *   产物：out/codex/weapons-55-70.html
 *   图标：out/codex/weapon-icons/<id>.png（64×64 图标）与 <id>-128.png（128×128 外观图）
 *
 * 像素图标来自 src/phaser/pixel/weapon-icon.ts（weaponIconDataURL，另一位成员维护的绘制器）。
 * 本脚本是 Node 脚本，不能直接 import .ts：借 vite 自带的 esbuild 把它从内存打包成 ESM 再加载，
 * 不落盘、不装依赖。绘制器文件不存在 / 正在改动 / 调用出错时，自动退回「品级色方块 + 名称首字」占位，
 * 等它就绪后重跑一次即可替换（--strict-icons 则直接报错退出，用于验证）。
 *
 * 设计：深色玻璃拟态 + 香槟金 #d8bf8c（alpha 分层、胶囊、上左 1px 高光边、回弹动效），不引入任何官方素材。
 * 包内 package.json 是 ESM，所以这里用 import（原来的 require 会报错）。
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_FILE = join(ROOT, 'out', 'codex', 'weapons-55-70.html');
const ICON_DIR = join(ROOT, 'out', 'codex', 'weapon-icons');
const ICON_RENDERER = join(ROOT, 'src', 'phaser', 'pixel', 'weapon-icon.ts');
const ARGS = new Set(process.argv.slice(2));

// ———————————————————————————————— 数据 ————————————————————————————————
// 来源：docs/design/70/weapons-55-70.md（国服 70 版本末期口径，研究员逐条查证）。
// 每条：[id 后缀, 名称, 品级 p=粉 / s=SS, 细分（图纸 / 远古 / 领主 / ''）, 等级, 等级备注, 基础攻击力（物 / 魔 / 独立）,
//        属性攻击, 特殊属性, 四维 / 速度 / 暴击, 置信度, 外观描述,
//        图标：bladeColor, bladeColor2, glowColor, hiltColor, accent]
// 图标颜色按 md「外观」列 + 属性攻击（火赤 / 冰蓝 / 光金 / 暗紫黑 / 无按外观描述）；形状由类型决定。
const RAW = {
  太刀: [
    ['liuguang', '流光星陨刀', 'p', '', 50, '经典', '539 / 596 / 342', '火', '攻击时 2% 几率落下陨石（固定伤害）；爆炎·波动剑 +1、鬼影闪 +1、鬼影三振剑 +1、暴击（通用）+2', '力量 +42 / 智力 +63 / 攻速 +8% / 施放 +4% / 物暴 +2% / 命中 −1% / 火抗 +24', '高', '刀身比一般太刀修长，橙红底色带火焰纹，挥动时拖火星', 0xff7a2a, 0xb8381a, 0xffb347, 0x3a2a1a, 'flame'],
    ['shizi_dou', '十字斩刀-斗', 's', '', 50, '经典', '509 / 556 / 333', '无', '三段斩 +2；三段斩第 3 击附带爆炸（浮空起手，PK 神器）', '力量 +40 / 智力 +61 / 施放 +4% / 物暴 +2% / 命中 −1%', '中', '窄长直刃，护手是醒目的十字形铁格，刀身暗红近黑', 0x5a1a1e, 0x2a0d10, undefined, 0xc0c4d0, 'none'],
    ['xuewu', '血舞旋月刀', 's', '', 50, '经典', '505 / 559 / 328~331', '无', '施放拔刀斩时刀刃轨迹生成 12 只血蝴蝶（视觉系特效，大转移前版本）', '力量 +39~40 / 智力 +59~61 / 攻速 +8% / 施放 +4% / 物暴 +2% / 命中 −1%', '中', '与流光星陨刀同轮廓但通体血红，刃面有暗色蝴蝶纹', 0xd8304a, 0x801020, undefined, 0x1a1218, 'blood'],
    ['lugu', '戮蛊的骨刃', 'p', '远古', 55, '', '508~520 / 561~572 / 待确认', '无', '无双波命中使敌人出血；拔刀斩、鬼影闪、噬魂封魔斩、无双波 攻击 +30%（PKC 远古粉被和谐）', '力量 +14~20 / 智力 +23~31', '中', '苍白骨刺拼成的弧形刀，表面有虫甲环纹，柄部带虫足', 0xe8e0c8, 0xa89c78, undefined, 0x5a4a3a, 'none'],
    ['tulu', '屠戮之刃', 's', '', 55, '', '624 / 待确认 / 416', '无', '攻击时 5% 几率使敌人出血；攻击出血状态敌人附加 30% 伤害（固伤技能同样生效）', '力量 +46 / 智力 +69 / 施放 +4% / 物暴 +2% / 命中 −1% / 抗魔 ≈74', '中', '刀刃是双排细密锯齿，像锯子多过像刀，暗红带血光', 0xb0202a, 0x6a0f16, undefined, 0x2a2530, 'blood'],
    ['yueguang', '月之光芒', 's', '', 55, '一说 50', '476~491 / 523~541 / 待确认', '无', '月光斩 Lv +5；月光斩冷却 +1s（鬼泣向）', '力量 +14~19 / 智力 +20~27 / 施放 +4% / 物暴 +2% / 命中 −1% / 攻速 +1%', '中', '细长弯月形刀身，淡蓝紫宝石质感，干净无纹饰', 0xe8e4f8, 0x9f98d8, 0xfff4c2, 0x1c2340, 'moon'],
    ['bantu', '班图族的寒毒', 's', '', 55, '', '待确认（※ 530 / 585 / 361）', '冰', '冰霜之萨亚 +2（一说 +5）、冰阵攻击间隔 −10%；冰刃·波动剑 +2；攻击时 2% 几率喷射毒雾', '抗魔 74', '低', '短宽的班图弯刀，冰蓝刀身覆白霜，柄缠兽皮', 0x7fd1ff, 0x3a7fb8, 0xd8f4ff, 0x6a4a2a, 'none'],
    ['shizi_shan', '十字斩刀-闪', 's', '', 55, '', '527 / 579 / 待确认', '无', '2012 版：鬼影斩 / 鬼影闪类技能加成（待确认）；2016 改版后为拔刀斩、猛龙断空斩、噬灵鬼斩、鬼影闪 攻击 +40%', '力量 +18 / 智力 +26（早期）/ 施放 +4% / 物暴 +2% / 命中 −1%', '低', '修长太刀，天蓝至湖蓝不透明刀身，与流光星陨刀同模板', 0x58b8e8, 0x2a6fa8, undefined, 0xd8dde8, 'none'],
    ['xueguang', '血光摄魂刃', 'p', '', 55, '', '532+ / 592+（2011 官方）；581 / 642 / 375（2012）', '无', '攻击时 5% 几率发射红色十字架（飞行道具）；攻击时 1% 几率恢复 2% HP、MP', '力量 +45 / 智力 +68（2012）/ 施放 +4% / 物暴 +2% / 命中 −1%', '高', '暗红宽刃太刀，刀身中线一道亮红血槽，挥动飘出红色十字', 0xa81a28, 0x5a0a12, 0xff3a4a, 0x1a1218, 'blood'],
    ['jixue', '汲血者的庇护', 'p', '', 60, '', '574 / 634 / 待确认（2011–12）', '无', '攻击时 2% 几率恢复 3% HP、2% MP；攻击时 3% 几率四维 +35 持续 20s', '抗魔 54 / HP MAX +200 / 力量 +43 / 智力 +65 / 施放 +4% / 物暴 +2% / 命中 −1%', '高', '紫红色宽刃太刀，刀柄缠着吸血须带状的红色饰物', 0xc04a8a, 0x6a2050, undefined, 0x3a1a2a, 'blood'],
    ['heidao', '黑刀-暗月', 'p', '图纸', 60, '', '574 / 634 / 待确认（2011）', '暗', '攻击时 2% 几率使敌人诅咒 10s（−84 四维）；暗月降临 +2、月光斩 +2', '抗魔 54 / 力量 +43 / 智力 +65 / 施放 +4% / 物暴 +2% / 命中 −1%', '高', '全黑刀身，与流光星陨刀同轮廓，刃口泛一线紫光', 0x2a2438, 0x141020, 0xb48cff, 0x1a1420, 'moon'],
    ['ailandela', '艾兰德拉的终极太刀', 's', '', 60, '', '593 / 655（2011 专题）', '无', '2011 版：攻击时 5% 几率使普通攻击附加魔攻伤害 Buff，持续 20s；后期版：所有技能 Lv +1、攻击时 5% 魔攻 +65', '抗魔 78 / 力量 +44 / 智力 +66 / 施放 +4% / 物暴 +2% / 命中 −1%', '中', '银白细刃，护手向两侧展开如翼，刀尖带蓝光', 0xe8ecf4, 0xa8b4c8, 0x8ad0ff, 0x5a6a8a, 'none'],
    ['taitan_taidao', '泰坦的净化太刀', 'p', '', 65, '', '621 / 687 / 61', '无', '波动刻印 +1、侵蚀之普戾蒙 +1、暴走 +1（觉醒 Buff 刀）', '抗魔 70 / 力量 +46 / 智力 +69 / 攻速 +8% / 施放 +4% / 物暴 +2% / 命中 −1%', '高', '灰钢色粗壮太刀，刀脊金色刻纹，柄头为泰坦徽记', 0x9aa3b2, 0x5a6270, 0xffd86b, 0x8a6a2a, 'none'],
    ['lanuo', '火焰之拉诺', 'p', '', 65, '', '621 / 687 / 待确认（2011-10 国服）', '火', '爆炎·波动剑 +2、鬼影闪 +2、远古记忆 +2', '抗魔 70 / HP MAX +200 / 力量 +46~50 / 智力 +69~73 / 攻速 +8% / 施放 +4% / 物暴 +2% / 命中 −1%', '高', '赤红弯曲刀身，刃口像燃烧的火舌，挥动有橙色余焰', 0xff4a2a, 0xa81a1a, 0xffb347, 0x3a1a12, 'flame'],
    ['xuehudie', '血蝴蝶之怒', 'p', '领主', 65, '', '614 / 681 / 381', '无', '攻击时 15% 出现血蝴蝶之影；跳跃攻击时 30% 出现血蝴蝶之影', '抗魔 70 / 力量 +42 / 智力 +65 / 施放 +4% / 物暴 +2%', '低', '血红太刀，刀身围绕一圈蝴蝶形光影，跳跃时蝴蝶散开', 0xe0304a, 0x88122a, 0xff8aa0, 0x2a1218, 'blood'],
    ['aluona', '阿罗那的拥抱', 's', '', 65, '', '645~650 / 711~720 / 410', '无', '攻击时 2% 几率使所有敌人束缚 3s；被攻击时 10% 几率使敌人中毒；瘟疫之罗刹 +2、鬼影闪 +3', '抗魔 95 / 力量 +49~53 / 智力 +73~78 / 施放 +4% / 攻速 +8% / 物暴 +2% / 命中 −1% / 毒抗 +17~19', '低', '暗紫太刀，刀身被藤蔓状黑色饰物环抱', 0x6a3a8a, 0x3a1a52, undefined, 0x1a1220, 'shadow'],
    ['longzu', '龙族之信仰', 'p', '', 70, '实装待确认', '736 / 813 / 462', '无（自带出血）', '暴击伤害 +10%；攻击时较高几率使敌人出血', '力量 +54 / 智力 +81 / 攻速 快速（加成待确认）/ 施放 +4%', '低', '宽刃太刀，暗金与暗红相间的龙鳞纹，刀格为龙头', 0xc89a3a, 0x7a1a1a, undefined, 0x3a2412, 'none'],
  ],
  光剑: [
    ['guangyan', '光炎剑-烈日裁决', 's', '', 50, '经典', '606 / 待确认 / 399', '无（光炎弹）', '普通攻击时发射光炎追踪敌人（普攻 / 里鬼剑术 / 上挑均可远程）', '力量 +48 / 攻速 +10% / 光剑精通 +1', '中', '直剑形光剑，光束炽白偏金，挥动时拖出火光尾迹', 0xffd070, 0xff7a2a, 0xffb347, 0x5a2a1a, 'flame'],
    ['tianxingzhe', '天行者', 's', '', 50, '经典', '待确认', '待确认', '光剑精通 +2、上挑 +1（另有一项与里鬼剑术冷却相关，待确认）', '施放 +2% / 命中 −1%', '低', '经典「蓝灯管」：细长蓝色光束，简洁金属剑柄', 0x3a8aff, 0xbfe0ff, 0x78c0ff, 0xb8bcc8, 'none'],
    ['tianji_qiankun', '天脊乾坤剑', 's', '', 50, '经典', '待确认', '火', '攻击时 2% 几率使敌人灼伤；攻击灼伤状态敌人附加 50% 伤害', '命中 −1%', '低', '红橙色光束，剑柄两侧有火焰状装饰（「火田鸡」）', 0xff6a2a, 0xffd0a0, 0xff9a4a, 0x6a2a1a, 'flame'],
    ['juguang', '聚光剑-破幻者', 's', '', 50, '经典', '待确认', '无', '普通攻击时发射剑气', '命中 −1%', '低', '绿色光束剑身，剑柄粗短（「绿灯管」）', 0x4ad06a, 0xc8ffd8, 0x8affaa, 0x3a4a3a, 'none'],
    ['shuanglong', '双龙魔影剑', 'p', '', 50, '经典', '528 / 510 / 342', '暗', '攻击时 2% 几率使敌人诅咒；300px 内队员暗抗 +15', '力量 +45 / 体力 +11 / 攻速 +10% / 命中 +1%', '高', '漆黑剑身（「黑光」），护手是两条对峙的龙形雕饰', 0x2a2438, 0x5a4a7a, 0xb48cff, 0x8a6a2a, 'shadow'],
    ['fuchou', '复仇之剑-夺魂者', 'p', '', 55, '', '470+ / 535+ / 375', '无', '破招伤害 +20%（PKC 14%）；破招时 20% 几率施放雷光爆炸', '力量 +45 / 体力 +10 / 攻速 +10%', '高', '浅蓝白色光束，护手向后弯成倒钩', 0xbfe0ff, 0xffffff, 0x8ad0ff, 0x5a6a8a, 'lightning'],
    ['qiannian', '千年之光', 's', '', 55, '', '567 / 572 / 385', '光', '300px 内队员物理防御 +10%；光属性强化 +20~24；破极兵刃 +2', '力量 +45 / 命中 −1%', '中', '金黄色光束剑身（「黄灯管」），剑柄细长', 0xfff6d8, 0xffd86b, 0xffe9a8, 0x3a3f55, 'none'],
    ['guyuxi', '天脊骨狱息', 's', '', 55, '', '※ 560 / 565（推算）', '冰', '攻击时 3% 几率使敌人冰冻；攻击冰冻状态敌人附加 50% 伤害', '力量 +52 / 攻速 +10%', '低', '冰蓝色光束，剑身外有冰晶光晕（「冰田鸡」）', 0x7fd1ff, 0xe8faff, 0xa8e4ff, 0x3a5a7a, 'none'],
    ['duanhun', '远古之断魂', 'p', '', 60, '', '544 / 604（2011 专题，物魔顺序疑倒置）', '无', '攻击时 3% 几率使敌人诅咒 7s（−25 四维）；攻击诅咒状态敌人附加 10% 伤害；破极兵刃 +2', '抗魔 54 / 力量 +40~43 / 命中 −1%', '高', '深蓝紫光束，剑柄缠古旧藤纹', 0x5a5ad8, 0xb0b0ff, 0x8080ff, 0x4a3a2a, 'none'],
    ['moyan', '蓝色恶魔之眼', 'p', '图纸', 60, '', '539 / 599（2011 韩服 +4 截图）', '光', '施放三段斩时使敌人感电；攻击感电敌人每次附加 200 伤害；光剑精通 +1、三段斩 +2', '抗魔 54 / 力量 +41~43 / 命中 −1%', '中', '蓝色光束，护手中央镶一颗蓝色圆形魔眼', 0x2a6aff, 0xa8c8ff, 0x5a8aff, 0x1a2a5a, 'none'],
    ['wange', '血之挽歌', 's', '', 60, '', '562 / 624（2011 专题）', '无', '光剑精通 +5（后期另 里·鬼剑术 +2、武器节制 +2）；2011-05 文称另有「3% 诅咒 → +50% 伤害」，待确认', '抗魔 78 / 力量 +44~52 / 物暴 +3~7% / 命中 +1~4%', '中', '血红色细长光束，剑身内有血丝状纹理', 0xd81a3a, 0xff8aa0, 0xff4a6a, 0x2a1218, 'blood'],
    ['wuxuan', '无轩之散魄', 's', '', 60, '', '※ 590 / 630（推算）', '无', '攻击时 3% 几率使全队进入无敌 / 祝福状态（2011：召唤 10 把小光剑 + 全队祝福 20s）', '力量 +52 / 命中 −1%', '低', '银白色宽光束，剑柄有无轩族图腾', 0xd8dce8, 0xffffff, 0xd0e8ff, 0x6a5a3a, 'none'],
    ['yiyuan', '远古遗愿', 'p', '', 65, '', '669 / 648 / 428（后期值）', '无', '破极兵刃 +1；破极兵刃效果 +20%（后期记 上升技能攻击力 +20%）', '力量 +73 / 攻速 +10% / 命中 −1%', '中', '浅金光束，剑柄缠布并挂一卷小卷轴', 0xf0d8a0, 0xfff4d8, 0xffe9a8, 0x8a5a2a, 'none'],
    ['bulanci', '火焰刃-布兰兹', 's', '', 65, '', '635 / 614 / 待确认', '无（拔刀斩附灼伤）', '施放拔刀斩时使命中敌人灼伤 7s（400 / 0.5s）；对灼伤敌人伤害 +20%（PKC 10%）', '力量 +51 / 命中 −1%', '中', '赤橙色光束，剑身被火焰包裹（「火刀」）', 0xff5a2a, 0xffc070, 0xff8a3a, 0x3a1a12, 'flame'],
    ['youlisi', '尤里斯的次元光剑', 'p', '远古', 68, '', '616 / 684 / 待确认', '无', '攻击出现 Miss 时 50% 几率施放次元斩', '抗魔 80 / 力量 +48 / 命中 −5%', '高', '紫黑色扭曲光束，剑身有裂隙状次元纹', 0x6a2a9a, 0xc88aff, 0xa04aff, 0x1a1220, 'shadow'],
    ['tianhen', '天痕秘印光剑', 'p', '', 70, '实装待确认', '640 / 634 / 420（早期）', '光', '光属性强化 +16；光剑精通 +1', '力量 +49~54 / 攻速 +10% / 命中 −1%', '低', '淡青白光束，剑身刻天痕秘印符文', 0xc8fff4, 0xffffff, 0x8affe0, 0x3a5a5a, 'none'],
  ],
  巨剑: [
    ['guoshang', '裁决刃-国殇', 'p', '', 50, '经典', '※ 580 / 440（2012 推算）', '无', '攻击时 1% 几率驱散敌人增益；血之狂暴 +2、幻影剑舞 +1、巨剑精通 +1', '力量 +42 / 攻速 −9% / 施放 −2% / 物暴 +3%', '中', '宽厚黑铁巨剑，剑脊有裁决纹章，剑格呈兽首', 0x4a4e58, 0x23262e, undefined, 0x8a6a2a, 'none'],
    ['kaluya', '卡露亚的教导-照胆', 'p', '', 50, '经典', '待确认', '无', '待确认（偏剑魂向，2011 年评价被国殇全面压制）', '待确认', '低', '卡露亚系列长巨剑，朴素铁灰，剑柄有教团刻印', 0x8a8f9a, 0x4a4e58, undefined, 0x3a3430, 'none'],
    ['gelang', '天选之剑-格朗', 'p', '', 55, '', '640+ / 480+ / 375', '无', '近距离武器攻击时伤害 +20%（以角色为中心 150px 内）', '力量 +44 / 攻速 +3%', '高', '黑棕色阔刃巨剑，剑身厚重，剑格宽大', 0x4a3426, 0x241a12, undefined, 0x8a6a3a, 'none'],
    ['apophis', '魔剑-阿波菲斯', 'p', '远古', 55, '', '待确认（※ 700 / 520 / 380）', '暗', '攻击时 10% 几率附加 1200 点伤害；代价：HP 上限 −400~500、每分钟 HP 回复 −204', '施放 −2% / 攻速 −8%；崩山裂地斩 +2、破极兵刃 +2、幻影剑舞 +2、血之狂暴 +1、刀魂之卡赞 +2、冥炎之卡洛 +2、波动刻印 +2、不动明王阵 +2', '中', '暗紫黑巨剑，剑身缠绕黑雾状怨念，剑格似张开的恶魔之口', 0x5a1a2a, 0x2a0a12, undefined, 0x1e1620, 'shadow'],
    ['fanzui', '裁决刃-罚罪', 's', '', 55, '', '待确认（※ 700 / 515 / 361）', '无', '噬魂之手 +5；自身 HP 50% 以上时 +50 力量；抓头命中时 20% 几率使敌人出血（对 EX 抓头有效）；2400 灿烂兑换', '待确认', '低', '与格朗同模板的黑棕色巨剑，剑身多一道血槽、颜色更暗', 0x3a261c, 0x1c120c, undefined, 0x6a4a2a, 'blood'],
    ['ziwu', '子午七星剑', 's', '', 55, '', '694 / 515 / 待确认（2013）', '无', '攻击时 5% 几率使武器耐久 −1 并 物理攻击力 +30%，持续 30s；攻击时 2% 几率使敌人破武器 / 破甲 7s', '施放 −2% / 力量 +46~50', '高', '青铜色巨剑，宽剑脊上嵌七颗星形铜钉', 0xb08a4a, 0x6a5226, undefined, 0x3a2a1a, 'none'],
    ['xielong', '邪龙魔剑', 's', '', 55, '', '※ 690 / 515（推算）', '无', '武器攻击力随角色等级增加（每级 +3 物攻，进图生效）', '施放 −2% / 攻速 −9% / 力量 +42', '低', '暗绿黑巨剑，剑身覆龙鳞，剑尖如龙爪', 0x2a4a3a, 0x12241c, undefined, 0x1a2a22, 'shadow'],
    ['lieyan', '死亡烈焰', 'p', '', 60, '', '725 / 544（2011 专题）', '无', '攻击时 5% 几率出现火焰爆炸', '抗魔 54 / 力量 +43~47 / 施放 −2% / 攻速 +2% / 火强 +8~10', '高', '暗红巨剑，刃口燃火（与幸存者的奥秘同模板）', 0xa82a2a, 0x5a1010, 0xff7a2a, 0x2a1a1a, 'flame'],
    ['fanji', '反击之首', 'p', '图纸', 60, '', '725 / 544（专题）；726 / 544（韩服 +4 截图）', '无', '破招攻击时 30% 几率自身暴击率 +20%、暴击伤害 +10%（PKC 暴伤 +5%）', '抗魔 54 / 力量 +43 / 施放 −2%', '高', '宽刃巨剑，护手呈盾形，剑脊刻反击纹', 0x9aa3b2, 0x4e5560, undefined, 0x8a6a2a, 'none'],
    ['xingcunzhe', '幸存者的奥秘', 's', '', 60, '', '749 / 562（2011 专题）', '无', '队伍中每有 1 名队员死亡：自身 +20 智力、攻速 / 移速 +2%、施放 +3%，持续 20s（最多叠 5 次）；巨剑精通 +2、45 级技能 +3', '抗魔 78 / 力量 +44~75 / 施放 −2% / 命中 +2%', '高', '暗红残破巨剑，剑身布满裂纹与刻痕', 0x8a2a2a, 0x3a1212, undefined, 0x2a1a1a, 'none'],
    ['taitan_jujian', '泰坦的战刃巨剑', 'p', '', 65, '', '785 / 589 / 61（2012）', '无', '血之狂暴 +1（独立攻击高于同级）', '抗魔 70 / 力量 +50~51 / 施放 −2% / 攻速 −8%', '高', '灰钢色厚重巨剑，刀脊金纹，泰坦风格', 0x9aa3b2, 0x525a68, undefined, 0xb08a3a, 'none'],
    ['nuli', '净化之恶魔的奴隶', 'p', '', 65, '', '812 / 595 / 待确认（后期值，2012 待确认）', '无', '暴走 +1、死亡抗拒 +3、武器节制 +2、物理攻击力 +20（「自带虫王卡」）', '力量 +70', '中', '猩红与漆黑相间，剑柄有被锁链缚住的恶魔浮雕', 0xc01a2a, 0x1a0e12, undefined, 0x2a1a1a, 'shadow'],
    ['dianju', '机械吉赛尔的电锯', 'p', '领主', 65, '', '791 / 596 / 395', '无', '近距离攻击时多段攻击次数 +2，每段附加 5% 伤害（PKC +3%）；近距离攻击 3% 几率使敌人出血 1s（100 / 0.5s）', '力量 +50 / 施放 −2% / 物暴 +7%', '中', '机械电锯造型，粗金属锯齿刃，攻击时锯齿旋转', 0xb8bcc8, 0x5a6270, undefined, 0xd88a2a, 'none'],
    ['emo_nuli', '恶魔的奴隶', 's', '', 65, '', '839 / 607 / 411', '无', '暴走 +2；暴走持续时间 +10s；物理攻击力 +30', '抗魔 95 / 力量 +61~81 / 攻速 −9%', '中', '深紫巨剑带血色纹，剑格为一对魔角', 0x5a2a7a, 0x2a1038, 0xff3a4a, 0x1a0e1a, 'blood'],
    ['ziran', '自然之恩赐巨剑', 'p', '', 70, '实装待确认', '930 / 697 / 462', '随机（火 / 冰 / 光 / 暗）', '随机赋予一种属性攻击（属强 +18、抗性 +12、2% 对应异常），持续 23s、冷却 25s', '力量 +54 / 攻速 −8% / 命中 +1%', '低', '翠绿与土黄相间，剑身缠藤蔓与四色元素光', 0x4aa85a, 0x8a7a3a, 0x9affaa, 0x5a3a1a, 'none'],
  ],
  短剑: [
    ['wuying', '无影剑-艾雷诺', 's', '', 50, '经典', '510~590 / 610~714 / 328~381（三版）', '无', '攻击时附加 30% 伤害（所有伤害含固伤）；深渊掉落或 900 灿烂兑换', '智力 +40~46 / 施放 +2% / 物暴 +2% / 魔暴 +2%', '中', '极短的无形剑，剑身半透明呈淡蓝白光，几乎看不到实体', 0x8aa8ff, 0x4b5fb8, 0xa0b8ff, 0x2a3050, 'none'],
    ['xieling', '邪灵饮血剑', 'p', '', 50, '经典', '待确认（※ 470 / 580 / 290）', '待确认', '攻击时附加 30% 伤害（PKC 无效；2010–2012 鬼泣「最便宜毕业武器」）', '智力、施放 +2%（待确认）', '低', '暗红短剑，剑身像浸过血，护手为獠牙状', 0x8a1a2a, 0x4a0a12, undefined, 0xe8e0c8, 'blood'],
    ['sichen', '四辰斩邪剑', 'p', '', 55, '', '510+ / 620+ / 待确认', '无', '施放鬼斩、月光斩、地裂波动剑、邪光斩时 50% 几率该技能 Lv +5（不超过 30 级上限）', '智力 +44 / 施放 +5% / 魔暴 +2%', '高', '细长直刃短剑，剑身刻四颗星辰纹', 0xd8dce8, 0x8a93a8, 0x9ad7ff, 0x2a3a5a, 'none'],
    ['leiming', '雷鸣剑-坎亚', 's', '', 55, '', '504~523 / 621~636 / 待确认', '光', '攻击时 3% 几率感电 10s；攻击感电敌人每次附加 400 伤害；3% 几率出现闪电', '智力 +37~46 / 魔暴 +2% / 施放 +2%', '中', '蓝白短剑，剑身缠绕电弧', 0xb8c8ff, 0x6a7fd8, undefined, 0x2a3a5a, 'lightning'],
    ['wanjian', '万剑之王-西方之焰', 's', '', 55, '', '待确认（※ 530 / 650 / 361）', '无', '短剑精通 +1；快捷栏每放一把短剑 攻速 +0.5%（最多 +3%；后期另 +5% 攻击力 / 把）', '智力 +52 / 施放 +2% / 魔暴 +2%', '中', '火焰色短剑，剑柄呈多剑汇聚的扇形', 0xffa040, 0xc03818, undefined, 0x4a2218, 'flame'],
    ['anfulasi', '安佛拉斯的暴怒', 'p', '', 60, '', '574 / 695 / 待确认', '无', '暴击伤害 +20%（PKC 10%）', '抗魔 54 / 智力 +43 / 施放 +2% / 魔暴 +2%', '高', '深红倒刺短剑，护手为兽爪', 0xa01a2a, 0x520810, undefined, 0xe8e0c8, 'blood'],
    ['xieying', '邪影之痕', 'p', '图纸', 60, '', '574 / 695 / 待确认', '无', '鬼影步 +1、波动爆发 +1（PK 向）', '抗魔 54 / 智力 +43 / 施放 +2% / 魔暴 +2% / 攻速 +5% / 移速 +5%', '高', '银白色西洋剑式细剑，剑柄细长', 0xd8dce8, 0x8a93a8, undefined, 0x3a3a4a, 'shadow'],
    ['posui', '破碎之命运', 's', '', 60, '', '749 / 718（2011 专题）', '无', '物理攻击力 +167、力量 +44（面板加成；2013 曾有不生效 BUG）', '抗魔 78 / 力量 +44 / 智力 +44 / 施放 +2% / 魔暴 +2%', '高', '金色短剑，剑身有破碎裂纹与光环', 0xffd86b, 0xa87a1a, 0xfff0b0, 0x6a4a1a, 'none'],
    ['taitan_ciji', '泰坦的突刺剑', 'p', '', 65, '', '待确认（※ 600 / 720 / 61）', '无', '侵蚀之普戾蒙 +1；独立 +55（绿阵 Buff 刀）', '抗魔 70 / 施放 +5%（待确认）/ 魔暴 +2%（待确认）', '低', '泰坦系列窄刃刺剑，灰钢色', 0x9aa3b2, 0x525a68, undefined, 0xb08a3a, 'none'],
    ['qingtong', '远古遗骸的青铜剑', 'p', '', 65, '', '600~621 / 712~752 / 待确认', '无', '刀魂之卡赞 +2、侵蚀之普戾蒙 +2、波动刻印 +2、不动明王阵 +1、鬼影闪 +1（觉醒 Buff 刀）', '抗魔 70 / 智力 +39~46 / 施放 +5% / 魔暴 +2%', '高', '青绿色锈蚀青铜短剑，剑柄缠古布', 0x5a9a7a, 0x2e5a44, undefined, 0x8a7a5a, 'none'],
    ['bulu', '布鲁之怨灵短剑', 's', '', 65, '', '640 / 775 / 411', '无', '攻击时 4% 几率出现布鲁的怨灵（幽灵影像，可打断技能）', '抗魔 95 / 力量 +47 / 智力 +47 / 施放 +2% / 魔暴 +2%', '中', '蓝白色半透明骨剑，像幽灵列车布鲁的骨刺', 0xa8d8ff, 0xe8f6ff, 0x78c0ff, 0xd8e0e8, 'none'],
    ['lingya', '钢铁之鳞牙', 'p', '领主', 65, '', '683 / 827 / 427', '无', '攻击时 3% 几率使敌人眩晕 2s', '智力 +46 / 施放 +2% / 魔暴 +5% / 命中 +1%', '高', '钢灰带鳞甲纹的短刺剑，取自黑鳞莫贝尼的鳞片', 0x7a8494, 0x3c424e, undefined, 0x2a2e38, 'none'],
    ['xiuluo', '天道之修罗剑', 'p', '', 70, '实装待确认', '669 / 810 / 420', '无', '邪光斩 +3、冥炎之卡洛 +3、死亡墓碑 +3；修罗邪光斩蓄气上限 +0.3s、蓄满攻击 +20%、大小 +20%、发射速度 +25%', '智力 +49 / 施放 +5% / 魔暴 +2%', '低', '紫金色短剑，剑身刻修罗火焰纹', 0x8a4ad8, 0xffd86b, 0xc88aff, 0x3a1a4a, 'flame'],
  ],
  钝器: [
    ['liyan', '戾眼灭魂槌', 'p', '', 50, '经典', '568 / 490 / 待确认', '无', '崩山裂地斩 +2、幻影剑舞 +1', '抗魔 23 / HP MAX +240 / 力量 +57 / 攻速 −1%（另 +2%）/ 物暴 +4% / 命中 +4%', '中', '独眼巨人的骨槌，槌头嵌一只闭合的巨眼', 0xe8e0c8, 0xa89c78, undefined, 0x5a4a3a, 'none'],
    ['leishen', '雷神之怒', 'p', '', 55, '', '590+ / 505+ / 待确认', '光', '攻击时 4% 几率施放红色闪电（约 5000 伤害）；幻影剑舞 +1、崩山裂地斩 +1', '力量 +65 / 命中 +1%', '高', '蓝色铁槌，槌身缠红色电弧', 0x3a5a9a, 0x1e2c4e, 0xff5a4a, 0x3a3430, 'lightning'],
    ['linghun', '灵魂伴侣-雷电', 's', '', 55, '', '待确认（※ 610 / 530 / 361）', '光', '施放拔刀斩、幻影剑舞（EX）命中时发动闪电（约 1000~2000，受光抗影响）；拔刀斩 +2、幻影剑舞 +2', '力量 +64 / 光强 +9 / 命中 +1% / 抗魔 74', '中', '成对的雷之槌，槌头两侧悬浮雷球', 0x5a7ad8, 0x2a3a7a, 0x9ad7ff, 0x3a3430, 'lightning'],
    ['xiemyu', '地狱邪目', 's', '', 55, '', '待确认（※ 690 / 590 / 361）', '无', '攻击时 5% 几率使自身失明 10s（视野 −80%、命中 −10%）；自身失明状态下攻击附加 50% 伤害', '力量 +78 / 物暴 +3% / 命中 +1%', '低', '猩红槌头嵌恶魔之眼，眼瞳发光', 0xb81a2a, 0x5a0a12, 0xffd86b, 0x2a1218, 'none'],
    ['huimie', '毁灭之本能', 'p', '', 60, '', '664 / 574 / 待确认', '无', '攻击时 3% 几率使敌人出血 5s（235 / 0.5s）；对出血敌人伤害 +10%（PKC 5%）「缩水版屠戮」', '抗魔 54 / 力量 +65 / 命中 +1% / 攻速 −1%（另 +2%）', '高', '黑铁棘刺槌，槌头带血槽', 0x3a3e48, 0x1a1c22, undefined, 0x2a1a1a, 'blood'],
    ['chixue', '赤血鬼影虫', 'p', '', 60, '', '664 / 574 / 待确认', '火', '攻击时附加 10% 伤害（PKC 5%）「缩水版无影」', '抗魔 54 / 力量 +65 / 命中 +1%', '高', '赤红巨槌，槌头裹火焰，柄缠红布', 0xd83a2a, 0x7a1410, 0xff9a3a, 0x8a2a2a, 'flame'],
    ['qilin', '怒雷麒麟', 's', '', 60, '', '686 / 593 / 待确认（2011 专题）', '光', '攻击时 5% 几率使敌人感电 4s，攻击感电敌人每次附加 230 伤害；攻击时 5% 几率出现闪电', '抗魔 78 / 力量 +66 / 命中 +1% / 攻速 −3%', '高', '麒麟头形槌，槌身覆麟片，缠雷弧', 0x6a8ab8, 0x3a4e6a, 0xc8f0ff, 0x8a6a2a, 'lightning'],
    ['lazimaer', '拉兹玛尔的咆哮巨锤', 'p', '', 65, '', '719 / 621 / 待确认', '无', '攻击时 3% 几率使敌人眩晕 3s（PKC 1s）；对眩晕敌人伤害 +10%（PKC 5%）；近距离武器攻击力 +5%', '抗魔 70 / 力量 +69 / 攻速 −3% / 命中 +1%', '高', '巨型双头战锤，锤面刻咆哮兽首', 0x9aa3b2, 0x5a6270, undefined, 0x3a2a1a, 'none'],
    ['huangjin', '矮人的巨力黄金锤', 's', '', 65, '', '898 / 648 / 待确认', '无', '钝器精通 +2；物理攻击力 +150；负重 +1.6kg、攻速 −10%', '力量 +115 / 抗魔 95 / 命中 +1%', '中', '巨大黄金锤，矮人风格铆钉，70 版本最重武器（6.6kg）', 0xffd86b, 0xb8860b, 0xfff0b0, 0x6a4a1a, 'none'],
    ['minghuo', '冥火钢牙', 'p', '领主', 65, '', '待确认', '火', '高几率眩晕；攻击时几率使敌人灼伤，期间造成更高伤害（全文待确认）', '待确认', '低', '钢制牙状槌头，燃着冥火', 0xb8bcc8, 0x5a6270, 0x7fe0c0, 0x2a2e38, 'flame'],
    ['nvshen', '战争女神之锤', 'p', '', 70, '实装待确认', '774 / 669 / 420（旧版）', '无', '跳跃攻击伤害 +10%；攻击时 3% 眩晕 2s；跳跃攻击 10% 眩晕 3s；银光落刃 +3', '力量 +74~81 / 命中 +1%', '低', '白金锤身带羽翼纹，女神战槌', 0xe8ecf4, 0xa8b4c8, 0xfff4d8, 0xd8bf8c, 'none'],
  ],
};

const TYPES = Object.keys(RAW);
/** 类型 → 图标形状（契约 docs/design/weapon-codex-contract.md §2：shape 与 type 一一对应） */
const SHAPE_OF = { 太刀: 'katana', 光剑: 'lightsaber', 巨剑: 'greatsword', 短剑: 'shortsword', 钝器: 'blunt' };
const RARITY_OF = { p: 'pink', s: 'ss' };
const RARITY_NAME = { pink: '粉', ss: 'SS' };
/** 属性攻击 → 颜色（火赤 / 冰蓝 / 光金 / 暗紫 / 无灰） */
const ELEMENT_COLOR = [
  ['火', '#ff7a2a'],
  ['冰', '#7fd1ff'],
  ['光', '#ffd86b'],
  ['暗', '#b48cff'],
];
const ELEMENT_NONE = 'rgba(255,255,255,.55)';
const CONFIDENCE_COLOR = { 高: '#86dcb4', 中: '#d8bf8c', 低: '#93c5fd' };

const hex = (value) => typeof value === 'number' ? value : undefined;
const buildData = () =>
  TYPES.map((type) => ({
    type,
    items: RAW[type].map(([slug, name, rarity, sub, level, levelNote, atk, element, special, extra, confidence, appearance, bladeColor, bladeColor2, glowColor, hiltColor, accent]) => ({
      id: `codex_${slug}`,
      name,
      type,
      rarity: RARITY_OF[rarity],
      sub,
      level,
      levelNote,
      atk,
      element,
      special,
      extra,
      confidence,
      appearance,
      icon: {
        shape: SHAPE_OF[type],
        bladeColor,
        ...(hex(bladeColor2) !== undefined ? { bladeColor2 } : {}),
        ...(hex(glowColor) !== undefined ? { glowColor } : {}),
        hiltColor,
        accent,
        ...(type === '巨剑' ? { size: 'large' } : {}),
      },
    })),
  }));

const DATA = buildData();
const ALL = DATA.flatMap((group) => group.items);
const countBy = (list, keyOf) => list.reduce((out, item) => ((out[keyOf(item)] = (out[keyOf(item)] ?? 0) + 1), out), {});

// ———————————————————————————————— 像素图标 ————————————————————————————————

/** 借 vite 自带的 esbuild 把绘制器（TS）从内存打包成 ESM 再加载；任何一步失败都返回 null（调用方退回占位） */
async function loadIconRenderer() {
  if (ARGS.has('--no-icons')) return null;
  if (!existsSync(ICON_RENDERER)) return null;
  try {
    const esbuild = createRequire(import.meta.resolve('vite'))('esbuild');
    const { outputFiles } = await esbuild.build({
      stdin: { contents: "export * from './src/phaser/pixel/weapon-icon.ts';", resolveDir: ROOT, loader: 'ts' },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      target: 'es2022',
      logLevel: 'silent',
    });
    const mod = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
    if (typeof mod.weaponIconDataURL !== 'function') throw new Error('绘制器没有导出 weaponIconDataURL');
    const probe = mod.weaponIconDataURL({ shape: 'katana', bladeColor: 0xb0202a, hiltColor: 0x2a2530 }, 64);
    if (typeof probe !== 'string' || !probe.startsWith('data:image/png;base64,')) throw new Error('weaponIconDataURL 没有返回 PNG data URL');
    return mod.weaponIconDataURL;
  } catch (error) {
    if (ARGS.has('--strict-icons')) throw error;
    console.warn(`⚠ 像素图标绘制器暂不可用，改用占位图标（就绪后重跑即可替换）：${error.message}`);
    return null;
  }
}

// —— PNG 重压缩：绘制器的无依赖编码器写的是 zlib 存储块（不压缩），这里解开再 deflate，体积约为原来的 1/20 ——
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const pngChunk = (type, data) => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(type.split('').map((ch) => ch.charCodeAt(0)), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};
const PNG_SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function recompressPng(buffer) {
  try {
    if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGN)) return buffer;
    const chunks = [];
    const idat = [];
    for (let offset = 8; offset + 12 <= buffer.length; ) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.toString('latin1', offset + 4, offset + 8);
      const data = buffer.subarray(offset + 8, offset + 8 + length);
      if (type === 'IDAT') idat.push(data);
      else chunks.push(pngChunk(type, data));
      offset += 12 + length;
      if (type === 'IEND') break;
    }
    if (idat.length === 0) return buffer;
    const packed = Buffer.concat([PNG_SIGN, ...chunks.slice(0, 1), pngChunk('IDAT', deflateSync(inflateSync(Buffer.concat(idat)), { level: 9 })), ...chunks.slice(1)]);
    return packed.length < buffer.length ? packed : buffer;
  } catch {
    return buffer;
  }
}

/** 占位图标：品级色圆角方块 + 名称首字（绘制器未就绪时用） */
function placeholderDataUrl(item, size) {
  const color = item.rarity === 'ss' ? '#ff9a2e' : '#ff7fd0';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`
    + `<rect x="2" y="2" width="${size - 4}" height="${size - 4}" rx="${Math.round(size * 0.16)}" fill="rgba(255,255,255,.08)" stroke="${color}" stroke-width="2"/>`
    + `<rect x="8" y="8" width="${size - 16}" height="${size - 16}" rx="${Math.round(size * 0.1)}" fill="${color}" opacity=".18"/>`
    + `<text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" font-size="${Math.round(size * 0.46)}" font-weight="700" fill="${color}" font-family="'PingFang SC','Microsoft YaHei',sans-serif">${item.name.slice(0, 1)}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

/** 渲染全部图标：返回 Map<id, { icon64, art128 }>（data URL），并把 PNG 落到 out/codex/weapon-icons/ */
function renderIcons(render) {
  const out = new Map();
  if (render) mkdirSync(ICON_DIR, { recursive: true });
  /** PNG data URL → 重压缩 → { png, dataUrl } */
  const toPng = (dataUrl) => {
    const raw = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    const png = recompressPng(raw);
    return { png, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
  };
  for (const item of ALL) {
    if (!render) {
      // 绘制器未就绪：整体走占位（不逐条报警，顶部日志已说明）
      out.set(item.id, { icon64: placeholderDataUrl(item, 64), art128: placeholderDataUrl(item, 128) });
      continue;
    }
    try {
      const raw64 = render(item.icon, 64);
      const raw128 = render(item.icon, 128);
      const head = Buffer.from(raw64.slice(raw64.indexOf(',') + 1), 'base64');
      if (head.length < 32 || !head.subarray(0, 8).equals(PNG_SIGN)) throw new Error('绘制器返回的不是 PNG');
      const small = toPng(raw64);
      const large = toPng(raw128);
      writeFileSync(join(ICON_DIR, `${item.id}.png`), small.png);
      writeFileSync(join(ICON_DIR, `${item.id}-128.png`), large.png);
      out.set(item.id, { icon64: small.dataUrl, art128: large.dataUrl });
    } catch (error) {
      console.warn(`  ⚠ ${item.name}（${item.id}）图标改用占位：${error.message}`);
      out.set(item.id, { icon64: placeholderDataUrl(item, 64), art128: placeholderDataUrl(item, 128) });
    }
  }
  return out;
}

// ———————————————————————————————— HTML ————————————————————————————————

const esc = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const elementColor = (element) => ELEMENT_COLOR.find(([key]) => element.startsWith(key))?.[1] ?? (element.startsWith('随机') ? 'linear-gradient(90deg,#ff7a2a 0 25%,#7fd1ff 25% 50%,#ffd86b 50% 75%,#b48cff 75%)' : ELEMENT_NONE);
const elementLabel = (element) => (element.startsWith('随机') ? '随机四属性' : element.replace(/（.*$/, ''));
const elementDetail = (element) => {
  const match = /^无（(.+)）$/.exec(element);
  return match ? `无属性 · ${match[1]}` : element;
};
const levelText = (item) => `Lv ${item.level}${item.levelNote ? ` · ${item.levelNote}` : ''}`;

const cardHtml = (item, index, icons) => {
  const art = icons.get(item.id);
  const color = elementColor(item.element);
  return `
      <article class="card" style="--i:${index % 12}" data-id="${item.id}" aria-label="${esc(item.name)}">
        <header class="card__head">
          <img class="icon" src="${art.icon64}" width="64" height="64" alt="${esc(item.name)} 像素图标">
          <div class="card__title">
            <h2 class="name ${item.rarity}">${esc(item.name)}</h2>
            <div class="pills">
              <span class="pill pill--${item.rarity}">${RARITY_NAME[item.rarity]}</span>
              ${item.sub ? `<span class="pill">${esc(item.sub)}粉</span>` : ''}
              <span class="pill num">${esc(levelText(item))}</span>
              <span class="pill pill--conf" style="--conf:${CONFIDENCE_COLOR[item.confidence]}">${esc(item.confidence)}</span>
            </div>
          </div>
        </header>
        <div class="card__body">
          <button class="art" type="button" data-open="${item.id}" aria-label="放大查看 ${esc(item.name)} 外观">
            <img src="${art.art128}" width="128" height="128" alt="${esc(item.name)} 外观">
            <span class="art__hint">放大</span>
          </button>
          <dl class="stats">
            <div><dt>攻击力</dt><dd class="num atk">${esc(item.atk)}</dd></div>
            <div><dt>属性攻</dt><dd class="el" style="--el:${color}"><i></i>${esc(elementLabel(item.element))}${elementDetail(item.element) !== elementLabel(item.element) ? `<small>${esc(elementDetail(item.element))}</small>` : ''}</dd></div>
            <div><dt>附加</dt><dd class="extra">${esc(item.extra)}</dd></div>
          </dl>
        </div>
        <p class="special">${esc(item.special)}</p>
        <p class="look">${esc(item.appearance)}</p>
      </article>`;
};

const total = ALL.length;
const rarityCount = countBy(ALL, (item) => item.rarity);
const confidenceCount = countBy(ALL, (item) => item.confidence);
const classicCount = ALL.filter((item) => item.level === 50).length;
const level70Count = ALL.filter((item) => item.level === 70).length;

const tabsHtml = DATA.map((group, index) => `
      <a class="nav__item${index === 0 ? ' is-on' : ''}" href="#tab-${index}" data-i="${index}"><kbd>${index + 1}</kbd><span class="label">${esc(group.type)}</span><b class="num">${group.items.length}</b></a>`).join('');

const panelsHtml = (icons) => DATA.map((group, index) => {
  const rarities = countBy(group.items, (item) => item.rarity);
  const confidences = countBy(group.items, (item) => item.confidence);
  const levels = [...new Set(group.items.map((item) => item.level))].map((level) => `${level} 级 ${group.items.filter((item) => item.level === level).length}`).join(' · ');
  return `
      <section class="panel" id="tab-${index}" data-panel="${index}"${index ? ' hidden' : ''} aria-label="${esc(group.type)}">
        <p class="sum">
          <b>${esc(group.type)}</b> 共 <span class="num">${group.items.length}</span> 把 · 粉 <span class="num">${rarities.pink ?? 0}</span> / SS <span class="num">${rarities.ss ?? 0}</span>
          <span class="sep"></span>置信度 高 <span class="num">${confidences.高 ?? 0}</span> · 中 <span class="num">${confidences.中 ?? 0}</span> · 低 <span class="num">${confidences.低 ?? 0}</span>
          <span class="sep"></span>${esc(levels)}
        </p>
        <div class="grid">${group.items.map((item, i) => cardHtml(item, i, icons)).join('')}</div>
      </section>`;
}).join('');

/** 灯箱用的纯数据（不含图片，图片从卡片的 <img> 取，避免 base64 重复内联） */
const indexJson = JSON.stringify(
  Object.fromEntries(
    DATA.map((group) => [
      group.type,
      group.items.map((item) => ({
        id: item.id,
        name: item.name,
        rarity: item.rarity,
        sub: item.sub,
        level: levelText(item),
        atk: item.atk,
        element: elementDetail(item.element),
        elementColor: elementColor(item.element),
        special: item.special,
        extra: item.extra,
        confidence: item.confidence,
        appearance: item.appearance,
      })),
    ]),
  ),
).replace(/</g, '\\u003c');

/** 背景「壁纸」：内联 SVG（深色径向渐变 + 柔光色块 + 星点），全屏 cover；不使用任何官方素材 */
const wallpaperSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">`
  + `<defs>`
  + `<radialGradient id="a" cx="18%" cy="0%" r="80%"><stop offset="0" stop-color="#2b2140"/><stop offset="1" stop-color="#0b0f14"/></radialGradient>`
  + `<radialGradient id="b" cx="86%" cy="100%" r="70%"><stop offset="0" stop-color="#1d2c3f"/><stop offset="1" stop-color="#0b0f14" stop-opacity="0"/></radialGradient>`
  + `<radialGradient id="c" cx="70%" cy="12%" r="36%"><stop offset="0" stop-color="#d8bf8c" stop-opacity=".26"/><stop offset="1" stop-color="#d8bf8c" stop-opacity="0"/></radialGradient>`
  + `<radialGradient id="d" cx="8%" cy="78%" r="40%"><stop offset="0" stop-color="#ff7fd0" stop-opacity=".16"/><stop offset="1" stop-color="#ff7fd0" stop-opacity="0"/></radialGradient>`
  + `<radialGradient id="e" cx="46%" cy="52%" r="30%"><stop offset="0" stop-color="#5b7cff" stop-opacity=".14"/><stop offset="1" stop-color="#5b7cff" stop-opacity="0"/></radialGradient>`
  + `<filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .5 0"/></filter>`
  + `</defs>`
  + `<rect width="1920" height="1080" fill="url(#a)"/><rect width="1920" height="1080" fill="url(#b)"/>`
  + `<rect width="1920" height="1080" fill="url(#c)"/><rect width="1920" height="1080" fill="url(#d)"/><rect width="1920" height="1080" fill="url(#e)"/>`
  + `<g fill="#fff" opacity=".5">${Array.from({ length: 70 }, (_, i) => {
    const x = (i * 271 + 97) % 1920;
    const y = (i * 173 + 41) % 1080;
    const r = i % 7 === 0 ? 1.6 : 0.9;
    return `<circle cx="${x}" cy="${y}" r="${r}" opacity="${0.18 + ((i * 13) % 50) / 100}"/>`;
  }).join('')}</g>`
  + `<rect width="1920" height="1080" filter="url(#n)" opacity=".05"/>`
  + `</svg>`;
const wallpaper = `data:image/svg+xml;base64,${Buffer.from(wallpaperSvg, 'utf8').toString('base64')}`;

const generatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');

// 主流程：先取绘制器、渲染全部图标（未就绪 → 占位），再拼 HTML
const renderer = await loadIconRenderer();
const ICONS_MODE = renderer ? '像素图标（src/phaser/pixel/weapon-icon.ts 绘制器，代码生成的原创像素图）' : '占位（品级色方块 + 名称首字；像素绘制器就绪后重跑生成器即替换）';
const icons = renderIcons(renderer);
const pixelIcons = [...icons.values()].filter((entry) => entry.icon64.startsWith('data:image/png')).length;

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>武器图鉴 · 55–70 级 粉 / 史诗（72 把）</title>
<style>
  :root{
    --ink:#fff; --ink-2:#b7b7b7; --ink-3:#dedede; --ink-ghost:rgba(255,255,255,.55);
    --glass:rgba(255,255,255,.10); --glass-h1:rgba(255,255,255,.15); --glass-h2:rgba(255,255,255,.21); --glass-h3:rgba(255,255,255,.26);
    --frost:rgba(53,53,53,.10); --btn-bg:rgba(0,0,0,.60); --nav-active:rgba(0,0,0,.75); --pill:rgba(30,30,34,.78);
    --card-bg:rgba(255,255,255,.10); --card-bar:rgba(0,0,0,.26);
    --glass-border:rgba(255,255,255,.2); --glass-border-h:rgba(255,255,255,.3); --hi-edge:rgba(255,255,255,.5);
    --line:rgba(255,255,255,.10); --glow:rgba(255,241,241,.94);
    --gold:#d8bf8c; --gold-deep:#9a7837; --pink:#ff7fd0; --ss:#ff9a2e; --green:#86dcb4; --blue:#93c5fd; --red:#ff9c9c;
    --scrim:rgba(0,0,0,.42);
    --ease-out:cubic-bezier(.22,1,.36,1); --ease-back:cubic-bezier(.34,1.56,.64,1); --ease-back-strong:cubic-bezier(.98,-.65,.265,1.55); --ease-panel:cubic-bezier(.28,1,.22,1);
    --r-card:15px; --r-card-in:10px; --r-panel:30px; --r-pill:999px;
    --font:-apple-system,BlinkMacSystemFont,"Segoe UI Variable Display","Segoe UI","SF Pro Display","PingFang SC","Helvetica Neue","Arial","sans-serif";
  }
  *{box-sizing:border-box}
  html{scrollbar-width:thin;scrollbar-color:rgba(172,184,187,.6) transparent}
  body{margin:0;min-height:100vh;color:var(--ink);font:500 14px/1.55 var(--font);-webkit-font-smoothing:antialiased}
  /* 内容即背景：全屏固定 cover 的壁纸 + 可调遮罩 + 噪点 */
  .bg{position:fixed;inset:0;z-index:-2;background:url(${wallpaper}) center/cover no-repeat}
  .bg::after{content:"";position:absolute;inset:0;background:var(--scrim)}
  .grain{position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:.10;
    background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .6 0'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E")}
  .num{font-variant-numeric:tabular-nums;font-feature-settings:"tnum"}
  kbd{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border:1px solid var(--glass-border);border-radius:6px;background:rgba(255,255,255,.06);font:800 11px/1 var(--font);color:var(--ink-2)}
  .page{max-width:1500px;margin:0 auto;padding:34px 24px 90px}

  /* 顶部：标题 + 统计胶囊 */
  .top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:18px 28px;margin-bottom:22px}
  h1{margin:0;font-size:34px;font-weight:600;letter-spacing:.5px;line-height:1.2;text-shadow:0 0 14px var(--glow)}
  h1 small{display:block;margin-top:6px;font-size:14px;font-weight:500;letter-spacing:0;color:var(--ink-2);text-shadow:2px 2px 8px var(--glow)}
  h1 em{font-style:normal;color:var(--gold)}
  .chips{display:flex;flex-wrap:wrap;gap:8px}
  .chip{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px;border-radius:var(--r-pill);background:var(--glass);border:1px solid var(--glass-border);
    color:rgba(255,255,255,.9);font-size:13px;transition:background .2s,border-color .2s;box-shadow:inset 0 0 10px rgba(0,0,0,.35)}
  .chip:hover{background:var(--glass-h1);border-color:var(--glass-border-h)}
  .chip b{font-weight:800;font-size:15px;color:#fff}
  .chip i{width:8px;height:8px;border-radius:50%;background:var(--c,#fff);box-shadow:0 0 6px var(--c,#fff)}
  .chip--gold{border-color:rgba(216,191,140,.45);color:var(--gold)}

  /* 导航胶囊 + 回弹滑块 */
  .nav{position:relative;display:flex;max-width:100%;height:58px;margin:0 auto 24px;padding:0;border-radius:var(--r-pill);background:var(--frost);border:1px solid var(--line);user-select:none}
  .nav::before{content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
  .nav__slider{position:absolute;top:0;left:0;height:100%;width:calc(100% / var(--n,5));border-radius:var(--r-pill);background:var(--nav-active);
    box-shadow:0 0 12px rgba(0,0,0,.9),inset 0 0 0 1px rgba(216,191,140,.35);transform:translateX(calc(var(--i,0) * 100%));
    transition:transform .7s var(--ease-back-strong),background-color .4s;will-change:transform}
  .nav__item{position:relative;z-index:1;flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;gap:8px;padding:0 10px;color:rgba(255,255,255,.78);
    font-size:17px;font-weight:500;text-decoration:none;transition:color .25s;white-space:nowrap}
  .nav__item:hover{color:#fff}
  .nav__item.is-on{color:var(--gold);text-shadow:0 0 12px rgba(216,191,140,.7)}
  .nav__item.is-on kbd{border-color:rgba(216,191,140,.6);color:var(--gold)}
  .nav__item b{font-weight:800;color:var(--ink-ghost);transition:color .25s}
  .nav__item.is-on b{color:rgba(255,255,255,.9)}
  .nav__item:active{transform:scale(.96)}

  .sum{margin:0 0 16px;padding:0 4px;color:var(--ink-2);font-size:13px;text-shadow:2px 2px 8px rgba(0,0,0,.8)}
  .sum b{color:#fff;font-weight:600;font-size:15px}
  .sum .sep{display:inline-block;width:1px;height:11px;margin:0 12px;background:var(--line);vertical-align:-1px}
  .sum .num{color:#fff}

  /* 卡片网格 + 入场 */
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(370px,1fr));gap:18px}
  .panel[hidden]{display:none}
  .card{position:relative;display:flex;flex-direction:column;padding:16px 18px 16px;border-radius:var(--r-card);background:var(--card-bg);
    border:0;border-top:1px solid var(--hi-edge);border-left:1px solid var(--hi-edge);box-shadow:20px 20px 50px rgba(0,0,0,.5);
    backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
    transition:background .2s,transform .25s var(--ease-out),box-shadow .3s;animation:enter .62s var(--ease-out) both;animation-delay:calc(var(--i) * 45ms)}
  .card:hover{background:var(--glass-h2);transform:translateY(-3px);box-shadow:20px 24px 56px rgba(0,0,0,.55),0 0 18px rgba(255,241,241,.28)}
  @keyframes enter{from{opacity:0;transform:translate(6%,24%) scale(.86)}to{opacity:1;transform:none}}
  .card__head{display:flex;align-items:center;gap:14px;margin-bottom:12px}
  .icon{flex:none;width:64px;height:64px;image-rendering:pixelated;image-rendering:crisp-edges;
    filter:drop-shadow(0 6px 10px rgba(0,0,0,.55));transition:transform .3s var(--ease-back)}
  .card:hover .icon{transform:scale(1.12) rotate(-4deg)}
  .card__title{min-width:0}
  .name{margin:0 0 6px;font-size:19px;font-weight:600;line-height:1.25;letter-spacing:.3px}
  .name.pink{color:var(--pink);text-shadow:0 0 12px rgba(255,127,208,.45)}
  .name.ss{color:var(--ss);text-shadow:0 0 12px rgba(255,154,46,.45)}
  .pills{display:flex;flex-wrap:wrap;gap:6px}
  .pill{display:inline-flex;align-items:center;height:22px;padding:0 10px;border:1px solid var(--glass-border);border-radius:var(--r-pill);font-size:12px;line-height:1;
    color:rgba(255,255,255,.9);background:rgba(0,0,0,.18);box-shadow:inset 0 0 8px rgba(0,0,0,.45);white-space:nowrap}
  .pill--pink{border-color:rgba(255,127,208,.55);color:var(--pink)}
  .pill--ss{border-color:rgba(255,154,46,.55);color:var(--ss)}
  .pill--conf{color:var(--conf);border-color:var(--conf);border-color:color-mix(in srgb,var(--conf) 55%,transparent)}
  .card__body{display:grid;grid-template-columns:128px minmax(0,1fr);gap:14px;align-items:start}
  .art{position:relative;width:128px;height:128px;padding:0;border:0;border-radius:var(--r-card-in);cursor:zoom-in;overflow:hidden;background:rgba(0,0,0,.26);
    box-shadow:inset 0 0 12px rgba(0,0,0,.55),inset 0 0 0 1px rgba(255,255,255,.08);transition:box-shadow .25s}
  .art img{display:block;width:100%;height:100%;image-rendering:pixelated;image-rendering:crisp-edges;transition:transform .35s var(--ease-back)}
  .art:hover img{transform:scale(1.22)}
  .art:hover{box-shadow:inset 0 0 12px rgba(0,0,0,.4),inset 0 0 0 1px rgba(216,191,140,.55),0 0 16px rgba(255,241,241,.35)}
  .art__hint{position:absolute;left:50%;bottom:6px;translate:-50% 0;padding:2px 8px;border-radius:var(--r-pill);background:var(--pill);font-size:11px;color:rgba(255,255,255,.85);opacity:0;transition:opacity .2s}
  .art:hover .art__hint{opacity:1}
  .stats{margin:0;display:flex;flex-direction:column;gap:7px;min-width:0}
  .stats div{display:grid;grid-template-columns:44px minmax(0,1fr);gap:8px;align-items:baseline}
  .stats dt{margin:0;font-size:12px;color:var(--ink-ghost);white-space:nowrap}
  .stats dd{margin:0;font-size:13px;line-height:1.5;color:#e9edf3;overflow-wrap:anywhere}
  .atk{font-size:14px;font-weight:800;letter-spacing:.2px}
  .el{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-weight:600}
  .el i{width:10px;height:10px;border-radius:50%;background:var(--el);box-shadow:0 0 8px var(--el)}
  .el small{font-size:11px;font-weight:500;color:var(--ink-ghost)}
  .extra{font-size:12px;color:var(--ink-2)}
  .special{margin:12px 0 0;padding:10px 12px;border-radius:12px;font-size:13px;line-height:1.6;color:#ffe9b8;background:rgba(0,0,0,.26);
    box-shadow:inset 0 0 10px rgba(0,0,0,.5),inset 0 0 0 1px rgba(216,191,140,.22)}
  .look{margin:8px 0 0;font-size:13px;line-height:1.6;color:rgba(255,255,255,.72);font-style:italic}

  /* 灯箱：核心视觉即背景（当前外观图放大模糊做环境光） */
  .lb{position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:20px;color:#fff;background:rgba(10,10,12,.75);animation:fade .28s}
  .lb[hidden]{display:none}
  .lb.is-closing{opacity:0;pointer-events:none;transition:opacity .22s}
  .lb__ambient{position:absolute;inset:-10%;width:120%;height:120%;object-fit:cover;image-rendering:auto;filter:blur(48px) saturate(1.5);opacity:.55;z-index:-1}
  .lb__card{position:relative;display:grid;grid-template-columns:auto minmax(0,380px);gap:26px;max-width:min(880px,100%);padding:26px;border-radius:var(--r-panel);
    background:rgba(30,30,34,.55);backdrop-filter:blur(20px) saturate(120%);-webkit-backdrop-filter:blur(20px) saturate(120%);
    border:1px solid rgba(255,255,255,.22);box-shadow:0 24px 70px rgba(0,0,0,.55),inset 0 0 0 1px rgba(255,255,255,.05);animation:pop .5s var(--ease-panel)}
  @keyframes pop{from{opacity:0;translate:0 40px;scale:.92}}
  @keyframes fade{from{opacity:0}}
  .lb__img{width:min(384px,68vw);aspect-ratio:1;image-rendering:pixelated;image-rendering:crisp-edges;border-radius:14px;
    background:rgba(0,0,0,.3);box-shadow:0 24px 70px rgba(0,0,0,.55),inset 0 0 0 1px rgba(255,255,255,.08)}
  .lb__body h2{margin:0 0 4px;font-size:26px;font-weight:600}
  .lb__body h2.pink{color:var(--pink)}.lb__body h2.ss{color:var(--ss)}
  .lb__meta{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
  .lb__row{margin:0 0 10px;font-size:14px;line-height:1.6}
  .lb__row b{display:inline-block;min-width:52px;font-weight:500;font-size:12px;color:var(--ink-ghost)}
  .lb__special{margin:12px 0;padding:10px 12px;border-radius:12px;font-size:13px;line-height:1.6;color:#ffe9b8;background:rgba(0,0,0,.3);box-shadow:inset 0 0 10px rgba(0,0,0,.5)}
  .lb__look{font-style:italic;color:rgba(255,255,255,.75)}
  .lb__btn{position:absolute;top:50%;width:48px;height:48px;margin-top:-24px;border:0;border-radius:50%;background:rgba(30,30,34,.78);color:inherit;font-size:26px;line-height:1;
    cursor:pointer;box-shadow:inset 0 0 0 1px rgba(255,255,255,.14),0 8px 24px rgba(0,0,0,.35);opacity:.85;transition:opacity .2s,transform .2s var(--ease-back)}
  .lb__btn:hover{opacity:1;transform:scale(1.08)}
  .lb__btn:active{transform:scale(.88)}
  .lb__btn--prev{left:-64px}.lb__btn--next{right:-64px}
  .lb__close{position:absolute;top:-54px;left:50%;translate:-50% 0;width:40px;height:40px;border:0;border-radius:50%;background:rgba(255,255,255,.09);
    color:inherit;font-size:20px;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(255,255,255,.1);transition:background .2s,transform .2s}
  .lb__close:hover{background:rgba(255,255,255,.17)}
  .lb__count{position:absolute;bottom:-46px;left:50%;translate:-50% 0;padding:6px 14px;border-radius:var(--r-pill);background:var(--pill);font-size:12px;letter-spacing:.4px;
    box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),0 8px 24px rgba(0,0,0,.35);white-space:nowrap}
  .lb__count b{font-weight:800}
  .lb__count span{opacity:.5;margin:0 6px}

  footer{margin:40px auto 0;padding:14px 18px;border-radius:var(--r-panel);background:var(--frost);border:1px solid var(--line);color:var(--ink-ghost);font-size:12px;line-height:1.9;
    text-shadow:2px 2px 8px rgba(0,0,0,.8);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
  footer b{color:var(--ink-2);font-weight:500}

  @media (hover:none){.card:hover{transform:none;box-shadow:20px 20px 50px rgba(0,0,0,.5)}.art__hint{opacity:1}}
  @media (max-width:1100px){.nav__item .label{font-size:15px}.nav__item kbd{display:none}}
  @media (max-width:820px){
    .page{padding:22px 14px 70px}
    h1{font-size:26px}
    .nav{height:auto;flex-wrap:nowrap;overflow-x:auto;border-radius:var(--r-pill)}
    .nav__slider{display:none}
    .nav__item{flex:0 0 auto;padding:0 16px;height:50px}
    .grid{grid-template-columns:1fr}
    .lb__card{grid-template-columns:1fr;justify-items:center;text-align:left;padding:18px;gap:16px}
    .lb__img{width:min(256px,62vw)}
    .lb__btn--prev{left:8px}.lb__btn--next{right:8px}
    .lb__close{top:8px;left:auto;right:8px;translate:none}
    .lb__count{bottom:10px}
  }
  @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-delay:0s!important;transition-duration:.01ms!important}}
</style>
</head>
<body>
<div class="bg" aria-hidden="true"></div>
<div class="grain" aria-hidden="true"></div>
<main class="page">
  <header class="top">
    <h1>武器图鉴 <em>·</em> 55–70 级 <em>粉 / 史诗</em>
      <small>男鬼剑士可用 · 国服 70 版本末期口径（重点 2012 年）· 数字键 <b>1–5</b> 切页签 · 点外观图放大，<b>Esc</b> 关闭</small>
    </h1>
    <div class="chips" aria-label="统计">
      <span class="chip chip--gold">收录 <b class="num">${total}</b> 把</span>
      <span class="chip"><i style="--c:${'#ff7fd0'}"></i>粉 <b class="num">${rarityCount.pink ?? 0}</b></span>
      <span class="chip"><i style="--c:${'#ff9a2e'}"></i>SS <b class="num">${rarityCount.ss ?? 0}</b></span>
      <span class="chip"><i style="--c:${CONFIDENCE_COLOR.高}"></i>高 <b class="num">${confidenceCount.高 ?? 0}</b></span>
      <span class="chip"><i style="--c:${CONFIDENCE_COLOR.中}"></i>中 <b class="num">${confidenceCount.中 ?? 0}</b></span>
      <span class="chip"><i style="--c:${CONFIDENCE_COLOR.低}"></i>低 <b class="num">${confidenceCount.低 ?? 0}</b></span>
      <span class="chip">50 经典 <b class="num">${classicCount}</b> · 70 待确认 <b class="num">${level70Count}</b></span>
    </div>
  </header>

  <nav class="nav" style="--n:${TYPES.length};--i:0" aria-label="武器类型">
    <div class="nav__slider" aria-hidden="true"></div>${tabsHtml}
  </nav>

  ${panelsHtml(icons)}
</main>

<div class="lb" id="lb" role="dialog" aria-modal="true" aria-label="外观大图" hidden>
  <img class="lb__ambient" id="lbAmbient" alt="">
  <div class="lb__card" id="lbCard">
    <button class="lb__close" type="button" id="lbClose" aria-label="关闭（Esc）">✕</button>
    <img class="lb__img" id="lbImg" width="128" height="128" alt="">
    <div class="lb__body">
      <h2 id="lbName"></h2>
      <div class="lb__meta" id="lbMeta"></div>
      <p class="lb__row"><b>攻击力</b><span class="num" id="lbAtk"></span></p>
      <p class="lb__row"><b>属性攻</b><span id="lbEl"></span></p>
      <p class="lb__row"><b>附加</b><span id="lbExtra"></span></p>
      <p class="lb__special" id="lbSpecial"></p>
      <p class="lb__row lb__look" id="lbLook"></p>
    </div>
    <button class="lb__btn lb__btn--prev" type="button" id="lbPrev" aria-label="上一把（←）">‹</button>
    <button class="lb__btn lb__btn--next" type="button" id="lbNext" aria-label="下一把（→）">›</button>
    <div class="lb__count" id="lbCount"></div>
  </div>
</div>

<footer class="page" style="max-width:1500px">
  <b>数据：</b>docs/design/70/weapons-55-70.md（研究员逐条查证；「※」= 设计建议值，「待确认」= 未找到来源；基础攻击力取 2011 专题 / 2012 数据库值）。<br>
  <b>图标：</b>${ICONS_MODE} —— 64×64 图标 + 128×128 外观图，按外观描述与属性攻击配色（火赤 / 冰蓝 / 光金 / 暗紫黑），不使用任何官方素材，全部代码绘制。<br>
  <b>生成：</b>node tools/build-weapon-codex-html.js · ${generatedAt} · 单文件 HTML（图片 base64 内联）
</footer>

<script id="codex-index" type="application/json">${indexJson}</script>
<script>
(function () {
  var CODEX = JSON.parse(document.getElementById('codex-index').textContent);
  var TYPES = ${JSON.stringify(TYPES)};
  var nav = document.querySelector('.nav');
  var tabs = Array.prototype.slice.call(nav.querySelectorAll('.nav__item'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('.panel'));
  var current = 0;

  function show(i, scroll) {
    current = (i + TYPES.length) % TYPES.length;
    tabs.forEach(function (tab, k) { tab.classList.toggle('is-on', k === current); tab.setAttribute('aria-current', k === current ? 'page' : 'false'); });
    panels.forEach(function (panel, k) {
      var on = k === current;
      if (on && panel.hidden) {
        // 重放卡片入场动效
        panel.querySelectorAll('.card').forEach(function (card) { card.style.animation = 'none'; void card.offsetWidth; card.style.animation = ''; });
      }
      panel.hidden = !on;
    });
    nav.style.setProperty('--i', current);
    if (scroll !== false) window.scrollTo({ top: 0, behavior: 'smooth' });
    // 不把页签写进 location.hash：加载阶段改 hash 会让 Chrome 把 #tab-N 那一节滚到视口顶（首屏标题被顶出去）
  }
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function (event) { event.preventDefault(); show(Number(tab.getAttribute('data-i'))); });
  });

  // 灯箱
  var lb = document.getElementById('lb');
  var lbImg = document.getElementById('lbImg');
  var lbAmbient = document.getElementById('lbAmbient');
  var lbName = document.getElementById('lbName');
  var lbMeta = document.getElementById('lbMeta');
  var lbCount = document.getElementById('lbCount');
  var cursor = -1;
  var lastFocus = null;

  function cardOf(id) { return document.querySelector('.card[data-id="' + id + '"]'); }
  function renderLightbox() {
    var list = CODEX[TYPES[current]];
    var item = list[cursor];
    var card = cardOf(item.id);
    var src = card ? card.querySelector('.art img').getAttribute('src') : '';
    lbImg.setAttribute('src', src);
    lbImg.alt = item.name + ' 外观';
    lbAmbient.setAttribute('src', src);
    lbName.textContent = item.name;
    lbName.className = item.rarity;
    lbMeta.innerHTML = '';
    [['pill--' + item.rarity, item.rarity === 'ss' ? 'SS' : '粉'], item.sub ? ['', item.sub + '粉'] : null, ['', item.level], ['pill--conf', '置信度 ' + item.confidence]].forEach(function (pair) {
      if (!pair) return;
      var span = document.createElement('span');
      span.className = 'pill ' + pair[0];
      if (pair[0] === 'pill--conf') span.style.setProperty('--conf', ${JSON.stringify(CONFIDENCE_COLOR)}[item.confidence]);
      span.textContent = pair[1];
      lbMeta.appendChild(span);
    });
    document.getElementById('lbAtk').textContent = item.atk;
    var el = document.getElementById('lbEl');
    el.innerHTML = '';
    var dot = document.createElement('i');
    dot.style.cssText = 'display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:' + item.elementColor + ';box-shadow:0 0 8px ' + (item.elementColor.indexOf('gradient') === 0 ? 'rgba(255,255,255,.5)' : item.elementColor) + ';vertical-align:-1px';
    el.appendChild(dot);
    el.appendChild(document.createTextNode(item.element));
    document.getElementById('lbExtra').textContent = item.extra;
    document.getElementById('lbSpecial').textContent = item.special;
    document.getElementById('lbLook').textContent = item.appearance;
    lbCount.innerHTML = '<b>' + (cursor + 1) + '</b><span>/</span>' + list.length + ' · ' + TYPES[current];
  }
  function openLightbox(id) {
    var list = CODEX[TYPES[current]];
    var index = list.map(function (item) { return item.id; }).indexOf(id);
    if (index < 0) return;
    cursor = index;
    lastFocus = document.activeElement;
    renderLightbox();
    lb.hidden = false;
    lb.classList.remove('is-closing');
    document.getElementById('lbClose').focus();
  }
  function closeLightbox() {
    if (lb.hidden) return;
    lb.classList.add('is-closing');
    setTimeout(function () { lb.hidden = true; lb.classList.remove('is-closing'); }, 200);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function step(dir) {
    if (lb.hidden) { show(current + dir); return; }
    cursor = (cursor + dir + CODEX[TYPES[current]].length) % CODEX[TYPES[current]].length;
    renderLightbox();
  }
  document.addEventListener('click', function (event) {
    var trigger = event.target.closest('[data-open]');
    if (trigger) { openLightbox(trigger.getAttribute('data-open')); return; }
    if (event.target === lb) closeLightbox();
  });
  document.getElementById('lbClose').addEventListener('click', closeLightbox);
  document.getElementById('lbPrev').addEventListener('click', function () { step(-1); });
  document.getElementById('lbNext').addEventListener('click', function () { step(1); });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') { closeLightbox(); return; }
    if (event.key === 'ArrowRight') { step(1); return; }
    if (event.key === 'ArrowLeft') { step(-1); return; }
    var index = ['1', '2', '3', '4', '5'].indexOf(event.key);
    if (index >= 0 && index < TYPES.length && !(event.target && /INPUT|TEXTAREA/.test(event.target.tagName))) { closeLightbox(); show(index); }
  });

  show(0, false);
})();
</script>
</body>
</html>`;

mkdirSync(dirname(OUT_FILE), { recursive: true });
writeFileSync(OUT_FILE, html, 'utf8');
const size = statSync(OUT_FILE).size;
console.log(`武器图鉴 HTML → ${OUT_FILE}`);
console.log(`  ${total} 把：${DATA.map((group) => `${group.type} ${group.items.length}`).join(' / ')}；粉 ${rarityCount.pink ?? 0} / SS ${rarityCount.ss ?? 0}；置信度 高 ${confidenceCount.高 ?? 0} / 中 ${confidenceCount.中 ?? 0} / 低 ${confidenceCount.低 ?? 0}`);
console.log(`  图标：像素 ${pixelIcons} / 占位 ${total - pixelIcons}${renderer ? `（PNG 已导出到 ${ICON_DIR}）` : '（绘制器未就绪）'}`);
console.log(`  体积：${(size / 1024).toFixed(0)} KB${size >= 8 * 1024 * 1024 ? '  ⚠ 超过 8MB' : ''}`);
if (renderer && pixelIcons < total) process.exitCode = 3;
