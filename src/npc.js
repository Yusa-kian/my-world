import * as THREE from 'three';
import { createPlaceholderCharacter, animateCharacter } from './player.js';
import { createMind } from './mind.js';
import { createMemory } from './memory.js';
import { createFlaws } from './agent.js';
import { resolveGoal as goalOn, routePath as pathOn } from './pathfind.js';

// 镇上的居民。每个人有自己的配色、四段日程和四套台词。
// 他们只在街道出现，走的是迷雾网格算出来的路（和玩家 walkTo 同一套），
// 所以不会穿墙、不会走进还没探索的区域。
const RESIDENTS = [
  {
    id: 'qing', name: '阿晴', role: '咖啡师', shop: 'cafe',
    look: { skin: 0xf7d3b6, shirt: 0xe8a0b4, sleeve: 0xdf8fa6, pants: 0x8d6f86, hairColor: 0x5b3a34, skirt: 0xe8a0b4 },
    schedule: {
      dawn:  { x: 20.5, z: -5.4, label: '在咖啡馆准备开店' },
      day:   { x: 20.5, z: -5.4, label: '在咖啡馆看店' },
      dusk:  { x: 20.5, z: -5.4, label: '在咖啡馆收拾柜台' },
      night: { x: 10, z: 7.6, label: '关店回家' }
    },
    lines: {
      dawn: ['早，咖啡机刚热上。', '今天第一杯想喝什么？', '面包还在烤箱里，等一会儿。'],
      day: ['店里刚好有空位。', '老样子，还是换一杯？', '你上次坐的那张桌子还空着。'],
      dusk: ['最后两杯，卖完就收。', '今天客人比平时多。', '你要不要带一杯走？'],
      night: ['店关了，明天再给你做。', '路灯亮了，回去慢点。', '我也该回家了。']
    }
  },
  {
    id: 'chen', name: '陈嫂', role: '超市店员', shop: 'market',
    look: { skin: 0xe3b994, shirt: 0x6f9e73, sleeve: 0x5d8a62, pants: 0x4d5e4a, hairColor: 0x5b4a3a },
    schedule: {
      dawn:  { x: -14, z: -5.2, label: '在超市卸货' },
      day:   { x: -14, z: -5.2, label: '在超市收银' },
      dusk:  { x: -14, z: -5.2, label: '在超市补货' },
      night: { x: -20.5, z: 16, label: '关店回家' }
    },
    lines: {
      dawn: ['今天的菜刚到，别挤。', '牛奶在冷藏柜第二层。', '要袋子吗？'],
      day: ['番茄今天便宜，拿两个？', '面包在左边第二排。', '慢慢挑，不着急。'],
      dusk: ['快收摊了，剩下的打折。', '你来得正好，还剩一点。', '明天早上有新货。'],
      night: ['关门了，明天再来。', '路上黑，早点回。', '我也要回去做饭了。']
    }
  },
  {
    id: 'mo', name: '阿默', role: '书店店员', shop: 'book',
    look: { skin: 0xf2c9a5, shirt: 0x7ba7e8, sleeve: 0x6d96d4, pants: 0x506581, hairColor: 0x3a3038, skirt: true },
    schedule: {
      dawn:  { x: -1.5, z: -5.7, label: '在书店开门' },
      day:   { x: -1.5, z: -5.7, label: '在书店整理书架' },
      dusk:  { x: -1.5, z: -5.7, label: '在书店看店' },
      night: { x: -20.5, z: 26, label: '关店回家' }
    },
    lines: {
      dawn: ['新书还没上架，先别翻。', '今天有一批旧书到。', '书店刚开门，安静。'],
      day: ['那本旅行绘本在窗边。', '买不买都行，先看。', '你要找哪一类？'],
      dusk: ['快关门了，慢慢挑。', '这本我今天刚读完。', '下次给你留一本。'],
      night: ['书店关了，明天见。', '别把书落在门口。', '我也要回去了。']
    }
  },
  {
    id: 'chenfilm', name: '老陈', role: '影院检票员', shop: 'cinema',
    look: { skin: 0xdeb08c, shirt: 0x8b6b4f, sleeve: 0x795b42, pants: 0x4e463c, hairColor: 0x4a4541 },
    schedule: {
      dawn:  { x: 35, z: -8.2, label: '在影院调试放映机' },
      day:   { x: 35, z: -8.2, label: '在影院检票' },
      dusk:  { x: 35, z: -8.2, label: '在影院散场' },
      night: { x: -26.5, z: -7.5, label: '关灯回家' }
    },
    lines: {
      dawn: ['第一场还没开始，别急。', '今天胶片有点旧。', '放映机刚调好。'],
      day: ['票给我看一下。', '中间那排看得最清楚。', '爆米花在左边柜台。'],
      dusk: ['散场了，慢点走。', '今天这场坐得挺满。', '下一场要等半小时。'],
      night: ['影院关门了。', '明天有早场。', '回去路上小心。']
    }
  },
  {
    id: 'su', name: '苏姐', role: '商场店员', shop: 'mall',
    look: { skin: 0xf0c8a8, shirt: 0xc17b8d, sleeve: 0xb06b7e, pants: 0x6c5660, hairColor: 0x4b343a, skirt: true },
    schedule: {
      dawn:  { x: 51, z: -6.2, label: '在商场开门' },
      day:   { x: 51, z: -6.2, label: '在商场看店' },
      dusk:  { x: 51, z: -6.2, label: '在商场盘点' },
      night: { x: 10, z: 7.6, label: '关店回家' }
    },
    lines: {
      dawn: ['刚开门，灯还没全亮。', '新款在里面那排。', '今天有活动。'],
      day: ['慢慢看，可以试。', '这件适合你。', '要拿另一个尺码吗？'],
      dusk: ['快打烊了，今天最后一批。', '盘点完就关门。', '明天上新。'],
      night: ['商场关了，明天再来。', '回去慢点。', '我也下班了。']
    }
  },
  {
    id: 'lin', name: '林叔', role: '邮局店员', shop: 'post',
    look: { skin: 0xdeb08c, shirt: 0xd79a5b, sleeve: 0xc98a4c, pants: 0x5c564d, hairColor: 0x4a4541 },
    schedule: {
      dawn:  { x: -37, z: -5.6, label: '在邮局分拣' },
      day:   { x: -37, z: -5.6, label: '在邮局收寄' },
      dusk:  { x: -37, z: -5.6, label: '在邮局封袋' },
      night: { x: -46, z: -4.9, label: '关局回家' }
    },
    lines: {
      dawn: ['今天的信不少。', '包裹先放台上。', '邮车还没走。'],
      day: ['寄哪里？', '这封信要称一下。', '邮票在右边抽屉。'],
      dusk: ['最后一班车要走了。', '今天的信都封好了。', '明天再来寄也来得及。'],
      night: ['邮局关门了。', '急件明天一早送。', '回去路上慢点。']
    }
  },
  {
    id: 'man', name: '小满', role: '面包房店员', shop: 'side-c',
    look: { skin: 0xf2c9a5, shirt: 0xe3c07b, sleeve: 0xd3ad67, pants: 0x6b5a45, hairColor: 0x3a3038, skirt: true },
    schedule: {
      dawn:  { x: -22.85, z: 36, label: '在面包房出炉' },
      day:   { x: -22.85, z: 36, label: '在面包房看店' },
      dusk:  { x: -22.85, z: 36, label: '在面包房打折' },
      night: { x: -20.5, z: 26, label: '关店回家' }
    },
    lines: {
      dawn: ['第一炉刚出来，小心烫。', '可颂今天烤得不错。', '面包房刚开门。'],
      day: ['要哪个？刚出炉。', '全麦的卖得最好。', '给你留了一个。'],
      dusk: ['剩下的打折。', '卖完就关门。', '明天早点来。'],
      night: ['面包房关了。', '明天还是这个点出炉。', '回去慢点。']
    }
  },
  {
    id: 'wang', name: '王姨', role: '洗衣店店员', shop: 'side-b',
    look: { skin: 0xe6c2a0, shirt: 0x8fa9b8, sleeve: 0x7d96a5, pants: 0x53616b, hairColor: 0x5a5048 },
    schedule: {
      dawn:  { x: -22.7, z: 26, label: '在洗衣店开门' },
      day:   { x: -22.7, z: 26, label: '在洗衣店收衣' },
      dusk:  { x: -22.7, z: 26, label: '在洗衣店叠衣' },
      night: { x: -26.5, z: -7.5, label: '关店回家' }
    },
    lines: {
      dawn: ['衣服洗好了，来拿吧。', '今天机器转得早。', '洗衣店刚开门。'],
      day: ['这件要干洗。', '口袋里的东西先掏干净。', '下午能取。'],
      dusk: ['今天最后一锅。', '叠好放架子上了。', '明天再来拿也行。'],
      night: ['洗衣店关了。', '明天早上开门。', '回去慢点。']
    }
  }
];

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function wrapPi(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// NPC 的寻路：在迷雾网格上跑 A*，但给车道格子加惩罚。
// 具体的算法在 pathfind.js（和 rora、执行器共用一份），这里只补一条自己的规矩：
// 并排走的时候各自错开半米，免得像排队。

// 名字牌：// 名字牌：水墨色圆角底 + 中文名，正交相机下跟着人走
function nameTag(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(28,40,52,0.82)';
  ctx.beginPath();
  ctx.roundRect(8, 10, 240, 56, 26);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = '700 38px system-ui, sans-serif';
  ctx.fillStyle = '#fff5e6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 128, 39);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthWrite: false, toneMapped: false
  }));
  sprite.scale.set(3.6, 1.125, 1);
  sprite.position.y = 3.25;
  sprite.name = 'npc-name';
  return sprite;
}

