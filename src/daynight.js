// 昼夜：四个时段不止换颜色，太阳的位置、天空、环境反射、曝光全都跟着走。
// sunDir 是「指向太阳」的单位向量，按等距视角的可见面（+X 东面、+Z 南面）来设计光位：
//   清晨 → 东边低角度斜射，长影子横穿街道
//   中午 → 头顶偏东，影子短、反差硬
//   黄昏 → 南边低角度平射，立面被烤成暖色、东侧转暗
//   夜晚 → 月光高悬偏东，整体转冷，靠路灯和橱窗提亮

export const PERIODS = [
  {
    key: 'dawn', name: '清晨', hour: 7,
    // 东边低角度、略偏北：光从店铺背后斜擦过来，影子长长地横扫过街道，
    // 朝街立面只吃天光，形成「暖亮侧面 + 冷调正面」的清晨对比
    sunDir: [0.72, 0.27, 0.40],
    sun: 0xffaa5a, sunI: 3.6,
    hemiSky: 0xc9d2e0, hemiGround: 0x9a8a72, hemiI: 0.6,
    skyZenith: 0x5b82b0, skyHorizon: 0xf5d0ae, skyGround: 0xd0bda6, skySun: 0xffd9ac,
    bg: 0xdcc9b2, fog: 0xdcc9b2, fogNear: 60, fogFar: 205,
    env: 0.75, exposure: 1.24, bloom: 0.18,
    fogTint: 0xe6dccb, warm: 0.15, vignette: 1.0, grain: 0.012, fill: 0.16, lamp: 0.55
  },
  {
    key: 'day', name: '白天', hour: 12,
    sunDir: [0.34, 0.92, 0.22],
    sun: 0xfff4e2, sunI: 3.6,
    hemiSky: 0xc9dcec, hemiGround: 0x7d7660, hemiI: 0.42,
    skyZenith: 0x3170ad, skyHorizon: 0xcfdde6, skyGround: 0xbfccd5, skySun: 0xfff8e8,
    bg: 0xc6d2da, fog: 0xc8d4dc, fogNear: 70, fogFar: 240,
    env: 0.85, exposure: 1.06, bloom: 0.14,
    fogTint: 0xdbe5ee, warm: 0.04, vignette: 1.0, grain: 0.012, fill: 0.2, lamp: 0
  },
  {
    key: 'dusk', name: '黄昏', hour: 18,
    // 南边压得极低的落日，几乎平射在店铺立面上：门脸整片烤成橙色，
    // 广场上的树影往街道方向拉得很长，跟正午的顶光一眼就能分开
    sunDir: [0.30, 0.20, 0.94],
    sun: 0xff8a3c, sunI: 3.7,
    hemiSky: 0xd8b8a8, hemiGround: 0x8a7060, hemiI: 0.58,
    skyZenith: 0x54506e, skyHorizon: 0xf7b47a, skyGround: 0xd79e7a, skySun: 0xff9d55,
    bg: 0xe4ab86, fog: 0xe4ab86, fogNear: 55, fogFar: 190,
    env: 0.65, exposure: 1.42, bloom: 0.34,
    fogTint: 0xf0cfae, warm: 0.13, vignette: 1.0, grain: 0.013, fill: 0.16, lamp: 1
  },
  {
    key: 'night', name: '夜晚', hour: 22,
    sunDir: [0.46, 0.76, 0.42],
    sun: 0x9fbae6, sunI: 0.65,
    hemiSky: 0x42548a, hemiGround: 0x1d2029, hemiI: 0.45,
    skyZenith: 0x0a1020, skyHorizon: 0x24344f, skyGround: 0x121b2a, skySun: 0xa8c0e0,
    bg: 0x141d2e, fog: 0x141d2e, fogNear: 40, fogFar: 150,
    env: 0.6, exposure: 1.26, bloom: 0.5,
    fogTint: 0x39445c, warm: -0.04, vignette: 1.06, grain: 0.012, fill: 0.1, lamp: 1
  }
];

export function periodByKey(key) {
  return PERIODS.find((item) => item.key === key) || null;
}

// 按小时找时段，方便以后直接喂一个时钟
export function periodByHour(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 8.5) return PERIODS[0];
  if (h >= 8.5 && h < 16.5) return PERIODS[1];
  if (h >= 16.5 && h < 19.5) return PERIODS[2];
  return PERIODS[3];
}
