import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// 通用 GLB 角色：加载模型 + 归一化高度 + 动作状态机。
// 主角（小狐狸）和伴侣（rora）共用这一套，区别只是模型 URL 和挑的几段动作。
// 每个演员自己带 AnimationMixer 和 userData.glb.animate，player.js 的
// animateCharacter 检测到它会把驱动转交过来，所以占位骨架只作加载前兜底。

// Mixamo 动作自带根位移，角色坐标由外部（玩家输入 / 寻路）决定，
// 所以只保留髋部的竖直起伏，把水平位移钉死，免得人越走越飘。
export function inPlace(clip) {
  const copy = clip.clone();
  copy.tracks = copy.tracks.map((track) => {
    if (!/(hips|root)/i.test(track.name) || !track.name.endsWith('.position')) return track;
    const values = new Float32Array(track.values);
    const x = values[0];
    const z = values[2];
    for (let i = 0; i < values.length; i += 3) {
      values[i] = x;
      values[i + 2] = z;
    }
    const fixed = track.clone();
    fixed.values = values;
    return fixed;
  });
  return copy;
}

export function fitHeight(model, height) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.scale.setScalar(height / Math.max(size.y, 0.001));
  box.setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;
  model.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
}

// lieFreeze: 躺姿定格在那个时间比例（0~1），用 timeScale=0 而不是 paused，
// 因为 paused 的 action 不参与 crossFade，切换时会掉帧。
//
// speed / tired 是"像人"那层的输入。真模型没有疲惫动画，也没有变速走路动画，
// 但两件事能凑出来：走多快就让腿迈多快（walk 的 timeScale），
// 累了整个人往前塌一点（整体前倾）。这比什么都不做要真实得多。
export function animateGLB(character, { moving = false, pose = null, dt = 1 / 60, speed = 1, tired = 0, talking = false, time = 0 } = {}) {
  const glb = character.userData.glb;
  if (!glb) return false;
  const { mixer, model, play, actions } = glb;

  // 先定速度，再推进：这一帧的腿长在这一帧的速度上
  const pace = Math.max(0.6, Math.min(1.6, Number(speed) || 1));
  if (actions.walk) actions.walk.timeScale = moving ? pace : 1;

  mixer.update(dt);
  play(pose ? (pose.type === 'lie' ? 'lie' : 'sit') : (moving ? 'walk' : 'idle'));

  // 疲劳：没有疲惫动画，就用体态说话。幅度压得很小，不然像在鞠躬。
  // 说话时叠加轻微的点头/语调起伏，避免播音时整个人像雕像。
  const t = Math.max(0, Math.min(1, Number(tired) || 0));
  const speakNod = talking && !moving && pose?.type !== 'lie' ? Math.sin(time * 5.2) * 0.028 : 0;
  model.rotation.x = pose ? speakNod : t * 0.09 + speakNod;

  const y = pose?.y || 0;
  model.position.y = pose
    ? (pose.type === 'lie' ? y + 0.05 : Math.max(0, y - 0.45))
    : 0;
  return true;
}

// 把 GLB 异步挂到 root 上。root 里已有一个占位骨架，加载成功后隐藏它。
// 返回 Promise<glb|null>，方便外部在加载完成后做一次性设置（比如 rora 的生活系统取骨骼高度）。
export function attachActor(root, { url, clips, height = 2.0, rootScale = 1, lieFreeze = 0 }) {
  root.scale.setScalar(rootScale);
  const placeholder = root.userData.placeholder || null;

  return new Promise((resolve) => {
    new GLTFLoader().load(url, (gltf) => {
      const model = gltf.scene;
      fitHeight(model, height);
      root.add(model);
      if (placeholder) placeholder.visible = false;

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      for (const [name, clipName] of Object.entries(clips)) {
        const clip = gltf.animations.find((item) => item.name === clipName);
        if (!clip) continue;
        const action = mixer.clipAction(inPlace(clip));
        action.setLoop(THREE.LoopRepeat, Infinity);
        // 躺姿整段定格，不播过渡：li 动作前半是躺下过程，睡姿只在末段稳定
        if (name === 'lie' && lieFreeze > 0) {
          action.time = clip.duration * lieFreeze;
          action.timeScale = 0;
        }
        actions[name] = action;
      }

      let current = null;
      let currentAction = null;
      const freezeNames = new Set();
      if (lieFreeze > 0 && actions.lie) freezeNames.add('lie');

      function play(name, fade = 0.28) {
        if (!actions[name] || current === name) return;
        const next = actions[name];
        next.reset();
        next.paused = false;
        next.timeScale = freezeNames.has(name) ? 0 : 1;
        if (freezeNames.has(name)) next.time = next.getClip().duration * lieFreeze;
        next.play();
        if (currentAction && currentAction !== next) currentAction.crossFadeTo(next, fade, false);
        currentAction = next;
        current = name;
      }

      const glb = {
        model, mixer, actions, play,
        animate: (options) => animateGLB(root, options)
      };
      root.userData.glb = glb;
      resolve(glb);
    }, undefined, (error) => {
      console.warn(`角色模型加载失败：${url}，继续使用占位角色`, error);
      resolve(null);
    });
  });
}
