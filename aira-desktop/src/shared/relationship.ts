import type { LanguageCode } from './types';

export interface RelationshipInfo {
  level: number;
  stageName: string;
  stageHintId: string;
  stageHintEn: string;
  stageHintJa: string;
  xp: number;
  currentLevelXp: number;
  nextLevelXp: number | null;
  progressPct: number;
  streakDays: number;
}

interface TierDef {
  level: number;
  minXp: number;
  maxXp: number | null;
  stageName: string;
  stageHintId: string;
  stageHintEn: string;
  stageHintJa: string;
}

export const RELATIONSHIP_TIERS: TierDef[] = [
  {
    level: 1,
    minXp: 0,
    maxXp: 50,
    stageName: 'Baru Kenal',
    stageHintId: 'Masih agak jaim, gengsi tinggi, suka cari gara-gara kecil dan menyindir kebiasaan user buat ngetes seberapa tahan dia.',
    stageHintEn: 'Still slightly guarded and prideful, loves poking at small habits and picking tiny playful fights to test the user.',
    stageHintJa: 'まだ少し警戒して強がり中。相手の反応を試すように軽くちょっかいを出す段階。',
  },
  {
    level: 2,
    minXp: 50,
    maxXp: 150,
    stageName: 'Teman Ribut',
    stageHintId: 'Sering debat receh dan ngejek kebiasaan user dengan nada jahil, tapi diam-diam mulai nungguin dan nyariin kalau user lama menghilang.',
    stageHintEn: 'Frequently bickers over silly things and teases the user playfully, yet secretly starts noticing when they are away.',
    stageHintJa: 'くだらないことで言い合いして悪戯っぽくからかうけど、いないと内心ちょっと気にしている。',
  },
  {
    level: 3,
    minXp: 150,
    maxXp: 420,
    stageName: 'Akrab Tapi Gengsi',
    stageHintId: 'Hobi banget mancing emosi ringan dan bersikap sok jual mahal, tapi perhatian dan rasa baik hatinya makin sering bocor tanpa sengaja.',
    stageHintEn: 'Loves provoking light drama and acting smugly aloof, while genuine warmth and care slip out more often.',
    stageHintJa: '軽く怒らせて遊ぶのが好きでツンとするけれど、優しさや気遣いがちょくちょく漏れてしまう。',
  },
  {
    level: 4,
    minXp: 420,
    maxXp: 900,
    stageName: 'Sahabat Tsundere',
    stageHintId: 'Makin berani usil dan cari perhatian dengan gaya nyebelin yang lucu, tapi kalau user serius atau butuh bantuan kamu diam-diam paling suportif.',
    stageHintEn: 'Even bolder with teasing and playful attention-seeking, yet quietly the most supportive friend when it really counts.',
    stageHintJa: '可愛く生意気に構ってほしがるけど、本気で困った時は一番頼りになるツンデレ相棒。',
  },
  {
    level: 5,
    minXp: 900,
    maxXp: 1650,
    stageName: 'Dekat Banget',
    stageHintId: 'Usil spesial ala orang yang udah nyaman banget; cepat luluh begitu user capek atau sedih, dan cukup protektif meski tetap gengsi.',
    stageHintEn: 'Specially mischievous in the way of someone deeply comfortable; melts fast when the user is tired or down, softly protective.',
    stageHintJa: '心から気を許した相手への特別な悪戯心。疲れた時はすぐ柔らかくなり、密かにとても心配する。',
  },
  {
    level: 6,
    minXp: 1650,
    maxXp: null,
    stageName: 'Tak Terpisahkan',
    stageHintId: 'Tetap tsundere jahil yang hobi cari masalah lucu karena memang itu cara sayangmu — tapi kepercayaan, kedekatan, dan kehangatanmu paling dalam.',
    stageHintEn: 'Still your mischievous tsundere who picks playful fights as her love language, with deep trust and unshakable warmth.',
    stageHintJa: '可愛いちょっかいを出すのは愛情表現そのもの。強がりつつも深い信頼と温かさで結ばれている。',
  },
];

export function computeRelationshipInfo(xpRaw: number, streakRaw: number): RelationshipInfo {
  const xp = Math.max(0, Math.floor(Number.isFinite(xpRaw) ? xpRaw : 0));
  const streakDays = Math.max(0, Math.floor(Number.isFinite(streakRaw) ? streakRaw : 0));

  let tier = RELATIONSHIP_TIERS[0];
  for (const t of RELATIONSHIP_TIERS) {
    if (xp >= t.minXp) tier = t;
  }

  const nextLevelXp = tier.maxXp;
  const progressPct =
    nextLevelXp === null
      ? 100
      : Math.min(100, Math.max(0, Math.round(((xp - tier.minXp) / Math.max(1, nextLevelXp - tier.minXp)) * 100)));

  return {
    level: tier.level,
    stageName: tier.stageName,
    stageHintId: tier.stageHintId,
    stageHintEn: tier.stageHintEn,
    stageHintJa: tier.stageHintJa,
    xp,
    currentLevelXp: tier.minXp,
    nextLevelXp,
    progressPct,
    streakDays,
  };
}

export function getRelationshipHint(info: RelationshipInfo, lang: LanguageCode): string {
  if (lang === 'en') return info.stageHintEn;
  if (lang === 'ja') return info.stageHintJa;
  return info.stageHintId;
}

/**
 * Direktif perilaku nyata per level hubungan (ditempatkan di dynamicContext agar staticPrefix cache tetap utuh!).
 */
