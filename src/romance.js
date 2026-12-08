// 恋爱事件层：关系不靠数值自动升级，靠邀约、约会、失约、修复、告白这些事件推进。
// 数值只做门槛；事件负责“发生了什么、她怎么记住”。
import { patchWorldState } from './world-state.js';

function realDay() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

const STAGE_NAME = {
  stranger: '点头之交',
  friend: '熟络',
  close: '亲近',
  lover: '恋人'
};

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function num(v, fallback = 0) { return Number.isFinite(Number(v)) ? Number(v) : fallback; }

export function createRomance({ relationship, companion, player, onToast = () => {}, onMemory = null, enabled = true, dayProvider = null } = {}) {
  const DAY = () => (typeof dayProvider === 'function' ? dayProvider() : realDay());
  const state = {
    stage: 'stranger',
    committed: false,
    confessCooldown: 0,
    inviteCooldown: 0,
    lastInviteDay: '',
    dates: 0,
    missedDates: 0,
    trust: 0,
    tension: 0,
    pendingConflict: false,
    activeDate: null,
    lastEvent: null,
    history: []
  };

  let dirty = false;
  let saveTimer = 0;
  let lastCompanionDating = false;
  // 约会期间"真的走远"要持续多久才算失约；冲突没人来道歉时多久自己翻篇。
  // 这两个计时器专治"自动模式下永远等不到玩家点按钮"造成的卡死。
  let awaySince = 0;
  let conflictAge = 0;

  function note(type, payload = {}) {
    try { onMemory?.(type, payload); } catch { /* 记忆不影响事件 */ }
  }

  function record(type, detail = '') {
    state.history.push({ type, detail, day: DAY(), at: Date.now() });
    if (state.history.length > 40) state.history.shift();
    state.lastEvent = type;
  }

  // 关系层是唯一真相：romance 不再自己存一份 committed。
  // 以前两边各存一个，存档里能出现"关系层已恋人、恋爱层没告白"（或反过来），
  // 结果爱心、告白按钮、等级显示各自说一套话。
  function isCommitted() {
    try { return Boolean(relationship.state().committed); } catch { return Boolean(state.committed); }
  }

  function syncStage() {
    const r = relationship.state();
    const committedNow = Boolean(r.committed);
    const next = committedNow ? 'lover' : (['stranger', 'friend', 'close'].includes(r.level) ? r.level : 'close');
    if (state.committed !== committedNow) state.committed = committedNow;
    if (next !== state.stage) {
      state.stage = next;
      record('stage', next);
    }
  }

  function snapshot() {
    return {
      ...state,
      activeDate: state.activeDate ? { ...state.activeDate } : null,
      history: state.history.slice(-40)
    };
  }

  function save(force = false) {
    dirty = true;
    if (force) {
      saveTimer = 0;
      patchWorldState({ romance: snapshot() });
      dirty = false;
      return;
    }
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      if (!dirty) return;
      dirty = false;
      patchWorldState({ romance: snapshot() });
    }, 300);
    saveTimer.unref?.();
  }

  function hydrate(raw) {
    if (!raw || typeof raw !== 'object') return snapshot();
    state.stage = ['stranger', 'friend', 'close', 'lover'].includes(raw.stage) ? raw.stage : state.stage;
    state.committed = Boolean(raw.committed);
    // 旧存档里两份真相可能不一致：以"任一为真就是恋人"为准，然后写回关系层。
    // 关系层是唯一真相，恋爱层只读它，不再各存一个。
    if (state.committed && !isCommitted()) {
      try { relationship.setCommitted?.(true); } catch {}
    }
    state.committed = isCommitted();
    state.confessCooldown = num(raw.confessCooldown);
    state.inviteCooldown = num(raw.inviteCooldown);
    state.lastInviteDay = String(raw.lastInviteDay || '');
    state.dates = Math.max(0, Math.floor(num(raw.dates)));
    state.missedDates = Math.max(0, Math.floor(num(raw.missedDates)));
    state.trust = clamp(num(raw.trust), -100, 100);
    state.tension = clamp(num(raw.tension), 0, 100);
    state.pendingConflict = Boolean(raw.pendingConflict);
    state.activeDate = raw.activeDate && typeof raw.activeDate === 'object' ? { ...raw.activeDate } : null;
    state.lastEvent = raw.lastEvent || null;
    state.history = Array.isArray(raw.history) ? raw.history.slice(-40) : [];
    return snapshot();
  }

  function stateView() {
    syncStage();
    return {
      stage: state.stage,
      stageName: STAGE_NAME[state.stage],
      committed: isCommitted(),
      dates: state.dates,
      missedDates: state.missedDates,
      trust: state.trust,
      tension: state.tension,
      pendingConflict: state.pendingConflict,
      activeDate: state.activeDate,
      lastEvent: state.lastEvent,
      history: state.history.slice(-10)
    };
  }

  function canInvite() {
    if (isCommitted() || state.activeDate || state.pendingConflict) return false;
    if (!relationship.canDate()) return false;
    if (state.lastInviteDay === DAY()) return false;
    if (state.inviteCooldown > 0) return false;
    const mom = companion?.userData?.lifeApi;
    if (!mom || mom.state.dating || mom.state.asleep || mom.sleeping) return false;
    return true;
  }

  function invite() {
    syncStage();
    return {
      kind: 'invite',
      lines: [
        '今天关店早。',
        '你要是没事，陪我走一段？'
      ],
      choices: [
        {
          label: '好，走走',
          onSelect: () => acceptInvite('walk')
        },
        {
          label: '今天不太方便',
          onSelect: () => declineInvite()
        }
      ]
    };
  }

  function acceptInvite(kind = 'walk') {
    state.lastInviteDay = DAY();
    state.inviteCooldown = 0;
    state.activeDate = { kind, step: 0, startedDay: DAY(), startedAt: Date.now(), follow: true };
    state.trust = clamp(state.trust + 1, -100, 100);
    record('date-start', kind);
    try { companion?.userData?.lifeApi?.inviteToPlayer?.(player.position.x, player.position.z); } catch {}
    note('promise', { what: `${kind}的约` });
    try { relationship.flush?.(); } catch {}
    onToast('和 rora 走一段');
    save(true);
  }

  function declineInvite() {
    state.lastInviteDay = DAY();
    state.inviteCooldown = 6 * 60;
    record('decline', 'invite');
    onToast('她说：没事，下次。');
    save(true);
  }

  function dateStep() {
    const d = state.activeDate;
    if (!d) return null;
    if (d.step === 0) {
      d.step = 1;
      save();
      return {
        kind: 'date',
        lines: [
          '街上的风比店里舒服。',
          '你最近，有没有什么没跟我说的事？'
        ],
        choices: [
          { label: '说说你吧，我听着', onSelect: () => chooseDateTone('listen') },
          { label: '其实我最近有点累', onSelect: () => chooseDateTone('honest') },
          { label: '什么都不说，走一会儿', onSelect: () => chooseDateTone('quiet') }
        ]
      };
    }
    if (d.step === 1) {
      d.step = 2;
      save();
      return {
        kind: 'date',
        lines: [
          '前面就是影院。',
          '要进去坐一会儿，还是再走一段？'
        ],
        choices: [
          { label: '进去坐一会儿', onSelect: () => chooseDatePlace('cinema') },
          { label: '再走一段', onSelect: () => chooseDatePlace('walk') }
        ]
      };
    }
    return {
      kind: 'date',
      lines: [
        '今天这样，挺好的。',
        '下次……你还会来吗？'
      ],
      choices: [
        { label: '会。下次我约你', onSelect: () => completeDate('promise') },
        { label: '今天先到这儿吧', onSelect: () => completeDate('quiet') }
      ]
    };
  }

  function chooseDateTone(tone) {
    if (!state.activeDate) return;
    state.activeDate.tone = tone;
    state.trust = clamp(state.trust + (tone === 'quiet' ? 0 : 1), -100, 100);
    record('date-talk', tone);
    save();
  }

  function chooseDatePlace(place) {
    if (!state.activeDate) return;
    state.activeDate.place = place;
    state.trust = clamp(state.trust + (place === 'cinema' ? 2 : 1), -100, 100);
    record('date-place', place);
    save();
  }

  function completeDate(tone = 'quiet') {
    if (!state.activeDate) return;
    const kind = state.activeDate.kind || 'walk';
    state.activeDate = null;
    state.dates += 1;
    state.trust = clamp(state.trust + 2, -100, 100);
    state.tension = Math.max(0, state.tension - 4);
    relationship.add(6, 'date');
    relationship.flush();
    relationship.noteMoment();
    note('date', { what: `${kind}${tone === 'promise' ? '，约了下一次' : ''}` });
    record('date-complete', `${kind}/${tone}`);
    onToast('这次相处，她记住了');
    save(true);
  }

  function missDate(reason = 'left') {
    if (!state.activeDate || state.pendingConflict) return false;
    state.activeDate = null;
    state.missedDates += 1;
    state.tension = clamp(state.tension + 22, 0, 100);
    state.trust = clamp(state.trust - 4, -100, 100);
    state.pendingConflict = true;
    note('missed', { what: '那次约' });
    record('date-missed', reason);
    onToast('她等了一会儿，先走了');
    save(true);
    return true;
  }

  // 这次约会就这么散了：不罚、不记失约，只是没成。
  // 专门防止 activeDate 永久挂住，把 canInvite() 一直锁死（自动模式下没人点选项就会这样）。
  function fadeDate() {
    if (!state.activeDate) return false;
    state.activeDate = null;
    record('date-faded', 'too-long');
    save();
    return true;
  }

  function conflictTalk() {
    return {
      kind: 'conflict',
      lines: [
        '那天你没来。',
        '我不是非要你解释。'
      ],
      choices: [
        { label: '对不起，是我走开了', onSelect: () => resolveConflict('apology') },
        { label: '临时有事，不是故意', onSelect: () => resolveConflict('reason') },
        { label: '我现在不想解释', onSelect: () => resolveConflict('silence') }
      ]
    };
  }

  function resolveConflict(kind) {
    state.pendingConflict = false;
    if (kind === 'apology') {
      state.tension = Math.max(0, state.tension - 18);
      state.trust = clamp(state.trust + 3, -100, 100);
      relationship.add(2, 'repair');
      relationship.flush();
      onToast('她没有说原谅，但脚步慢了一点');
    } else if (kind === 'reason') {
      state.tension = Math.max(0, state.tension - 10);
      state.trust = clamp(state.trust + 1, -100, 100);
      onToast('她听完，只说了句“知道了”');
    } else {
      state.tension = clamp(state.tension + 8, 0, 100);
      onToast('她把话咽回去了');
    }
    note('repair', { what: kind });
    record('conflict-resolved', kind);
    save(true);
  }

  function canConfess() {
    if (isCommitted() || state.pendingConflict) return false;
    // 上次说"我还没想好"之后要真的缓一缓：冷却字段一直在减，却从来没被读过，
    // 于是她可以隔几分钟又问一次"你对我，是认真的吗"。
    if (state.confessCooldown > 0) return false;
    const r = relationship.state();
    return r.affinity >= 72 && r.moments >= 3;
  }

  function confessTalk() {
    return {
      kind: 'confession',
      lines: [
        '我有件事想问你。',
        '你对我，是认真的吗？'
      ],
      choices: [
        { label: '是。我想和你在一起', onSelect: () => commit() },
        { label: '我还没想好', onSelect: () => deferConfession() }
      ]
    };
  }

  function commit() {
    state.committed = true;
    state.stage = 'lover';
    state.trust = clamp(state.trust + 8, -100, 100);
    state.tension = Math.max(0, state.tension - 10);
    relationship.add(8, 'confession');
    relationship.setCommitted?.(true);
    relationship.flush();
    note('confession', { what: '确认关系' });
    record('confession', 'accepted');
    onToast('你们确认了关系');
    save(true);
  }

  function deferConfession() {
    state.confessCooldown = 24 * 60;
    record('confession', 'deferred');
    onToast('她说：好，我不逼你。');
    save(true);
  }

  function talk() {
    if (!enabled) return null;
    syncStage();
    if (state.pendingConflict) return conflictTalk();
    if (state.activeDate) return dateStep();
    if (canConfess()) return confessTalk();
    if (canInvite()) return invite();
    return null;
  }

  function tick(dt, { distance = null, currentScene = 'street' } = {}) {
    if (!enabled) return;
    state.inviteCooldown = Math.max(0, state.inviteCooldown - dt);
    state.confessCooldown = Math.max(0, state.confessCooldown - dt);
    syncStage();
    const mom = companion?.userData?.lifeApi;

    // 约会进行中：不再因为"一起进了趟店 / 换了个场景"就立刻判她走掉。
    // 真约会本来就会一起进影院、找座位、买点吃的。只有真的走远（>20）持续 12 秒，
    // 或者这事挂太久（8 分钟）没人往下推进，才收场。
    // 旧写法 currentScene !== 'street' 直接失约：导演页每 2 秒安排一次行程，
    // 一进店就中招，于是"约会→立刻失约→冲突→再约会"无限循环。
    if (state.activeDate) {
      // 她那边"陪一会儿"的计时先到、自己走回日程：这是她先散的，不该记成 Fox 失约。
      // 以前两套 dating 不同步，她走掉 12 秒后系统判"他没来"，她会拿一件没发生的事怪他。
      const momDating = Boolean(mom?.state?.dating);
      if (lastCompanionDating && !momDating) {
        awaySince = 0;
        fadeDate();
      } else {
        const age = Date.now() - (state.activeDate.startedAt || Date.now());
        if (distance !== null && distance > 20) awaySince += dt; else awaySince = 0;
        if (awaySince > 12) {
          awaySince = 0;
          missDate('walked-away');
        } else if (age > 8 * 60 * 1000) {
          awaySince = 0;
          fadeDate();
        }
      }
    } else {
      awaySince = 0;
    }

    // 冲突不能永远挂着：没人来道歉时，她自己也会慢慢消化。
    // 约两分钟把火气降下来然后翻篇——否则 canInvite() 会被 pendingConflict 永久锁死。
    if (state.pendingConflict) {
      conflictAge += dt;
      state.tension = Math.max(0, state.tension - 0.08 * dt);
      if (conflictAge > 120) {
        conflictAge = 0;
        state.pendingConflict = false;
        record('conflict-faded', 'self');
        save();
      }
    } else {
      conflictAge = 0;
    }

    lastCompanionDating = Boolean(mom?.state?.dating);
  }

  function reset() {
    try { relationship.setCommitted?.(false); } catch {}
    state.stage = 'stranger'; state.committed = false; state.confessCooldown = 0;
    state.inviteCooldown = 0; state.lastInviteDay = ''; state.dates = 0; state.missedDates = 0;
    state.trust = 0; state.tension = 0; state.pendingConflict = false; state.activeDate = null;
    state.lastEvent = null; state.history = [];
    awaySince = 0; conflictAge = 0;
    save(true);
  }

  return { state: stateView, snapshot, hydrate, tick, talk, canInvite, canConfess, missDate, fadeDate, commit, reset, record };
}
