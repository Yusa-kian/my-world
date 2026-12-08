import * as THREE from 'three';

function limb(parent, x, y, length, radius, color) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.9, length, 10),
    new THREE.MeshStandardMaterial({ color, roughness: 0.8 })
  );
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  pivot.add(mesh);
  parent.add(pivot);
  return pivot;
}

// 占位角色：站立 / 坐下 / 躺下三种姿态都在同一个骨架上做，方便换成真模型前的过渡。
// 配色走参数，伴侣用同一套骨架换色 + 加裙子就行。
export function createPlaceholderCharacter(options = {}) {
  const {
    skin = 0xf3c9a8,
    shirt = 0x7ba7e8,
    sleeve = 0x6d96d4,
    pants = 0x506581,
    hairColor = 0x4a3b36,
    shoe = 0x3d464c,
    skirt = false
  } = options;

  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.46, 0.95, 14),
    new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.75 })
  );
  torso.position.y = 1.15;
  torso.castShadow = true;
  body.add(torso);

  if (skirt) {
    const skirtMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.62, 0.46, 16, 1, true),
      new THREE.MeshStandardMaterial({ color: skirt === true ? 0xe8a0b4 : skirt, roughness: 0.86, side: THREE.DoubleSide })
    );
    skirtMesh.position.y = 0.72;
    skirtMesh.castShadow = true;
    body.add(skirtMesh);
  }

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.27, 0.06, 8, 16),
    new THREE.MeshStandardMaterial({ color: 0xf7f1e6, roughness: 0.8 })
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.62;
  body.add(collar);

  const headGroup = new THREE.Group();
  headGroup.position.y = 2.02;
  headGroup.rotation.x = -0.38;
  body.add(headGroup);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 20, 16),
    new THREE.MeshStandardMaterial({ color: skin, roughness: 0.85 })
  );
  head.castShadow = true;
  headGroup.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.43, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.46),
    new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.9 })
  );
  hair.position.y = 0.12;
  hair.castShadow = true;
  headGroup.add(hair);

  // 后脑的长发，让伴侣从背后也能认出来
  if (skirt) {
    const ponytail = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.22, 0.55, 6, 12),
      new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.9 })
    );
    ponytail.position.set(0, -0.24, -0.34);
    ponytail.rotation.x = 0.16;
    ponytail.castShadow = true;
    headGroup.add(ponytail);
  }

  for (const side of [-1, 1]) {
    const bang = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.28, 0.14),
      new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.9 })
    );
    bang.position.set(side * 0.2, 0.06, 0.34);
    bang.rotation.z = side * 0.16;
    headGroup.add(bang);

    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x2c2c2a, roughness: 0.4 })
    );
    eye.position.set(side * 0.15, -0.05, 0.385);
    headGroup.add(eye);

    const blush = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xef9fb6, roughness: 0.9 })
    );
    blush.scale.set(1, 0.55, 0.3);
    blush.position.set(side * 0.27, -0.17, 0.31);
    headGroup.add(blush);
  }

  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xe6b595, roughness: 0.9 })
  );
  nose.position.set(0, -0.12, 0.405);
  headGroup.add(nose);

  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.026, 0.03),
    new THREE.MeshStandardMaterial({ color: 0xc46b6b, roughness: 0.8 })
  );
  mouth.position.set(0, -0.19, 0.39);
  headGroup.add(mouth);

  const armL = limb(body, -0.47, 1.48, 0.72, 0.11, sleeve);
  const armR = limb(body, 0.47, 1.48, 0.72, 0.11, sleeve);

  // 腿分大腿 + 小腿两段：有膝关节，坐下时才不会像根木棍戳出去
  const makeLeg = (x) => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.78, 0);
    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.135, 0.42, 10),
      new THREE.MeshStandardMaterial({ color: pants, roughness: 0.8 })
    );
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);
    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.135, 0.125, 0.36, 10),
      new THREE.MeshStandardMaterial({ color: pants, roughness: 0.8 })
    );
    shin.position.y = -0.18;
    shin.castShadow = true;
    knee.add(shin);

    const shoeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.14, 0.38),
      new THREE.MeshStandardMaterial({ color: shoe, roughness: 0.8 })
    );
    shoeMesh.position.set(0, -0.34, 0.08);
    shoeMesh.castShadow = true;
    shoeMesh.name = 'shoe';
    knee.add(shoeMesh);

    body.add(hip);
    return { hip, knee, shoe: shoeMesh };
  };

  const leftLeg = makeLeg(-0.2);
  const rightLeg = makeLeg(0.2);
  const legL = leftLeg.hip;
  const legR = rightLeg.hip;
  const kneeL = leftLeg.knee;
  const kneeR = rightLeg.knee;

  group.userData = {
    body, head, headGroup, armL, armR, legL, legR, kneeL, kneeR, pose: null,
    // 鞋是唯一"能换"的部件：心事里有一件是"想换双鞋"，办成之后真的换给他
    shoes: [leftLeg.shoe, rightLeg.shoe]
  };
  return group;
}

