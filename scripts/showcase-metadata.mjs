import fs from 'node:fs/promises';
import path from 'node:path';
import * as T from '../public/vendor/build/three.module.js';
import {inspectRoomGlb} from '../worker/mcp-finalize.mjs';

/** Derive delivery bounds from actual exported transforms, not stale native matrices. */
export async function finalizeShowcaseMetadata(job, id) {
  const bytes = await fs.readFile(path.join(job, 'model.glb'));
  const audit = inspectRoomGlb(bytes);
  const data = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const bounds = new T.Box3();
  function walk(index, parent) {
    const node = data.nodes[index];
    const local = node.matrix ? new T.Matrix4().fromArray(node.matrix) : new T.Matrix4().compose(
      new T.Vector3().fromArray(node.translation || [0, 0, 0]),
      new T.Quaternion().fromArray(node.rotation || [0, 0, 0, 1]),
      new T.Vector3().fromArray(node.scale || [1, 1, 1]));
    const world = parent.clone().multiply(local);
    if (node.mesh !== undefined) for (const primitive of data.meshes[node.mesh].primitives) {
      const accessor = data.accessors[primitive.attributes.POSITION];
      if (!accessor.min || !accessor.max) throw Error('Missing exported geometry bounds.');
      bounds.union(new T.Box3(new T.Vector3(...accessor.min), new T.Vector3(...accessor.max)).applyMatrix4(world));
    }
    for (const child of node.children || []) walk(child, world);
  }
  for (const node of data.scenes[data.scene || 0].nodes) walk(node, new T.Matrix4());
  const sources = JSON.parse(await fs.readFile(new URL('../docs/landing-showcase-sources.json', import.meta.url), 'utf8'));
  const source = sources.sources.find(item => item.id === id);
  if (!source) throw Error('Missing licensed source record.');
  const metadata = JSON.parse(await fs.readFile(path.join(job, 'metadata.json'), 'utf8'));
  Object.assign(metadata, source, {bounds: {min: bounds.min.toArray(), max: bounds.max.toArray()}, exportAudit: audit});
  await fs.writeFile(path.join(job, 'metadata.json'), JSON.stringify(metadata, null, 2));
  const {sourceImages, sourceBlend, ...publicMetadata} = metadata;
  await fs.writeFile(path.join(job, 'public-metadata.json'), JSON.stringify(publicMetadata, null, 2));
  await fs.writeFile(path.join(job, 'export-audit.json'), JSON.stringify(audit, null, 2));
  return {id, ...audit, bounds: metadata.bounds, camera: metadata.camera};
}
