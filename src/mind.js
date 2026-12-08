// 心事：一个人一整天心里揣着的那件事。
//
// 它不是任务，也不一定要解决。但一整天说什么话、走路快不快、站着的时候手放哪儿，
// 都从它派生出来——这就是"像人"里最便宜的一层：
// 台词不用写更多，只要让它们都绕着同一件事转，同一个人今天就变成"今天的这个人"。
//
// 另外带一个很便宜的见面记忆：第一次见 / 隔了几天 / 今天已经聊过，开口第一句不一样。

const SAVE_KEY = 'my-world-mind-v1';

const pick = (list) => (list && list.length ? list[Math.floor(Math.random() * list.length)] : null);

// 抽台词时避开刚说过的，免得两次对话一模一样
function pickFresh(list, used) {
  if (!list || !list.length) return null;
  const free = list.filter((line) => !used.has(line));
  return pick(free.length ? free : list);
}

// 心事库。who 为空表示谁都能抽到；pace 是这件事对走路快慢的影响。
const WORRIES = [
  {
    key: 'back', name: '腰不舒服', pace: 0.78, gesture: 'waist', carry: 0.55,
    who: ['zhou', 'lin', 'su'],
    greet: ['你来啦。慢点说话，我这腰不太敢使劲。'],
    now: ['干一会儿就得直起身来歇口气。', '这活儿现在只能弯一半，剩下靠手。'],
    worry: ['昨天搬东西闪了一下。年轻时不当回事，现在不行了。', '贴了膏药，热是热，管不太住。'],
    leave: ['我先慢慢挪回去，躺着比站着强。']
  },
  {
    key: 'sleepless', name: '没睡好', pace: 0.88, gesture: 'rub-eye', carry: 0.4, who: [],
    greet: ['嗯……早。我眼睛还睁不太开。'],
    now: ['脑子转得慢，刚还忘了自己要干嘛。', '这一杯我得慢慢来，怕手抖。'],
    worry: ['昨晚翻来覆去，楼上一直有动静。', '躺下就清醒，天亮了才困。'],
    leave: ['我先去灌杯浓的，不然撑不到晚上。']
  },
  {
    key: 'letter', name: '在等一封信', pace: 1.12, gesture: 'look-far', carry: 0.5,
    who: ['lin', 'zhou'],
    greet: ['哎，正好。你今天路过邮局没有？'],
    now: ['我这一天看了八回邮袋了。', '活儿是干完了，心不在这儿。'],
    worry: ['我妹妹说这个月给我写信，到现在没见着。', '也不知道是路上耽搁了，还是她根本没寄。'],
    leave: ['我再去邮局门口转一圈。']
  },
  {
    key: 'shoes', name: '想换双鞋', pace: 0.94, gesture: 'look-down', carry: 0.45,
    who: ['man', 'qing', 'rora'],
    greet: ['你来啦。你看我这鞋，是不是该换了？'],
    now: ['走路一瘸一拐的，脚后跟磨破了。', '今天尽量少走，能站就站着。'],
    worry: ['商场里那双我看了三次了，就是舍不得。', '这个月钱都花在别处了。'],
    leave: ['我先回去了，脚实在疼。']
  },
  {
    key: 'exam', name: '孩子要考试', pace: 1.06, gesture: null, carry: 0.35,
    who: ['lin', 'su'],
    greet: ['你来得巧，我正想找个人说说话。'],
    now: ['手上这点活儿，干完就想早点回去。', '今天心里装着别的事，别嫌我慢。'],
    worry: ['下周就考试了，他一点都不着急。', '我说两句就嫌我烦，我也没法子。'],
    leave: ['回去看看他有没有在看书。']
  },
  {
    key: 'money', name: '这个月钱紧', pace: 0.92, gesture: null, carry: 0.5, who: [],
    greet: ['唉，最近手头有点紧，你别见笑。'],
    now: ['能省一点是一点，今天灯都少开一盏。', '生意不好做，看着人来人往，掏钱的少。'],
    worry: ['房租水电一样不少，账我算了两遍。', '再这样下去，得想别的法子了。'],
    leave: ['我先回去把账本理一理。']
  },
  {
    key: 'cold', name: '有点着凉', pace: 0.86, gesture: 'hug-self', carry: 0.4, who: [],
    greet: ['别靠太近，我好像有点感冒。'],
    now: ['嗓子发紧，说话都费劲。', '手上凉，碰什么都一激灵。'],
    worry: ['昨晚窗户没关严，风一直灌进来。', '喝了姜汤也没压住。'],
    leave: ['我回家捂一捂，明天应该就好。']
  },
  {
    key: 'bread', name: '惦记刚出炉的面包', pace: 1.18, gesture: null, carry: 0.3, who: [],
    greet: ['你闻到了吗？面包房那边又出炉了。'],
    now: ['我这一路都在想那口热的。', '手上这点事赶紧弄完，好过去。'],
    worry: ['去晚了可颂就没了，昨天就没抢到。', '刚出炉那层皮，一咬是脆的。'],
    leave: ['我去看看还有没有剩的！']
  },
  {
    key: 'book', name: '想买那本书', pace: 1.1, gesture: null, carry: 0.4,
    who: ['man', 'qing'],
    greet: ['书店今天到新书了，你听说了吗？'],
    now: ['干活的时候老想着那本书的封面。', '我想着下班就过去。'],
    worry: ['就剩最后一本了，不知道还在不在。', '贵是贵了点，可我等了半年。'],
    leave: ['我去书店看看，万一还在。']
  },
  {
    key: 'quarrel', name: '跟人拌了嘴', pace: 1.04, gesture: null, carry: 0.4, who: [],
    greet: ['今天心情不太好，你别介意。'],
    now: ['说话可能冲一点，不是冲你。', '手上这活儿干得心不在焉。'],
    worry: ['早上跟人说了两句重话，现在越想越不对劲。', '明明是他的错，可我也没留情面。'],
    leave: ['我去找他把话说开，不然今晚睡不着。']
  },
  {
    key: 'cat', name: '巷口那只猫没来', pace: 0.96, gesture: 'look-far', carry: 0.35, who: [],
    greet: ['你今天看见巷口那只橘猫了吗？'],
    now: ['我留了点吃的在墙角，一直没动。', '路过两回了，都是空的。'],
    worry: ['它每天都来的，今天没来我有点担心。', '也许是找到更好的地方了吧。'],
    leave: ['我再去巷口看看。']
  },
  {
    key: 'recipe', name: '在试新的配方', pace: 1.0, gesture: null, carry: 0.3,
    who: ['qing', 'su'],
    greet: ['来得正好，帮我尝尝这个？'],
    now: ['我今天试了三回了，还差一点。', '手上都是面粉，就不跟你握手了。'],
    worry: ['糖少了一点，香气就出不来；多了又腻。', '差的那一点我说不上来是什么。'],
    leave: ['我再试最后一回。']
  },
  {
    key: 'friend', name: '想起一个老朋友', pace: 0.9, gesture: null, carry: 0.3, who: [],
    greet: ['你让我想起一个人。'],
    now: ['干着干着就走神了。', '这活儿他以前也干过，比我利索。'],
    worry: ['我们十年没联系了，也不知道他现在怎么样。', '有些话当时没说，现在也说不出口了。'],
    leave: ['我回去翻翻旧照片。']
  },
  {
    key: 'flowers', name: '院子里的花开了', pace: 1.08, gesture: null, carry: 0.3,
    who: ['zhou', 'rora', 'qing'],
    greet: ['今年的花开得比去年好，你看见没？'],
    now: ['我今天心情不错，干活都快。', '想让路过的人都抬头看一眼。'],
    worry: ['就开这么几天，过了就没了。', '我想着摘一把，又舍不得。'],
    leave: ['我再去看看那几棵。']
  },
  {
    key: 'legs', name: '走了一天腿酸', pace: 0.8, gesture: 'waist', carry: 0.2,
    who: ['lin', 'man'],
    greet: ['别让我站着说话，我腿快不是自己的了。'],
    now: ['今天我跑了小半个镇子。', '坐下就不想起来了。'],
    worry: ['鞋底都磨薄了，脚底板发烫。', '明天还得走，没办法。'],
    leave: ['我找个地方坐会儿。']
  },
  {
    key: 'miss', name: '有点想家', pace: 0.88, gesture: null, carry: 0.35,
    who: ['rora', 'man'],
    greet: ['今天有点安静，你陪我站一会儿吧。'],
    now: ['也没什么，就是提不起劲。', '手上做着，心里在别处。'],
    worry: ['想起家里的院子，还有我妈做的饭。', '这边挺好的，就是有时候会想。'],
    leave: ['我待一会儿就回去。']
  },
  {
    key: 'curious', name: '听说公园有新鲜事', pace: 1.16, gesture: 'look-far', carry: 0.25,
    who: ['man', 'qing', 'rora'],
    greet: ['你听说公园那事了吗？'],
    now: ['我这心都飞过去了，手上这点活儿真磨人。', '再干一会儿就去看看。'],
    worry: ['说是草丛里有东西，还会动。', '我胆子小，得拉个人一起去。'],
    leave: ['我去公园看看，回来讲给你听。']
  },
  {
    key: 'quiet', name: '今天不想说话', pace: 0.86, gesture: null, carry: 0.3, who: [],
    greet: ['来了啊。'],
    now: ['……没事，你忙你的。', '我就站在这儿看看街。'],
    worry: ['也不是什么大事。就是今天提不起劲。', '说不上来，过一天就好了。'],
    leave: ['我先坐会儿。']
  }
];

