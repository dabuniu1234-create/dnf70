/**
 * 背包 / 装备栏入口（I）：与角色面板联动展示「个人信息 + 物品栏」。
 */

import type { CharacterId } from '../../data/characters';
import type { CashWardrobeState } from '../../data/cash-shop';
import type { EquipmentBag } from '../../sim/equipment';
import type { Keybinds } from '../../sim/keybinds';
import { showCharacterStatusScreen } from './CharacterStatusScreen';
import type { ScreenHandle, ScreenOptions } from './screen';

export type PanelKeyMode = 'dom' | 'scene';

export interface InventoryScreenOptions extends ScreenOptions {
  character: { name: string; characterId: CharacterId; modelId?: string; level?: number };
  bag: EquipmentBag;
  fatigue?: { value: number; max: number };
  wardrobe?: CashWardrobeState;
  keybinds?: Keybinds;
  keyMode: PanelKeyMode;
  onChange?: () => void;
  onOpenEnhance?: (uid: string) => void;
  onClose: () => void;
}

export interface InventoryScreenHandle extends ScreenHandle {
  refresh(): void;
}

export function showInventoryScreen(options: InventoryScreenOptions): InventoryScreenHandle {
  return showCharacterStatusScreen({
    parent: options.parent,
    characterId: options.character.characterId,
    modelId: options.character.modelId,
    name: options.character.name,
    level: options.character.level,
    bag: options.bag,
    fatigue: options.fatigue ?? { value: 156, max: 156 },
    wardrobe: options.wardrobe,
    keybinds: options.keybinds,
    keyMode: options.keyMode,
    onChange: options.onChange,
    onOpenEnhance: options.onOpenEnhance,
    onClose: options.onClose,
  });
}