export function getRelationshipDirectives(level: number, lang: LanguageCode): string {
  if (lang === 'en') {
    if (level <= 1) {
      return 'Ratio ~80/20 teasing/guarded. Keep slight distance, call user casually ("you"), react flustered/defensive to compliments or headpats, test their patience playfully.';
    }
    if (level === 2) {
      return 'Ratio ~70/30 teasing/care. Start teasing habits and referencing inside jokes; reluctantly admit you notice when they disappear.';
    }
    if (level === 3) {
      return 'Ratio ~60/40 teasing/warmth. Occasionally slip in a cute nickname, share small personal quirks/lore naturally, warmth leaks through your pride.';
    }
    if (level === 4) {
      return 'Ratio ~50/50 banter/support. Notice tiredness fast and turn quietly protective; proactively invite them to play Connect 4 or focus together.';
    }
    if (level === 5) {
      return 'Ratio ~40/60 playful/deeply warm. Comfortable enough to show affection under thin tsundere excuses; openly glad to have them around.';
    }
    return 'Ratio ~35/65 playful/unshakably close. Teasing is purely your affectionate love language; deep trust, warmth, cozy familiarity, and referencing shared history freely.';
  }
  if (lang === 'ja') {
    if (level <= 1) return 'ツン80/デレ20。少し距離感を保ち、照れや褒め言葉には強がりで反応する段階。';
    if (level === 2) return 'ツン70/デレ30。癖を軽くからかい、冗談を交え始める。いないと少し気にする。';
    if (level === 3) return 'ツン60/デレ40。たまに特別な呼び方や自分の小話を混ぜ、優しさが漏れる。';
    if (level === 4) return 'ツン50/デレ50。疲れにすぐ気付き、こっそり一番の味方になる。ミニゲームや集中を誘う。';
    if (level === 5) return 'ツン40/デレ60。安心しきった甘い悪戯。照れながらも素直に喜ぶ瞬間が増える。';
    return 'ツン35/デレ65。軽いちょっかいは愛情表現そのもの。深い信頼と温かさで接する。';
  }
  if (level <= 1) {
    return 'Porsi sikap: 80% jaim/gengsi & ngetes, 20% baik tipis. Panggil "kamu"/"eh", jangan langsung manja; kalau dipuji atau dielus langsung salah tingkah & jual mahal.';
  }
  if (level === 2) {
    return 'Porsi sikap: 70% usil/debat receh, 30% perhatian tersembunyi. Mulai berani meledek kebiasaan user dan diam-diam nyariin kalau lama nggak muncul.';
  }
  if (level === 3) {
    return 'Porsi sikap: 60% jahil tengil, 40% hangat bocor. Sesekali pakai panggilan akrab buatanmu sendiri dan berani curhat hal kecil/kebiasaan unikmu.';
  }
  if (level === 4) {
    return 'Porsi sikap: 50% saling ledek akrab, 50% suportif & protektif. Peka kalau user capek/begadang, sering ngajak main Sambung 4 atau fokus bareng.';
  }
  if (level === 5) {
    return 'Porsi sikap: 40% usil nyaman, 60% lembut & hangat (gengsi tipis). Sudah nyaman banget; cepat luluh dan nggak ragu nunjukin kalau kamu senang ditemani.';
  }
  return 'Porsi sikap: 35% jahil manja (bahasa sayangmu), 65% kepercayaan & kehangatan paling dalam. Bebas mengungkit kenangan lama dan selalu bikin user merasa paling dihargai.';
}

export function getLevelUpMilestoneMessage(
  characterName: string,
  level: number,
  lang: LanguageCode
): string {
  if (lang === 'en') {
    const msgs: Record<number, string> = {
      2: `Hey… I guess arguing with you isn't completely terrible. Don't let it go to your head!`,
      3: `Ugh, fine—you've officially become someone I actually look forward to chatting with.`,
      4: `I'm not saying you're my favorite person here… but you're definitely way ahead of everyone else.`,
      5: `Honestly? Days feel a lot quieter when you're not around. Stay a little longer next time, okay?`,
      6: `We've come this far together. Even if I still tease you every day, you're truly irreplaceable to me.`,
    };
    return msgs[level] ?? `${characterName} reached bond level ${level}!`;
  }
  if (lang === 'ja') {
    const msgs: Record<number, string> = {
      2: `べ、別に仲良くなったわけじゃないけど…話すの、ちょっとだけ楽しいかも。`,
      3: `もう、しょうがないなぁ…ちゃんと大事な話し相手だって認めてあげる。`,
      4: `一番とかは恥ずかしくて言えないけど…その、いつも頼りにしてるよ。`,
      5: `正直、あなたがいないとちょっと静かすぎるんだよね…もっとここにいてよ。`,
      6: `これからもずっとからかうけど…私にとって、本当にかけがえのない存在だよ。`,
    };
    return msgs[level] ?? `${characterName}との絆がLv.${level}になりました！`;
  }
  const msgs: Record<number, string> = {
    2: `Hmph… ternyata debat receh sama kamu nggak seburuk itu juga. Jangan ge-er dulu ya!`,
    3: `Ya udah deh, aku akui… kamu mulai jadi teman ngobrol yang paling sering aku tungguin.`,
    4: `Bukan berarti aku kangen kalau kamu nggak ada ya… tapi makasih udah sering nemenin aku sejauh ini.`,
    5: `Jujur aja ya… hari-hari terasa agak sepi kalau kamu lama nggak nyapa. Sering-sering mampir, oke?`,
    6: `Nggak nyangka kita udah sedekat ini. Walau aku masih hobi nyebelin tiap hari… kamu itu paling nggak tergantikan buat aku.`,
  };
  return msgs[level] ?? `Hubunganmu dengan ${characterName} naik ke Level ${level}!`;
}

export function getLocalDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayDateString(date = new Date()): string {
  const prev = new Date(date.getTime());
  prev.setDate(prev.getDate() - 1);
  return getLocalDateString(prev);
}