// 姿态：null = 站立；{ type: 'sit' | 'lie', y } —— y 是坐面 / 床面的世界高度
//
// 除了姿态，这里还管"像人"的那点小事：
//   speed   这一步走得多快（0 刚起步 / 1 正常 / 1.5 赶时间）—— 决定步幅、步频、上下起伏
//   tired   0..1 的疲劳：躯干前倾、肩膀塌、摆臂变小、头低下去
//   gesture 手上那点小动作（撑腰 / 揉眼 / 搭凉棚 / 抱臂 / 低头看鞋），
//           不是一直保持，是过一会儿做一下——人不会像雕塑一样摆一个姿势半天
//   look    说话时看向哪儿：脖子先转，转不够上身补一点。没人对着空气讲话
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, k) => a + (b - a) * k;
function wrapPi(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function animateCharacter(character, options = {}) {
  const {
    moving = false, time = 0, pose = null, dt = 1 / 60,
    speed = 1, tired = 0, talking = false, look = null, gesture = null
  } = options;

  // 换成真 GLB 模型后，骨骼动作由 companion.js 的 AnimationMixer 接管
  if (character.userData.glb?.animate) {
    return character.userData.glb.animate({ moving, pose, dt, speed, tired, talking, time });
  }
  const { body, headGroup, armL, armR, legL, legR, kneeL, kneeR } = character.userData;
  if (!body) return;

  // 每人一个相位差：四个人站一排时不会像军训一样同频呼吸
  if (character.userData.seed === undefined) character.userData.seed = Math.random() * Math.PI * 2;
  const seed = character.userData.seed;

  const t = clamp01(tired);
  const breath = Math.sin(time * 1.85 + seed) * 0.014;

  if (pose && pose.type === 'sit') {
    // 髋关节落在坐面上，腿向前折平
    body.position.set(0, pose.y - 0.72, 0);
    body.rotation.set(-0.1 + breath * 0.5, 0, 0);
    legL.rotation.x = -1.42;
    legR.rotation.x = -1.34;
    kneeL.rotation.x = 1.5;
    kneeR.rotation.x = 1.44;
    // 坐着也在动：胸口起伏，手搁在膝上一会儿又换个姿势
    const shift = Math.sin(time * 0.34 + seed);
    armL.rotation.x = -0.62 + breath * 1.8;
    armR.rotation.x = -0.58 - breath * 1.8;
    armL.rotation.z = -0.06 + shift * 0.05;
    armR.rotation.z = 0.06 - shift * 0.05;
    headGroup.rotation.x = -0.34 - t * 0.16;
    headGroup.rotation.y = Math.sin(time * 0.16 + seed) * 0.2;
    return;
  }

  if (pose && pose.type === 'lie') {
    // 整个人向后放平：头朝 -z（床头），脚朝 +z（床尾）
    body.position.set(0, pose.y + 0.34 + Math.sin(time * 0.9 + seed) * 0.008, 0);
    body.rotation.set(-Math.PI / 2, 0, 0);
    legL.rotation.x = 0.06;
    legR.rotation.x = -0.04;
    kneeL.rotation.x = 0.02;
    kneeR.rotation.x = -0.02;
    armL.rotation.x = 0.1;
    armR.rotation.x = -0.06;
    armL.rotation.z = -0.22;
    armR.rotation.z = 0.22;
    headGroup.rotation.x = 0.28;
    headGroup.rotation.y = Math.sin(time * 0.11 + seed) * 0.12;
    return;
  }

  // ——— 站立 / 行走 ———
  // 步幅和步频分开：走快了是步子大，不是腿抖得急。
  const pace = Math.max(0, Math.min(1.7, Number(speed) || 0));
  const stride = 0.52 * Math.min(1.7, Math.max(0.3, pace)) * (1 - t * 0.2);
  const rate = 9.0 * (0.78 + 0.26 * Math.min(pace, 1.6));
  const phase = time * rate + seed;
  const swing = moving ? Math.sin(phase) * stride : 0;
  // 站着的时候身体自己会晃：约十秒一个来回的重心转移
  const sway = Math.sin(time * 0.58 + seed);

  if (moving) {
    // 累了的人走路不怎么颠：步子沉，起伏小
    body.position.set(0, Math.abs(Math.sin(phase)) * 0.055 * (0.62 + pace * 0.4) * (1 - t * 0.35), 0);
    body.rotation.set(0.03 * pace + t * 0.16, 0, Math.sin(phase) * 0.024);
  } else {
    body.position.set(sway * 0.026, breath * 0.7, 0);
    body.rotation.set(t * 0.14, 0, sway * 0.017);
  }

  const armK = 1 - t * 0.3;                    // 累了，手臂先懒得摆
  const idleArm = moving ? 0 : Math.sin(time * 1.1 + seed) * 0.05;
  armL.rotation.set(swing * armK + idleArm, 0, -0.05 - sway * 0.02);
  armR.rotation.set(-swing * armK - idleArm, 0, 0.05 + sway * 0.02);
  legL.rotation.x = -swing * 0.85;
  legR.rotation.x = swing * 0.85;
  kneeL.rotation.x = Math.max(0, swing) * 0.55;
  kneeR.rotation.x = Math.max(0, -swing) * 0.55;

  let headX = -0.38 - t * 0.2;
  let headY = moving
    ? Math.sin(phase * 0.5) * 0.05
    : Math.sin(time * 0.19 + seed * 3) * 0.24;

  // 站着发呆的时候会抬头看看天——不常发生，一天几次
  if (!moving) {
    const glance = Math.sin(time * 0.13 + seed * 5);
    const k = Math.max(0, glance - 0.9) / 0.1;
    headX -= k * 0.3;
    headY += k * 0.15;
  }

  // 小动作：低频正弦过阈值当门控，大约每二十多秒做五六秒
  const gw = gesture && !moving
    ? Math.max(0, Math.sin(time * 0.26 + seed * 4) - 0.4) / 0.6
    : 0;
  if (gw > 0.01) {
    const w = Math.min(1, gw);
    if (gesture === 'waist') {
      armR.rotation.x = lerp(armR.rotation.x, -0.42, w);
      armR.rotation.z = lerp(armR.rotation.z, 0.62, w);
      body.rotation.x += 0.05 * w;
      headY *= 0.4;
    } else if (gesture === 'rub-eye') {
      armR.rotation.x = lerp(armR.rotation.x, -2.15, w);
      armR.rotation.z = lerp(armR.rotation.z, -0.42, w);
      headX += 0.14 * w;
    } else if (gesture === 'look-far') {
      armR.rotation.x = lerp(armR.rotation.x, -1.62, w);
      armR.rotation.z = lerp(armR.rotation.z, -0.34, w);
      headX -= 0.16 * w;
    } else if (gesture === 'hug-self') {
      armL.rotation.x = lerp(armL.rotation.x, -1.05, w);
      armR.rotation.x = lerp(armR.rotation.x, -1.05, w);
      armL.rotation.z = lerp(armL.rotation.z, 0.78, w);
      armR.rotation.z = lerp(armR.rotation.z, -0.78, w);
      body.rotation.x += 0.04 * w;
    } else if (gesture === 'look-down') {
      headX += 0.26 * w;
    }
  }

  // 说话时看人：脖子先转，不够上身补。转过来这件事本身就是"她在跟你说话"
  if (look) {
    const want = wrapPi(Math.atan2(look.x - character.position.x, look.z - character.position.z)
      - character.rotation.y);
    headY = lerp(headY, Math.max(-0.95, Math.min(0.95, want)), Math.min(1, dt * 6));
    body.rotation.y = lerp(body.rotation.y, Math.max(-0.45, Math.min(0.45, want * 0.4)), Math.min(1, dt * 3.2));
    headX = lerp(headX, -0.3, Math.min(1, dt * 4));
  }

  headGroup.rotation.x = Math.max(-0.9, Math.min(-0.02, headX));
  headGroup.rotation.y = headY;
}

// 旧名字保留，别的地方还在用
export const animateWalk = (character, moving, time) => animateCharacter(character, { moving, time });
