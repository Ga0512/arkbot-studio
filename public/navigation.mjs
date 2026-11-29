import {Vector3} from './vendor/build/three.module.js';

export const navigationKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyQ','KeyE']);
const up = new Vector3(0,1,0);

/** Ground-relative walking, independent of camera pitch and frame rate. */
export function updateWalk(camera, keys, elapsed, bounds, obstacles = []) {
  const dt = Math.min(Math.max(elapsed,0),.05);
  const turn = Number(keys.has('ArrowLeft')) - Number(keys.has('ArrowRight'));
  if (turn) camera.rotateOnWorldAxis(up,turn*dt*1.65);
  const forward = new Vector3(0,0,-1).applyQuaternion(camera.quaternion);
  forward.y=0;forward.normalize();
  const right = new Vector3().crossVectors(forward,up);
  const movement = new Vector3();
  const ahead = Number(keys.has('KeyW')||keys.has('ArrowUp')) - Number(keys.has('KeyS')||keys.has('ArrowDown'));
  const sideways = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
  movement.addScaledVector(forward,ahead).addScaledVector(right,sideways);
  movement.y += Number(keys.has('KeyE'))-Number(keys.has('KeyQ'));
  if (movement.lengthSq()) movement.normalize().multiplyScalar(dt*(keys.has('ShiftLeft')?2.4:1.45));
  const next = camera.position.clone();
  const blocked = (x,z) => obstacles.some(b => x>b.min.x-.14 && x<b.max.x+.14 && z>b.min.z-.14 && z<b.max.z+.14);
  if (!blocked(next.x+movement.x,next.z)) next.x+=movement.x;
  if (!blocked(next.x,next.z+movement.z)) next.z+=movement.z;
  next.y+=movement.y;
  if (bounds) next.clamp(new Vector3().fromArray(bounds.min),new Vector3().fromArray(bounds.max));
  camera.position.copy(next);
}
