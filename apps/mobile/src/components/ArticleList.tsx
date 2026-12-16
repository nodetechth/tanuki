import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";

import { colors, fonts } from "../theme";
import type { Article } from "../types";
import { features } from "../features";

type ArticleListProps = {
  articles: Article[];
  icon: string;
  onOpen: (article: Article) => void;
  onToggleFavorite: (article: Article, favorite: boolean) => void;
};

export function ArticleList({ articles, icon, onOpen, onToggleFavorite }: ArticleListProps) {
  return (
    <View style={styles.list}>
      {articles.map((article) => {
        const isFavorite = Boolean(article.isFavorite);
        return (
          <Pressable accessibilityRole="button" key={article.id} onPress={() => onOpen(article)} style={styles.row}>
            <View style={styles.body}>
              <View style={styles.meta}>
                <Text style={styles.metaPill}>{article.category}</Text>
                <Text style={styles.metaPill}>{article.level}</Text>
                {article.wpm ? <Text style={styles.metaPill}>WPM {article.wpm}</Text> : null}
                <Pressable
                  accessibilityLabel={isFavorite ? "お気に入りを解除" : "お気に入りに追加"}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isFavorite }}
                  onPress={(event: GestureResponderEvent) => {
                    event.stopPropagation();
                    onToggleFavorite(article, !isFavorite);
                  }}
                  style={styles.favoriteButton}
                >
                  <Text style={[styles.favoriteIcon, isFavorite ? styles.favoriteIconActive : null]}>
                    {isFavorite ? "♥" : "♡"}
                  </Text>
                </Pressable>
              </View>
              <Text numberOfLines={2} style={styles.title}>
                {article.title}
              </Text>
              <Text numberOfLines={2} style={styles.description}>
                {article.description}
              </Text>
              <View style={styles.footerMeta}>
                <Text style={styles.date}>{article.date}</Text>
                <CompletionLabel article={article} />
              </View>
            </View>
            <View style={styles.side}>
              <ArticleThumbnail article={article} icon={icon} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function CompletionLabel({ article }: { article: Article }) {
  if (!article.isCompleted) {
    return null;
  }
  const label =
    article.contentType === "shadowing" && features.shadowingFeedback
      ? `${Math.max(1, article.shadowingCompletionCount ?? 1)}回完了`
      : "完了";
  return <Text style={styles.completed}>{label}</Text>;
}

function ArticleThumbnail({ article, icon }: { article: Article; icon: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  if (article.imageUrl && !imageFailed) {
    return (
      <Image
        accessibilityLabel={article.imageAlt ?? article.title}
        onError={() => setImageFailed(true)}
        resizeMode="cover"
        source={{ uri: article.imageUrl }}
        style={styles.thumbnailImage}
      />
    );
  }
  return (
    <View style={styles.thumbnail}>
      <Text style={styles.thumbnailIcon}>{icon}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    minWidth: 0,
  },
  completed: {
    color: colors.blue,
    fontSize: 12,
    fontWeight: "400",
  },
  date: {
    color: colors.mutedSoft,
    fontFamily: fonts.en,
    fontSize: 12,
    fontWeight: "400",
  },
  footerMeta: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  description: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 7,
  },
  favoriteButton: {
    alignItems: "center",
    height: 26,
    justifyContent: "center",
    marginLeft: 2,
    width: 26,
  },
  favoriteIcon: {
    color: colors.muted,
    fontSize: 23,
    fontWeight: "400",
    lineHeight: 24,
  },
  favoriteIconActive: {
    color: "#ff4b4b",
  },
  list: {
    backgroundColor: colors.surface,
    marginHorizontal: -18,
  },
  meta: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 10,
  },
  metaPill: {
    backgroundColor: "#dcecff",
    borderRadius: 999,
    color: colors.blue,
    fontFamily: fonts.ja,
    fontSize: 12,
    fontWeight: "400",
    overflow: "hidden",
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  row: {
    borderBottomColor: colors.line,
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 14,
    minHeight: 122,
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  side: {
    alignItems: "center",
    width: 78,
  },
  thumbnail: {
    alignItems: "center",
    aspectRatio: 1,
    backgroundColor: colors.surfaceBlue,
    borderRadius: 16,
    justifyContent: "center",
    width: 78,
  },
  thumbnailIcon: {
    color: colors.blue,
    fontSize: 26,
    fontWeight: "400",
  },
  thumbnailImage: {
    backgroundColor: colors.surfaceBlue,
    borderRadius: 14,
    height: 78,
    width: 78,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 16,
    fontWeight: "400",
    lineHeight: 22,
  },
});
