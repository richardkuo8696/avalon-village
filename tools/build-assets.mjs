// 把 KayKit（CC0）素材整理成遊戲用的小檔。用法：node tools/build-assets.mjs <kaykit 資料夾>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, textureCompress, meshopt, mergeDocuments, unpartition } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import path from 'node:path';

const src = process.argv[2];
const out = 'public/assets';
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const A = path.join(src, 'kaykit-character-pack-adventures-1.0/addons/kaykit_character_pack_adventures/Characters/gltf');
const S = path.join(src, 'kaykit-character-pack-skeletons-1.0/addons/kaykit_character_pack_skeletons/Characters/gltf');
const V = path.join(src, 'kaykit-medieval-hexagon-pack-1.0/addons/kaykit_medieval_hexagon_pack/Assets/gltf');

const dropAnim = (a) => { a.listChannels().forEach((c) => c.dispose()); a.listSamplers().forEach((c) => c.dispose()); a.dispose(); };
const finish = (size) => [dedup(), prune({ keepLeaves: true }), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 90 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' })];

for (const f of ['Rogue', 'Rogue_Hooded', 'Mage', 'Knight', 'Barbarian'].map((n) => path.join(A, n))
  .concat(['Skeleton_Mage', 'Skeleton_Rogue', 'Skeleton_Warrior', 'Skeleton_Minion'].map((n) => path.join(S, n)))) {
  const d = await io.read(f + '.glb');
  d.getRoot().listAnimations().forEach(dropAnim);
  await d.transform(...finish(512));
  await io.write(path.join(out, path.basename(f).toLowerCase() + '.glb'), d);
}

const CLIPS = ['Idle', 'Unarmed_Idle', 'Walking_A', 'Running_A', 'Cheer', 'Death_A', 'Hit_A', 'Interact', 'Spellcast_Raise', 'Spellcasting',
  'Taunt', 'Jump_Full_Short', 'Sit_Floor_Idle', 'Throw', '1H_Melee_Attack_Chop', '2H_Melee_Attack_Spin', 'Lie_Idle', 'Block'];
{
  const d = await io.read(path.join(S, 'Skeleton_Warrior.glb'));
  const r = d.getRoot();
  r.listAnimations().forEach((a) => { if (!CLIPS.includes(a.getName())) dropAnim(a); });
  r.listMeshes().forEach((m) => m.dispose());
  r.listSkins().forEach((m) => m.dispose());
  r.listMaterials().forEach((m) => m.dispose());
  r.listTextures().forEach((m) => m.dispose());
  await d.transform(resample(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(path.join(out, 'anims.glb'), d);
}

const b = (n) => `buildings/blue/building_${n}_blue`;
const N = (n) => `decoration/nature/${n}`;
const P = (n) => `decoration/props/${n}`;
const PIECES = [...['archeryrange', 'barracks', 'blacksmith', 'castle', 'church', 'home_A', 'home_B', 'lumbermill', 'market', 'mine', 'tavern', 'tower_A', 'tower_B', 'watermill', 'well', 'windmill'].map(b),
  'buildings/red/building_home_A_red', 'buildings/red/building_home_B_red', 'buildings/yellow/building_home_A_yellow', 'buildings/yellow/building_home_B_yellow', 'buildings/green/building_home_B_green', 'buildings/red/building_tavern_red',
  'buildings/neutral/building_destroyed', 'buildings/neutral/building_grain', 'buildings/neutral/building_bridge_A', 'buildings/neutral/fence_wood_straight', 'buildings/neutral/fence_stone_straight',
  ...['cloud_big', 'cloud_small', 'hills_A_trees', 'hills_B_trees', 'hills_C_trees', 'mountain_A_grass_trees', 'mountain_B_grass_trees', 'mountain_C_grass_trees', 'mountain_A', 'rock_single_A', 'rock_single_C', 'rock_single_D', 'tree_single_A', 'tree_single_B', 'trees_A_large', 'trees_A_medium', 'trees_B_medium', 'trees_B_small', 'waterlily_A'].map(N),
  ...['barrel', 'crate_A_big', 'flag_blue', 'flag_red', 'flag_yellow', 'flag_green', 'sack', 'tent', 'wheelbarrow', 'resource_lumber', 'weaponrack', 'crate_long_A', 'crate_long_B'].map(P),
  'tiles/base/hex_grass', 'tiles/base/hex_water', ...'ABCDEFGHIJKLM'.split('').map((c) => `tiles/roads/hex_road_${c}`)];
{
  const { Document } = await import('@gltf-transform/core');
  const d = new Document();
  for (const p of PIECES) {
    const piece = await io.read(path.join(V, p + '.gltf'));
    const root = piece.createNode(path.basename(p));
    const sc = piece.getRoot().listScenes()[0];
    sc.listChildren().forEach((c) => { sc.removeChild(c); root.addChild(c); });
    sc.addChild(root);
    mergeDocuments(d, piece);
  }
  const [main, ...rest] = d.getRoot().listScenes();
  rest.forEach((s) => { s.listChildren().forEach((c) => main.addChild(c)); s.dispose(); });
  await d.transform(unpartition(), ...finish(512));
  await io.write(path.join(out, 'village.glb'), d);
}
