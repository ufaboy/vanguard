// Every model the game ships must be compressed: Draco geometry (KHR_draco_mesh_compression)
// and KTX2 / Basis textures (KHR_texture_basisu). Blender exports are raw; run them through
// `pnpm run optimize-models` (tanks) or `node scripts/optimize-models.mjs --world <file>`.
import fs from 'fs';
import path from 'path';

const MODELS_DIR = 'public/models';

function listGlbs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listGlbs(full);
    return entry.isFile() && entry.name.endsWith('.glb') ? [full] : [];
  });
}

/** Reads only the JSON chunk of a binary glTF (the header says how long it is). */
function readGltfJson(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(20);
    fs.readSync(fd, header, 0, 20, 0);
    if (header.toString('ascii', 0, 4) !== 'glTF') return null;
    const json = Buffer.alloc(header.readUInt32LE(12));
    fs.readSync(fd, json, 0, json.length, 20);
    return JSON.parse(json.toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
}

/** @returns {Array<{file: string, message: string}>} */
export function checkModelCompression(dir = MODELS_DIR) {
  const problems = [];
  for (const file of listGlbs(dir)) {
    const gltf = readGltfJson(file);
    if (!gltf) {
      problems.push({ file, message: 'not a binary glTF file' });
      continue;
    }
    const used = gltf.extensionsUsed || [];
    if ((gltf.meshes || []).length > 0 && !used.includes('KHR_draco_mesh_compression')) {
      problems.push({ file, message: 'geometry is not Draco-compressed' });
    }
    const raw = (gltf.images || []).filter((image) => image.mimeType !== 'image/ktx2');
    if (raw.length > 0) {
      problems.push({ file, message: `${raw.length} texture(s) not encoded as KTX2` });
    }
  }
  return problems;
}