// 心事怎么才能了。分三种，对应三种能动性：
//   item   —— 拿得出东西（一个可颂、那本书、一双鞋）。给了就是给了。
//   coin   —— 借点钱，他自己去办（膏药、车钱）。你不替他办，你让他能办。
//   listen —— 没有东西可给，只能有人站在那儿听完。这个最难，也最像真的。
// 只能听的事，光聊不管用：第一次聊只是"说出来了"，还得陪他站一会儿才算过去。
const HELP = {
  back:      { kind: 'coin', amount: 12, label: '给他 12 币去买膏药', ask: '想去药房买贴膏，一算钱又算了。' },
  sleepless: { kind: 'item', goods: ['milk', 'latte'], label: '给他一盒热的', ask: '要是有口热的，今晚也许能睡着。' },
  letter:    { kind: 'listen', label: '陪他等一会儿信', ask: '你要是不忙……陪我站会儿？' },
  shoes:     { kind: 'item', goods: ['shoes'], label: '送他一双布鞋', ask: '商场里那双，我看了三回了。' },
  exam:      { kind: 'listen', label: '听他讲讲孩子', ask: '我这话憋了一天了，没人可说。' },
  money:     { kind: 'coin', amount: 30, label: '借他 30 币', ask: '能不能先挪我三十，月底还你。' },
  cold:      { kind: 'coin', amount: 8, label: '给他 8 币买姜', ask: '想熬碗姜汤，家里连姜都没有。' },
  bread:     { kind: 'item', goods: ['croissant', 'baguette', 'toast', 'cinnamon'], label: '给他带一个可颂', ask: '你要是路过面包房……' },
  book:      { kind: 'item', goods: ['novel', 'poetry', 'artbook', 'guide'], label: '把那本书买给他', ask: '就剩最后一本了，我怕明天就没了。' },
  quarrel:   { kind: 'listen', label: '听他讲讲那场嘴', ask: '我跟你说说，你别嫌烦。' },
  cat:       { kind: 'listen', label: '陪他去巷口看看', ask: '你陪我去巷口走一趟？我一个人不敢看。' },
  recipe:    { kind: 'listen', label: '帮他尝一口', ask: '就一口，你告诉我差在哪儿。' },
  friend:    { kind: 'listen', label: '听他说说那个人', ask: '这些话我搁了十年了。' },
  flowers:   { kind: 'listen', label: '陪他去看那几棵花', ask: '就开这几天，你陪我看看？' },
  legs:      { kind: 'coin', amount: 10, label: '给他 10 币坐车回家', ask: '走回去还得四十分钟，我这腿……' },
  miss:      { kind: 'listen', label: '陪他站一会儿', ask: '你别走，站一会儿就行。' },
  curious:   { kind: 'listen', label: '陪他去公园看一眼', ask: '我一个人不敢去，你陪我？' },
  quiet:     { kind: 'listen', label: '什么也不问，站他旁边', ask: '……你要是不忙。' }
};