export function createNPCs({ field, bounds, playerPosition = null }) {
  // 基础步速：正常走路 1.7m/s，心事会把这条线上下拖
  const BASE_SPEED = 1.7;
  const group = new THREE.Group();
  group.name = 'npcs';
  const people = RESIDENTS.map((def, index) => {
    const mesh = createPlaceholderCharacter(def.look);
    mesh.scale.setScalar(0.95);
    // 四个人的行走线各自错开一点，免得并排时像排队
    const offset = (index - 1.5) * 0.52;
    mesh.position.set(def.schedule.dawn.x + offset, 0, def.schedule.dawn.z);
    mesh.name = `npc-${def.id}`;
    mesh.add(nameTag(def.name));
    group.add(mesh);
    return {
      ...def,
      mesh,
      // 今天他心里揣着的那件事：决定走多快、手放哪儿、这一整天说什么
      mind: createMind({ id: def.id, name: def.name, role: def.role }),
      // 这些天发生过什么：你上次买了什么、上回你走开了。只往台词里走，不参与决策
      memory: createMemory({ id: def.id }),
      // 破绽的发条：路口犹豫、走错折返。太顺的寻路是最不像人的地方
      flaws: createFlaws(),
      x: mesh.position.x,
      z: mesh.position.z,
      offset,
      path: null,
      waypoint: 0,
      goal: null,
      period: null,
      pause: 0,
      stray: null,
      talking: false,
      heading: Math.PI / 4,
      speedNow: 0,       // 当前实际速度，从 0 缓动上去——不是一按开关就满速
      lookAt: null,      // 说话时看的那个人
      dayStamp: null     // 上次抽心事的日期
    };
  });

  let currentPeriod = null;
  // 雨有多大（0..1）。下雨天没人愿意在街上闲逛，这件事在 tick 和 say 里都要用
  let wet = 0;

  // 鞋是唯一能换的部件：心里那件"想换双鞋"办成之后，第二天他真的穿着新的出门。
  // 这份证据不需要一句台词来宣布——玩家自己会看见。
  function dressToMind(npc) {
    const wearing = npc.mind.state().solves.includes('shoes');
    const shoes = npc.mesh.userData?.shoes;
    if (shoes) {
      for (const shoe of shoes) {
        if (!shoe?.material) continue;
        shoe.material.color.setHex(wearing ? 0x9a6a3e : 0x3d464c);
        shoe.material.roughness = wearing ? 0.95 : 0.8;
      }
    }
    return wearing;
  }

  for (const npc of people) dressToMind(npc);

  // 居民按自己的日程走遍全镇，不受迷雾限制——没探索到的地方本来就有一层雾盖着，
  // 玩家看不见他们；等玩家走过去雾散开，正好看见对方在做自己的事。
  // 这里只处理「目标点落在建筑/树上」的情况，吸附到旁边能站的地方。
  function resolveGoal(x, z) {
    return goalOn(field, x, z, 6);
  }

  // 给一个居民算路线。起点/终点允许落在车道上（门口本来就靠着街），
  // 中间的路点则会被 A* 推到人行道上；并排的人各错开半米。
  function routePath(npc, fromX, fromZ, toX, toZ) {
    return pathOn(field, fromX, fromZ, toX, toZ, {
      offsetFor: (p) => ((Math.abs(p.z + 5.15) < 2 || Math.abs(p.z - 8.6) < 2) ? npc.offset : 0)
    });
  }

  // 日程里要去哪儿。下雨天不散步：黄昏那趟直接取消，去白天的落脚点躲着
  function targetFor(npc, period) {
    if (wet > 0.5 && period === 'dusk') return npc.schedule.day;
    return npc.schedule[period] || npc.schedule.day;
  }

  function setPeriod(period) {
    if (period === currentPeriod) return;
    currentPeriod = period;
    for (const npc of people) {
      const target = targetFor(npc, period);
      const goal = resolveGoal(target.x, target.z);
      if (!goal) continue;
      npc.goal = goal;
      npc.path = routePath(npc, npc.x, npc.z, goal.x, goal.z);
      npc.waypoint = 0;
      npc.pause = 0;
    }
  }

  function tick(dt, time, period) {
    setPeriod(period);
    const today = dayKey();
    const lookPoint = playerPosition ? playerPosition() : null;

    for (const npc of people) {
      // 每天换一次心事。昨天没解决的，有一半概率今天接着揣着
      if (npc.dayStamp !== today) {
        npc.dayStamp = today;
        npc.mind.roll(today);
      }

      let moving = false;
      let wantSpeed = 0;
      npc.flaws.tick(dt);

      if (!npc.talking && !npc.path) {
        // 目标还没算出来：下一帧再试一次
        const target = targetFor(npc, currentPeriod);
        npc.goal = resolveGoal(target.x, target.z);
        if (npc.goal) npc.path = routePath(npc, npc.x, npc.z, npc.goal.x, npc.goal.z);
      }

      // 走错的那一小段：朝错误的方向走一米，站住，然后才回过神
      if (!npc.talking && npc.pause > 0) {
        npc.pause -= dt;
      } else if (!npc.talking && npc.stray) {
        const sx = npc.stray.x - npc.x;
        const sz = npc.stray.z - npc.z;
        const distance = Math.hypot(sx, sz);
        if (distance < 0.3) {
          npc.stray = null;
          npc.pause = 0.5 + Math.random() * 0.6;
        } else {
          const headingWant = Math.atan2(sx, sz);
          const allow = Math.abs(wrapPi(headingWant - npc.heading)) > 1.1 ? 0 : 1;
          wantSpeed = BASE_SPEED * 0.82 * npc.mind.pace() * allow;
          npc.heading = headingWant;
        }
      } else if (!npc.talking && npc.path && npc.waypoint < npc.path.length) {
        const wp = npc.path[npc.waypoint];
        const dx = wp.x - npc.x;
        const dz = wp.z - npc.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.5) {
          npc.waypoint += 1;
          // 到点了会停一会儿。下雨就少停：站着挨淋的人站不久
          if (npc.waypoint >= npc.path.length) {
            npc.pause = wet > 0.4 ? 1 + Math.random() * 1.5 : 2 + Math.random() * 5;
          } else {
            // 路口犹豫：拐弯前先顿一下，不是导航点对点那么顺
            const next = npc.path[npc.waypoint];
            const turn = Math.atan2(next.x - wp.x, next.z - wp.z) - Math.atan2(dx, dz);
            npc.pause = npc.flaws.corner(turn);
          }
        } else {
          const headingWant = Math.atan2(dx, dz);
          // 方向差得多就先站住转身——人不会横着平移过去
          const turn = Math.abs(wrapPi(headingWant - npc.heading));
          const allow = turn > 1.1 ? 0 : 1;
          // 快到的时候自己慢下来，不是一脚刹住
          const ease = Math.min(1, distance / 1.4 + 0.25);
          // 下雨走得急一点：不是跑，是把步子加快
          const hurry = 1 + wet * 0.22;
          wantSpeed = BASE_SPEED * npc.mind.pace() * allow * ease * hurry;
          npc.heading = headingWant;
          // 走错折返：走得好好的，多走一步才想起"不对"
          if (allow && distance > 2.6 && npc.flaws.strayReady() && field) {
            const side = Math.random() < 0.5 ? 1 : -1;
            const sx = npc.x - (dz / distance) * 1.1 * side;
            const sz = npc.z + (dx / distance) * 1.1 * side;
            const k = field.index(sx, sz);
            if (k >= 0 && !field.blocked[k]) npc.stray = { x: sx, z: sz };
          }
        }
      }

      // 速度不是开关：起步要半秒多才到全速，停下来比起步快
      const dv = wantSpeed - npc.speedNow;
      const accel = dv > 0 ? 2.8 : 7.0;
      npc.speedNow += Math.sign(dv) * Math.min(Math.abs(dv), accel * dt);

      if (npc.speedNow > 0.05 && !npc.talking) {
        const wp = npc.stray || npc.path?.[npc.waypoint];
        if (wp) {
          const dx = wp.x - npc.x;
          const dz = wp.z - npc.z;
          const distance = Math.hypot(dx, dz) || 1;
          const step = Math.min(npc.speedNow * dt, distance);
          npc.x += dx / distance * step;
          npc.z += dz / distance * step;
          moving = true;
        }
      }

      npc.mesh.position.set(npc.x, 0, npc.z);
      // 身体慢慢转过去；头转得更快，交给 animateCharacter 的 look
      const diff = wrapPi(npc.heading - npc.mesh.rotation.y);
      npc.mesh.rotation.y += diff * Math.min(1, dt * 4.5);

      // 累不累：一天下来谁都会乏；腰疼腿酸的人更明显
      const baseTired = period === 'night' ? 0.5 : period === 'dusk' ? 0.32 : 0.08;
      const tired = Math.min(1, baseTired + (1 - npc.mind.pace()) * 1.4);

      npc.lookAt = npc.talking ? lookPoint : null;
      animateCharacter(npc.mesh, {
        moving,
        time: time + npc.mesh.id,
        dt,
        speed: npc.speedNow / BASE_SPEED,
        tired,
        look: npc.lookAt,
        gesture: npc.mind.gesture()
      });
    }
  }

  // 玩家附近可交谈的居民
  function nearest(x, z, maxDistance = 3.2) {
    let best = null;
    let bestD = maxDistance;
    for (const npc of people) {
      const d = Math.hypot(npc.x - x, npc.z - z);
      if (d < bestD) { bestD = d; best = npc; }
    }
    return best;
  }

  function setTalking(npc, active) {
    // rora 和蛋共用一个对话框，但它们不是居民：没有 mind 可记"今天聊过了"
    if (!npc?.mind) return;
    npc.talking = active;
    if (active) {
      // 停下来说话，不是边走边说；顺便记一笔"今天聊过了"
      npc.speedNow = 0;
      npc.mind.noteTalk();
    } else {
      npc.lookAt = null;
      npc.pause = 1.2;
    }
  }

  // 这件心事能怎么帮：要东西、要钱，还是只要有人站在这儿
  function help(npc) {
    return npc ? npc.mind.help() : null;
  }

  // 说出来了：心事还在，但轻一些
  function ease(npc) {
    return npc?.mind ? npc.mind.ease() : null;
  }

  // 办成了：他今天的账上划掉一件，鞋也换了
  function resolve(npc, key = null) {
    if (!npc) return { ok: false, reason: 'no-npc' };
    const result = npc.mind.resolve(key);
    if (result.ok) dressToMind(npc);
    return result;
  }

  function describe() {
    return people.map((npc) => {
      const mind = npc.mind.state();
      return {
        id: npc.id, name: npc.name, role: npc.role,
        x: +npc.x.toFixed(1), z: +npc.z.toFixed(1),
        doing: npc.schedule[currentPeriod]?.label || '',
        talking: npc.talking,
        // 他心里那件事：大脑要判断"这人今天能不能搭话"就看这个
        worry: mind.worry ? mind.worry.name : null,
        worryKey: mind.worry ? mind.worry.key : null,
        pace: mind.pace,
        // 能不能帮上、要什么
        help: mind.help ? mind.help.kind : null,
        helpLabel: mind.help ? mind.help.label : null,
        eased: mind.eased.length,
        warmth: mind.warmth,
        solves: mind.solves,
        talks: mind.talks,
        met: mind.met,
        daysSinceTalk: mind.daysSinceTalk,
        // 记忆流水：他记得几件事、有没有还没说出口的那句
        remembers: npc.memory.state().count,
        missed: Boolean(npc.memory.find('missed', (e) => !e.said)),
        // 破绽：现在是不是正在犹豫 / 走错了
        hesitating: npc.pause > 0.15 && !npc.talking,
        straying: Boolean(npc.stray)
      };
    });
  }

  // 这个人的一段对话：招呼 → 昨天那件事 → 记忆 → 此刻 → 心事 → 告别。
  // 记忆流水从他自己那本账里取，取出来就标记"说过了"，不会连着两次提同一件。
  function say(npc, period) {
    if (!npc) return [];
    const base = npc.lines?.[period] || npc.lines?.day || [];
    // 正赶路的人只"嗯"一声——忙的时候还能长篇大论的，是没在忙
    const busy = npc.speedNow > 0.9 && Math.random() < 0.4;
    const memoryLines = busy || !npc.memory?.script
      ? []
      : npc.memory.script({ shopId: npc.shop || null, limit: 2 });
    if (!npc.mind?.dialog) return base;
    return npc.mind.dialog({ baseLines: base, rain: wet > 0.35, memoryLines, busy });
  }

  // 记一笔：谁做了什么。这里只管往流水里写，怎么说出口由 say() 决定
  function record(npc, type, payload = {}) {
    if (!npc) return null;
    return npc.memory.note(type, payload);
  }

  // 陪站被打断：这不是"没聊完"，是说好了要听、结果走了——最该记住的一种
  function noteMissed(npc, what = '上次那件事') {
    if (!npc) return null;
    return npc.memory.note('missed', { what });
  }

  // 外面下雨了：步子会快一点，黄昏那趟散步取消，开口先抱怨一句天气
  function setWeather(value) {
    wet = Math.max(0, Math.min(1, Number(value) || 0));
    return wet;
  }

  return {
    group, people, tick, nearest, setTalking, setPeriod, describe, say,
    help, ease, resolve, setWeather, record, noteMissed,
    get wet() { return wet; }
  };
}
