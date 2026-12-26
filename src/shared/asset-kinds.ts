import type { AssetKind } from './types.ts';

export interface AssetUploadMeta {
  /** REST path segment for /api/{endpoint}/submitTask and /api/{endpoint}/list */
  endpoint: string;
  /** Platform scene id: character=2, scene=3, item=4, reference=59 */
  scene: number;
  /** Platform source id for manually uploaded assets */
  source: number;
  label: string;
}

export const ASSET_UPLOAD_META: Readonly<Record<AssetKind, AssetUploadMeta>> = Object.freeze({
  character: { endpoint: 'character', scene: 2, source: 201, label: '人物' },
  scene: { endpoint: 'scene', scene: 3, source: 301, label: '场景' },
  item: { endpoint: 'item', scene: 4, source: 401, label: '物品' },
  reference: { endpoint: 'reference-img', scene: 59, source: 5901, label: '参考图' }
});

export const ASSET_KIND_FOLDER_ALIASES: Readonly<Record<AssetKind, readonly string[]>> = Object.freeze({
  character: ['人物', '角色', '人物图', '角色图', '角色图片', 'character', 'characters', 'role', 'roles'],
  scene: ['场景', '场地', '环境', '场景图', '场景图片', 'scene', 'scenes', 'background', 'backgrounds'],
  item: ['道具', '物品', '道具图', '物品图', '道具图片', 'item', 'items', 'prop', 'props'],
  reference: ['参考', '参考图', '参考图片', 'reference', 'references', 'reference-image', 'reference-img', 'ref']
});