// 第二天的回响。这不是奖励提示，是他真的记得——所以只在他第二天见到你时说一次。
const AFTER = {
  back:      ['膏药贴上了，今天腰能弯下去一点。', '你给的那点钱，我买了膏药，值。'],
  sleepless: ['昨晚热了那杯，睡得比前几天沉。'],
  letter:    ['昨天跟你说完，我心里踏实多了。'],
  shoes:     ['新鞋穿上了。走了两条街，脚后跟没疼。'],
  exam:      ['回去照你说的，先听他把话说完。他居然自己列了张表。'],
  money:     ['那 30 币我记着，月底还你。'],
  cold:      ['姜汤熬了，今天嗓子松快点。'],
  bread:     ['那个可颂我留着当晚饭了，皮还是脆的。'],
  book:      ['那本书我看了一晚上，看到眼睛疼。'],
  quarrel:   ['我去找他把话说开了，其实也没多大事。'],
  cat:       ['那只橘猫昨天傍晚回来了，瘦了点。'],
  recipe:    ['按你说的少放了半勺糖，成了。'],
  friend:    ['我翻出旧照片了，打算给他写封信。'],
  flowers:   ['花落了，不过我看够了。'],
  legs:      ['坐车回来的，今天腿没那么酸。'],
  miss:      ['昨天想了半天家里，今天反倒不难受了。'],
  curious:   ['公园那事我弄明白了，是只刺猬。'],
  quiet:     ['昨天谢谢你没多问。']
};

