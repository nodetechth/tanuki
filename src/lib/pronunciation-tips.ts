export type PronunciationTip = {
  commonMistakes: string[];
  id: string;
  imageKey: string;
  mouthPosition: string;
  practiceExamples: string[];
  shortDescription: string;
  title: string;
};

export const pronunciationTips = [
  {
    commonMistakes: [
      "舌先を上あごにつけてしまい、日本語のラ行や l に近く聞こえる",
      "口を大きく開けすぎて、母音が強く混ざる",
      "語尾の r を弱くしすぎて、単語の最後が消えたように聞こえる",
    ],
    id: "r-sound",
    imageKey: "r-sound",
    mouthPosition:
      "舌先を上あごにつけず、舌全体を少し奥へ引く。口は軽く丸め、のどの奥から音を出すつもりで試す。",
    practiceExamples: ["right", "review", "project", "turn around", "The report is ready."],
    shortDescription:
      "r は舌先をどこにもつけない音です。舌を少し奥へ引くと、日本語のラ行や l との違いが出やすくなります。",
    title: "r の音",
  },
  {
    commonMistakes: [
      "舌先が上あごにつかず、r のように聞こえる",
      "日本語のラ行のように一瞬だけ弾いてしまう",
      "語尾の l を発音せず、母音だけで終わる",
    ],
    id: "l-sound",
    imageKey: "l-sound",
    mouthPosition:
      "舌先を上の前歯のすぐ後ろに軽くつける。舌先を置いたまま、声を前に出すイメージで発音する。",
    practiceExamples: ["light", "listen", "clear", "final call", "I will call later."],
    shortDescription:
      "l は舌先を前に置く音です。r と違って、舌先が上の前歯の後ろに軽く触れるのが目印です。",
    title: "l の音",
  },
  {
    commonMistakes: [
      "s や z に近くなり、think が sink のように聞こえる",
      "舌を強く噛みすぎて、音が止まる",
      "恥ずかしさから舌を出さず、日本語のサ行に寄る",
    ],
    id: "th-sound",
    imageKey: "th-sound",
    mouthPosition:
      "舌先を上下の歯の間に軽く近づける。強く噛まず、舌と歯のすき間から息を細く出す。",
    practiceExamples: ["think", "three", "this", "with them", "I think this works."],
    shortDescription:
      "th は舌と歯のすき間から息を出す音です。強く噛むより、軽く触れるくらいの意識が自然です。",
    title: "th の音",
  },
  {
    commonMistakes: [
      "v が b になり、very が berry のように聞こえる",
      "下唇を使わず、口を閉じて破裂音にしてしまう",
      "v の息が短く、音の違いが出にくい",
    ],
    id: "v-b-difference",
    imageKey: "v-b-difference",
    mouthPosition:
      "v は上の歯を下唇に軽く当て、息をこすらせる。b は上下の唇を閉じてから、短く開いて出す。",
    practiceExamples: ["very / berry", "vest / best", "vote / boat", "available", "The value is visible."],
    shortDescription:
      "v は唇を閉じない摩擦の音、b は唇を閉じてから出す破裂の音です。下唇と上の歯を使えると区別しやすくなります。",
    title: "v と b の違い",
  },
  {
    commonMistakes: [
      "f が h になり、food が hood のように聞こえる",
      "下唇に歯を当てず、息だけで発音する",
      "f の息を強く出しすぎて、文全体のリズムが崩れる",
    ],
    id: "f-h-difference",
    imageKey: "f-h-difference",
    mouthPosition:
      "f は上の歯を下唇に軽く当て、細い息を出す。h は唇や歯を当てず、軽く息を吐く。",
    practiceExamples: ["fan / hand", "food / hood", "feel / heel", "coffee", "I found the file."],
    shortDescription:
      "f は下唇と上の歯で作る音、h は息をそのまま出す音です。歯が下唇に軽く触れるかを確認します。",
    title: "f と h の違い",
  },
  {
    commonMistakes: [
      "語尾に余分な母音を足して、cat が catto のように聞こえる",
      "t と d を強く言いすぎて、文末だけ不自然に目立つ",
      "語尾を完全に落として、単語の形が伝わりにくくなる",
    ],
    id: "final-t-d",
    imageKey: "final-t-d",
    mouthPosition:
      "舌先を上の前歯の後ろに軽く置き、短く止める。語尾では大きく破裂させず、音を小さく閉じる意識で発音する。",
    practiceExamples: ["right", "need", "project", "good point", "I finished it."],
    shortDescription:
      "語尾の t / d は、強く言い切るより短く閉じると自然です。母音を足さず、単語の最後を小さく残します。",
    title: "語尾の t / d",
  },
  {
    commonMistakes: [
      "語尾に母音を足して、work が worku のように聞こえる",
      "k と g の違いが弱く、語尾が曖昧になる",
      "息を出しすぎて、語尾だけ強く聞こえる",
    ],
    id: "final-k-g",
    imageKey: "final-k-g",
    mouthPosition:
      "舌の奥を上あごの奥に近づけ、短く閉じる。k は息を軽く出し、g は声を少し残すイメージで発音する。",
    practiceExamples: ["work", "back", "bag", "big change", "Let's check the log."],
    shortDescription:
      "語尾の k / g は舌の奥で作る音です。日本語のように母音を足さず、短く止めると英語らしく聞こえます。",
    title: "語尾の k / g",
  },
  {
    commonMistakes: [
      "子音の間に母音を入れて、plan が puran のように聞こえる",
      "最初の子音だけが弱くなり、単語の印象が変わる",
      "ゆっくり読もうとして、かえって音が分断される",
    ],
    id: "consonant-clusters",
    imageKey: "consonant-clusters",
    mouthPosition:
      "子音を1つずつ別の音にせず、口の形を次の子音へすばやく移す。母音を入れず、短いかたまりとして読む。",
    practiceExamples: ["plan", "clear", "strong", "next step", "Please explain the project."],
    shortDescription:
      "子音が続くところは、日本語の母音を入れないのが大切です。短いかたまりとして読むと自然になります。",
    title: "子音の連結",
  },
  {
    commonMistakes: [
      "すべての単語を同じ強さで読み、英語のリズムが平らになる",
      "前置詞や冠詞を強く読みすぎて、重要語が目立たない",
      "弱く読む音を落としすぎて、文の意味が伝わりにくい",
    ],
    id: "weak-forms",
    imageKey: "weak-forms",
    mouthPosition:
      "重要でない機能語は、口を大きく動かしすぎず短く読む。内容語を少し長く、弱い語を軽く添える。",
    practiceExamples: ["a cup of tea", "going to", "I can do it.", "The team is ready.", "Thanks for your help."],
    shortDescription:
      "英語では、すべての単語を同じ強さで読みません。大事な単語を目立たせ、短い語は軽く読むとリズムが整います。",
    title: "弱く読む音",
  },
  {
    commonMistakes: [
      "文を最後まで一息で読み、聞き手が意味を追いにくい",
      "区切る場所が多すぎて、文が細切れに聞こえる",
      "意味のまとまりではなく、単語ごとに止まってしまう",
    ],
    id: "thought-groups",
    imageKey: "thought-groups",
    mouthPosition:
      "意味のまとまりごとに短く区切る。区切りでは完全に止めすぎず、軽く息を置いて次のまとまりへ進む。",
    practiceExamples: [
      "After the meeting, / I sent the report.",
      "If you have time, / please review this.",
      "The team / decided to pivot.",
    ],
    shortDescription:
      "文は単語ごとではなく、意味のまとまりごとに区切ると聞き取りやすくなります。長い文ほど効果があります。",
    title: "文の区切り",
  },
  {
    commonMistakes: [
      "文末まで平らに読み、感情や意図が伝わりにくい",
      "疑問文でも語尾が下がりすぎて、確認に聞こえない",
      "強調したい語ではなく、毎回同じ場所を強く読む",
    ],
    id: "intonation",
    imageKey: "intonation",
    mouthPosition:
      "強調したい単語で少し高く、文末で自然に下げる。確認や軽い質問では、文末を少し上げることも試す。",
    practiceExamples: ["Really?", "I agree with you.", "Could you check this?", "That's a good point."],
    shortDescription:
      "イントネーションは、文の意味や気持ちを伝えるための音の上下です。大事な語を少し目立たせると自然になります。",
    title: "イントネーション",
  },
  {
    commonMistakes: [
      "日本語のように母音をはっきり伸ばし、英語のリズムが重くなる",
      "短い母音まで長くなり、別の単語に聞こえることがある",
      "母音を伸ばす分、子音が弱くなる",
    ],
    id: "short-vowels",
    imageKey: "short-vowels",
    mouthPosition:
      "短い母音は口を必要以上に大きく開けず、すぐ次の子音へ進む。母音よりも最後の子音を残す意識で読む。",
    practiceExamples: ["ship / sheep", "bit / beat", "sit", "quick fix", "This is a simple task."],
    shortDescription:
      "英語には短く切る母音があります。母音を伸ばしすぎないことで、単語の区別と文のテンポが整います。",
    title: "母音を伸ばしすぎない",
  },
  {
    commonMistakes: [
      "曖昧にするべき音をはっきり読みすぎて、リズムが硬くなる",
      "すべての母音を日本語のアイウエオに寄せてしまう",
      "弱い音を完全に消して、単語がつながりにくくなる",
    ],
    id: "schwa",
    imageKey: "schwa",
    mouthPosition:
      "口の力を抜き、短く軽い『ア』に近い音を出す。はっきり言いすぎず、次の音へすぐ移る。",
    practiceExamples: ["about", "support", "problem", "a meeting", "I have a question."],
    shortDescription:
      "シュワ /ə/ は、英語でとても多い弱い母音です。力を抜いた短い音にすると、英語のリズムに近づきます。",
    title: "シュワ /ə/",
  },
  {
    commonMistakes: [
      "w が日本語のウだけになり、唇の丸まりが弱い",
      "v と混ざって、歯と唇を当ててしまう",
      "w の直後の母音へ移る動きが遅くなる",
    ],
    id: "w-sound",
    imageKey: "w-sound",
    mouthPosition:
      "唇を軽く丸めて前に出し、すぐ次の母音へ開く。歯は唇に当てず、丸めた唇から音を始める。",
    practiceExamples: ["work", "would", "away", "we will", "What would you do?"],
    shortDescription:
      "w は唇を丸めて始める音です。v のように歯を下唇に当てず、唇の形から次の母音へ移ります。",
    title: "w の音",
  },
  {
    commonMistakes: [
      "子音の後に余分な母音を足して、desk が desuku のように聞こえる",
      "一語ずつ日本語の音節に分けて読み、英語のテンポが遅くなる",
      "語尾の子音が母音つきになり、単語の形が変わって聞こえる",
    ],
    id: "avoid-extra-vowels",
    imageKey: "avoid-extra-vowels",
    mouthPosition:
      "子音で終わる単語は、最後に口を小さく止める。次の音が来るまで、余分な『ウ』『オ』を足さない。",
    practiceExamples: ["desk", "milk", "project", "next week", "I need help."],
    shortDescription:
      "英語では子音だけで終わる単語が多くあります。日本語の母音を足さないことで、より自然に聞こえます。",
    title: "日本語の母音を足さない",
  },
] as const satisfies readonly PronunciationTip[];

export type PronunciationTipId = (typeof pronunciationTips)[number]["id"];

export function getPronunciationTipById(id: string): PronunciationTip | undefined {
  return pronunciationTips.find((tip) => tip.id === id);
}

export function getPronunciationTipsByIds(ids: readonly string[]): PronunciationTip[] {
  const seen = new Set<string>();
  return ids.reduce<PronunciationTip[]>((tips, id) => {
    if (seen.has(id)) {
      return tips;
    }
    seen.add(id);
    const tip = getPronunciationTipById(id);
    if (tip) {
      tips.push(tip);
    }
    return tips;
  }, []);
}
