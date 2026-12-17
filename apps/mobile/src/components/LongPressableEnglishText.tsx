import { Text, type StyleProp, type TextStyle } from "react-native";

type LongPressableEnglishTextProps = {
  highlightedWords?: HighlightedWord[];
  highlightWord?: string;
  highlightStyle?: StyleProp<TextStyle>;
  onPress?: () => void;
  onLongPressWord: (word: string) => void;
  style: StyleProp<TextStyle>;
  text: string;
};

const WORD_PATTERN = /([A-Za-z]+(?:[-'][A-Za-z]+)?)/g;

export type HighlightedWord = {
  style: StyleProp<TextStyle>;
  tone: "focus" | "good";
  word: string;
};

export function LongPressableEnglishText({
  highlightedWords,
  highlightStyle,
  highlightWord,
  onPress,
  onLongPressWord,
  style,
  text,
}: LongPressableEnglishTextProps) {
  const highlight = normalizeLookupWord(highlightWord ?? "");
  const markerMap = new Map(
    (highlightedWords ?? []).map((item) => [normalizeLookupWord(item.word), item.style]),
  );

  return (
    <Text onPress={onPress} style={style}>
      {splitEnglishText(text).map((part, index) => {
        if (!part.isWord) {
          return <Text key={`${part.text}-${index}`}>{part.text}</Text>;
        }
        const normalizedWord = normalizeLookupWord(part.text);
        const isHighlighted = Boolean(highlight && normalizedWord === highlight);
        const markerStyle = markerMap.get(normalizedWord);
        return (
          <Text
            key={`${part.text}-${index}`}
            onLongPress={() => onLongPressWord(normalizedWord)}
            // 単語ごとのTextがタップを受け取ると親のonPressへ届かないため、通常タップも渡す
            onPress={onPress}
            suppressHighlighting
            style={isHighlighted ? highlightStyle : markerStyle}
          >
            {part.text}
          </Text>
        );
      })}
    </Text>
  );
}

export function normalizeLookupWord(word: string) {
  return word
    .trim()
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "")
    .toLocaleLowerCase("en-US");
}

function splitEnglishText(text: string) {
  const parts: { isWord: boolean; text: string }[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(WORD_PATTERN)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      parts.push({ isWord: false, text: text.slice(lastIndex, index) });
    }
    parts.push({ isWord: true, text: match[0] });
    lastIndex = index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ isWord: false, text: text.slice(lastIndex) });
  }

  return parts.length ? parts : [{ isWord: false, text }];
}