// 说出来之后的那一句。心事还在，但没那么压人了
const EASED = [
  '……说出来好受点。',
  '好，不想了，先干活。',
  '本来堵在心里，这会儿松了一些。',
  '你别担心我，说出来就好了。'
];

// 下雨的时候，谁都会先提一句天气——这是最不用动脑、也最像人的开场
const RAIN_LINES = [
  '这雨来得急，你带伞了没有？',
  '一下雨，这条街就没人了。',
  '雨点砸在棚子上，说话都得大声点。',
  '我鞋里全是水，走一步响一下。',
  '下雨天，做什么都慢半拍。'
];

const WORRY_BY_KEY = new Map(WORRIES.map((item) => [item.key, item]));

// 东西递过去那一刻他说的话。分三种付出，三套反应——给东西和给钱不是一回事
const THANKS = {
  item: ['这个我收下了。真的，谢谢。', '……你居然记着。', '那我就不推了，正等着这个。'],
  coin: ['哎，那我就不客气了。', '这钱我一定还上。', '你手头也紧，我知道的。'],
  listen: ['……好了，说出来就够了。', '谢谢你听我唠叨。', '行了，我不说了，你也累了吧。']
};
// 破绽一：正忙着的时候，人只"嗯"一声。这不是冷淡，是手上那件事没放下
const BUSY_LINES = ['嗯。', '等一下。', '我先把这个弄完。'];
const BUSY_TAILS = ['等一下啊。', '马上，这个弄完。', '你说，我听着呢。'];

// 破绽二：话说一半。人不是每次都能把话说完的，尤其说到难受的地方
const TRAIL_OFF = [
  '……算了，也没什么。',
  '……不说了。',
  '……哎，说这些干什么。',
  '……你别往心里去。'
];

// 帮过他几回之后，他会多说一句。不是情话，就是人不自觉地想把人留住
const WARM_LINES = [
  '你站这儿，我心里就踏实点。',
  '你忙你的，我就在旁边。',
  '等下要是没事，跟我走一段？',
  '你今天要是没别的事，多待一会儿也行。'
];

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

// 今天全镇已经用掉的心事。两个人同一天惦记同一件事，站在一起时就像复读。
let sharedDay = '';
let sharedTaken = new Set();
function sharedBook(day) {
  if (sharedDay !== day) {
    sharedDay = day;
    sharedTaken = new Set();
  }
  return sharedTaken;
}

function daysBetween(a, b) {
  if (!a || !b) return null;
  const parse = (key) => {
    const [y, m, d] = String(key).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1).getTime();
  };
  const diff = parse(b) - parse(a);
  if (!Number.isFinite(diff)) return null;
  return Math.round(diff / 86400000);
}

