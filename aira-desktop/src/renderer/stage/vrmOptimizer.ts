import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import type { QualityTier, VrmOptimizeReport } from '../../shared/types';

const EXPRESSION_ALIASES: Record<string, string[]> = {
  happy: ['happy', 'joy', 'fun'],
  angry: ['angry', 'anger'],
  sad: ['sad', 'sorrow'],
  relaxed: ['relaxed', 'calm'],
  surprised: ['surprised', 'surprise'],
  neutral: ['neutral'],
  aa: ['aa', 'a'],
  ih: ['ih', 'i'],
  ou: ['ou', 'u'],
  ee: ['ee', 'e'],
  oh: ['oh', 'o'],
  blink: ['blink'],
};

/**
 * Menganalisis file .vrm custom user sebelum dipakai:
 * - Validasi VRM 0.x / 1.0
 * - Hitung triangle, material, tekstur, dimensi maksimum, & SpringBone
 * - Auto-map nama ekspresi & viseme
 * - Rekomendasikan Quality Tier per beban model
 */
export async function analyzeAndOptimizeVrm(
  fileName: string,
  bytes: ArrayBuffer
): Promise<VrmOptimizeReport> {
  const warnings: string[] = [];
  const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));

  try {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(blobUrl);
    const vrm = gltf.userData.vrm as VRM | undefined;

    if (!vrm) {
      throw new Error('File bukan model VRM 0.x/1.0 yang valid.');
    }

    let triangles = 0;
    const matSet = new Set<string>();
    const texSet = new Set<THREE.Texture>();
    let maxTextureSize = 0;

    vrm.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const geom = mesh.geometry;
        if (geom.index) triangles += geom.index.count / 3;
        else if (geom.attributes.position) triangles += geom.attributes.position.count / 3;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!m) continue;
          matSet.add(m.uuid);
          const anyMat = m as unknown as Record<string, unknown>;
          for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) {
            const tex = anyMat[key] as THREE.Texture | undefined;
            if (tex && tex.image) {
              texSet.add(tex);
              const img = tex.image as { width?: number; height?: number };
              maxTextureSize = Math.max(maxTextureSize, img.width ?? 0, img.height ?? 0);
            }
          }
        }
      }
    });

    triangles = Math.round(triangles);
    const springBones = vrm.springBoneManager?.joints?.size ?? 0;

    const available = new Set<string>();
    const exprManager = vrm.expressionManager;
    if (exprManager) {
      for (const name of Object.keys(exprManager.expressionMap ?? {})) {
        available.add(name.toLowerCase());
      }
    }

    const expressionMap: Record<string, string> = {};
    for (const [std, aliases] of Object.entries(EXPRESSION_ALIASES)) {
      const found = aliases.find((a) => available.has(a));
      if (found) expressionMap[std] = found;
    }

    let recommendedTier: QualityTier = 'high';
    if (triangles > 80_000 || maxTextureSize > 2048 || matSet.size > 24) {
      recommendedTier = 'low';
      warnings.push('Model cukup berat untuk GPU terintegrasi — disarankan mode kualitas Low.');
    } else if (triangles > 40_000 || maxTextureSize > 1024 || matSet.size > 14) {
      recommendedTier = 'balanced';
      warnings.push('Model menengah — mode Balanced direkomendasikan.');
    }

    if (maxTextureSize > 1024) {
      warnings.push(`Tekstur maksimum ${maxTextureSize}px terdeteksi; batas render otomatis diterapkan saat dimuat.`);
    }

    const metaVersion = (vrm.meta as { metaVersion?: string })?.metaVersion;
    const vrmVersion: VrmOptimizeReport['vrmVersion'] =
      metaVersion === '1' ? '1.0' : metaVersion === '0' ? '0.x' : 'unknown';

    // Simpan ke cache lokal melalui IPC Main Process
    const saved = await window.airaAPI.saveCustomVrm(fileName, bytes);

    return {
      fileName,
      vrmVersion,
      fileSizeBytes: bytes.byteLength,
      triangles,
      materials: matSet.size,
      textures: texSet.size,
      maxTextureSize,
      springBones,
      recommendedTier,
      expressionMap,
      warnings,
      cachedUrl: saved.cachedUrl,
    };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