export function createMind({ id = 'fox', name = '', role = '', storageKey = SAVE_KEY } = {}) {
  const key = `${storageKey}.${id}`;

  let s = {
    day: '',
    worries: [],       // 今天心里揣着的（一般 1 件，偶尔 2 件）
    solved: [],        // 今天已经了掉的
    eased: [],         // 今天说出来了、但还没了掉的
    done: [],          // 这些天你帮他办成的事：{ key, day, told }
    warmth: 0,         // 他跟你熟到什么份上：帮过他几回，话就多几句
    lastTalkDay: '',
    talks: 0,
    met: false
  };

  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (raw) {
      s.day = raw.day || '';
      s.worries = Array.isArray(raw.worries) ? raw.worries.filter((w) => WORRY_BY_KEY.has(w)) : [];
      s.solved = Array.isArray(raw.solved) ? raw.solved.filter((w) => WORRY_BY_KEY.has(w)) : [];
      s.eased = Array.isArray(raw.eased) ? raw.eased.filter((w) => WORRY_BY_KEY.has(w)) : [];
      s.done = Array.isArray(raw.done)
        ? raw.done.filter((item) => item && WORRY_BY_KEY.has(item.key)).slice(-8)
        : [];
      s.warmth = Math.max(0, Math.min(100, Number(raw.warmth) || 0));
      s.lastTalkDay = raw.lastTalkDay || '';
      s.talks = Math.max(0, Math.round(raw.talks || 0));
      s.met = Boolean(raw.met);
    }
  } catch (error) { /* 存档坏了就当今天第一次醒来 */ }

  // 今天的存档：把已经揣着的心事登记到全镇的名册里，刷新页面也不会撞
  if (s.day && s.day === dayKey()) {
    const book = sharedBook(s.day);
    for (const w of s.worries) book.add(w);
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(s));
    } catch (error) { /* 隐私模式：这一次照样有心事 */ }
  }

  // 这个人能抽到哪些心事
  const pool = WORRIES.filter((item) => !item.who || !item.who.length || item.who.includes(id));

  // 每天清晨抽签。昨天没解决、又容易延续的，有一半概率接着揣着——
  // 这一条是"连续性"的来源：他今天还在为昨天那件事烦。
  function roll(today = dayKey(), { force = false } = {}) {
    if (s.day === today && !force) return state();
    const book = sharedBook(today);
    // 先把自己昨天占的位让出来（force 重抽时）
    if (s.day === today) for (const w of s.worries) book.delete(w);

    const carried = [];
    for (const old of s.worries) {
      const def = WORRY_BY_KEY.get(old);
      if (!def || book.has(old)) continue;
      if (Math.random() < (def.carry ?? 0.35)) carried.push(old);
    }
    const chosen = carried.slice(0, 1);
    // 少数时候会同时揣两件——人不是一次只烦一件事的
    const want = Math.random() < 0.28 ? 2 : 1;
    const free = pool.filter((item) => !chosen.includes(item.key) && !book.has(item.key));
    // 能选的真不多了（镇上人多的时候），就允许撞一次，总比没心事强
    const rest = free.length ? free : pool.filter((item) => !chosen.includes(item.key));
    while (chosen.length < want && rest.length) {
      const index = Math.floor(Math.random() * rest.length);
      chosen.push(rest.splice(index, 1)[0].key);
    }
    s.day = today;
    s.worries = chosen;
    s.solved = [];
    s.eased = [];
    for (const key of chosen) book.add(key);
    save();
    return state();
  }

  function current() {
    const key0 = s.worries[0];
    return key0 ? WORRY_BY_KEY.get(key0) : null;
  }

  // 走路快慢：心事会把人的步子拖下来，也会推快。
  // 揣着两件事的时候取"最拖后腿"的那件，不再往下叠打折，不然人就走不动了。
  // 说出来了的那件只拖一半——人还是沉，但没那么沉。
  function pace() {
    const list = s.worries.map((w) => WORRY_BY_KEY.get(w)).filter(Boolean);
    if (!list.length) return 1;
    const each = list.map((item) => {
      const raw = item.pace ?? 1;
      return s.eased.includes(item.key) ? raw + (1 - raw) * 0.55 : raw;
    });
    return Math.max(0.72, Math.min(1.22, Math.min(...each)));
  }

  function gesture() {
    const def = current();
    return def?.gesture || null;
  }

  // 开口第一句：跟"多久没见"有关。这是最便宜的记忆，不用建事件流水也能立刻有厚度。
  function greetPrefix(today = dayKey()) {
    if (!s.met) return '你是新搬来的吧？我是' + (name || '住这儿的') + '。';
    if (s.lastTalkDay === today) return '又见面了。';
    const gap = daysBetween(s.lastTalkDay, today);
    if (gap === null) return null;
    if (gap >= 4) return '好几天没见着你了。';
    if (gap >= 2) return '昨天没碰上你。';
    return null;
  }

  // 组装一段对话：招呼 → （昨天那件事）→ 此刻 → 心事 → 告别。
  // 最后一句一定落在"他要走了"上，因为对话结束他就要回到自己的事里去。
  function dialog({ baseLines = [], today = dayKey(), rain = false, memoryLines = [], busy = false, flaw = 0.18, blind = false } = {}) {
    const used = new Set();
    const out = [];
    // blind：这个人听不见某些事（rora 看不见弹幕和礼物）。台词层面也过一道筛子，
    // 免得哪天记忆或心事里漏了一句出来，她就开始聊她根本不可能知道的事
    const blocked = blind ? /直播|弹幕|礼物|打赏|分成/ : null;
    const push = (line) => {
      if (!line || out.includes(line)) return;
      if (blocked && blocked.test(line)) return;
      out.push(line);
      used.add(line);
    };

    // 正忙着：只"嗯"一声。忙的时候还能长篇大论的人，是没在忙
    if (busy) {
      push(pick(BUSY_LINES));
      push(pick(BUSY_TAILS));
      return out;
    }

    push(greetPrefix(today));
    // 昨天你帮他办成的那件事，他今天会主动提一句——只提一次
    push(takeRecall(today));
    // 记忆流水：你上次买了什么、上回你走开了。这比重说一遍天气要亲
    for (const line of memoryLines) push(line);
    const def = current();
    if (def) {
      push(pickFresh(def.greet, used));
      // 此刻在干什么：雨天先抱怨一句天气（这就是"此刻"），平时再说手上的活
      push((rain && pick(RAIN_LINES)) || pickFresh(def.now, used) || pickFresh(baseLines, used));
      // 说出来过的换一句轻的；还压着的那句照旧
      push(s.eased.includes(def.key) ? pickFresh(EASED, used) : pickFresh(def.worry, used));
      push(pickFresh(def.leave, used));
      // 熟到一定程度，他会多说一句留人的话
      if (s.warmth >= 55) push(pick(WARM_LINES));
      // 心事只写了两句的，用时段台词补满——别让人只会说一件事
      for (const line of baseLines) {
        if (out.length >= 6) break;
        push(line);
      }
    } else {
      // 没心事的一天：聊什么全看此刻——天气、手上的活
      if (rain) push(pick(RAIN_LINES));
      for (const line of baseLines) push(line);
    }
    if (!out.length) push('……');
    // 破绽三：话说一半。最后一句咽回去，换一句更短的——人说到要紧处常常就没声了
    if (out.length >= 3 && Math.random() < flaw) {
      out.splice(out.length - 1, 1);
      const tail = pick(TRAIL_OFF);
      if (tail && !out.includes(tail)) out.push(tail);
    }
    // 最多六句：再多就不是聊天，是让人点鼠标
    return out.slice(0, 6);
  }

  // 聊天记账：见过、聊过、哪天聊的
  function noteTalk(today = dayKey()) {
    s.met = true;
    s.talks += 1;
    s.lastTalkDay = today;
    if (!s.day) s.day = today;
    save();
    return state();
  }

  // 心事了了：买了那双鞋、信终于到了、有人听他把话说完。
  // 记一笔 done，明年今日他还记得是谁帮的
  function resolve(worryKey = null, today = dayKey(), { warmth = 18 } = {}) {
    const target = worryKey || s.worries[0];
    if (!target || !WORRY_BY_KEY.has(target)) return { ok: false, reason: 'no-worry' };
    s.worries = s.worries.filter((w) => w !== target);
    s.eased = s.eased.filter((w) => w !== target);
    if (!s.solved.includes(target)) s.solved.push(target);
    s.done = s.done.filter((item) => item.key !== target);
    s.done.push({ key: target, day: today, told: false });
    if (s.done.length > 8) s.done = s.done.slice(-8);
    s.warmth = Math.min(100, s.warmth + warmth);
    if (sharedDay === today) sharedBook(today).delete(target);
    save();
    const def = WORRY_BY_KEY.get(target);
    const kind = HELP[target]?.kind || 'listen';
    return {
      ok: true,
      key: target,
      name: def.name,
      kind,
      thanks: pick(THANKS[kind] || THANKS.listen),
      after: pick(AFTER[target] || []),
      state: state()
    };
  }

  // 说出来了，但还没了：心事还在，只是轻了一些
  function ease(worryKey = null, today = dayKey()) {
    const target = worryKey || s.worries[0];
    if (!target || !s.worries.includes(target)) return { ok: false, reason: 'no-worry' };
    if (s.eased.includes(target)) return { ok: true, key: target, already: true, state: state() };
    s.eased.push(target);
    s.warmth = Math.min(100, s.warmth + 3);
    save();
    return { ok: true, key: target, name: WORRY_BY_KEY.get(target).name, already: false, state: state() };
  }

  // 这件心事能怎么帮：告诉外面要什么东西、多少钱，或者只要一段安静
  function help() {
    const key0 = s.worries[0];
    if (!key0) return null;
    const plan = HELP[key0];
    if (!plan) return null;
    const def = WORRY_BY_KEY.get(key0);
    return {
      key: key0,
      name: def.name,
      kind: plan.kind,
      goods: plan.goods || null,
      amount: plan.amount || 0,
      label: plan.label,
      ask: plan.ask || ''
    };
  }

  // 昨天（或前几天）你帮他办的事：第二天见面说一次，说完就不再提
  function takeRecall(today = dayKey()) {
    const hit = s.done.find((item) => item.day !== today && !item.told);
    if (!hit) return null;
    hit.told = true;
    save();
    return pick(AFTER[hit.key] || []);
  }

  function state() {
    const list = s.worries.map((w) => WORRY_BY_KEY.get(w)).filter(Boolean);
    const def = list[0] || null;
    const plan = def ? HELP[def.key] : null;
    return {
      day: s.day,
      worries: list.map((item) => ({ key: item.key, name: item.name })),
      worry: def ? { key: def.key, name: def.name, gesture: def.gesture } : null,
      pace: +pace().toFixed(2),
      gesture: gesture(),
      // 今天说出来了的那几件：外面不用管，但自检要看得到
      eased: s.eased.slice(),
      // 你帮过他什么、帮到什么份上
      warmth: Math.round(s.warmth),
      solves: s.done.map((item) => item.key),
      help: plan ? { key: def.key, kind: plan.kind, label: plan.label } : null,
      talks: s.talks,
      met: s.met,
      lastTalkDay: s.lastTalkDay,
      // 隔了几天没见：外面可以拿它决定"要不要主动打招呼"
      daysSinceTalk: daysBetween(s.lastTalkDay, dayKey())
    };
  }

  // 第一次用：立刻抽今天的
  if (!s.day) roll();

  return {
    id,
    name,
    role,
    roll,
    dialog,
    noteTalk,
    resolve,
    ease,
    help,
    takeRecall,
    current,
    pace,
    gesture,
    state,
    save,
    get raw() { return s; }
  };
}

// 给自检和调参用
export const WORRY_COUNT = WORRIES.length;
export function listWorries() {
  return WORRIES.map((item) => ({
    key: item.key,
    name: item.name,
    pace: item.pace ?? 1,
    who: item.who || [],
    helpKind: HELP[item.key]?.kind || 'listen',
    helpLabel: HELP[item.key]?.label || '',
    hasAfter: Boolean(AFTER[item.key]?.length)
  }));
}
