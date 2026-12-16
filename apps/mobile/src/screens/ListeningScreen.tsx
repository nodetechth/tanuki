import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { saveArticleCompletion, saveArticleFavorite } from "../api/articles";
import { AppScrollView } from "../components/AppScrollView";
import { ArticleDetail } from "../components/ArticleDetail";
import { ArticleList } from "../components/ArticleList";
import { ArticleListStatus } from "../components/ArticleListStatus";
import { ListHeader } from "../components/ListHeader";
import { SortOptionsSheet, type SortOptionGroup } from "../components/SortOptionsSheet";
import { categories } from "../data/mock";
import { useArticles } from "../hooks/useArticles";
import type { Article } from "../types";

type ListeningScreenProps = {
  accessToken?: string | null;
  openRequest?: { articleId: string; id: number } | null;
  onOpenSettings: () => void;
  onOpenWordDetail?: (word: string) => void;
};

export function ListeningScreen({ accessToken, openRequest, onOpenSettings, onOpenWordDetail }: ListeningScreenProps) {
  const [category, setCategory] = useState("ALL");
  const [favoriteFirst, setFavoriteFirst] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [sortSheetVisible, setSortSheetVisible] = useState(false);
  const [sortMode, setSortMode] = useState<ListeningSortMode>("newest");
  const { articles: sourceArticles, isFallback, loading, setArticleCompleted, setArticleFavorite } = useArticles(
    "listening",
    accessToken,
  );
  const articles = useMemo(() => {
    const filtered =
      category === "ALL"
        ? sourceArticles
        : sourceArticles.filter((article) => article.category === category);
    const sorted = sortArticles(filtered, sortMode);
    if (!favoriteFirst) return sorted;
    return [...sorted].sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)));
  }, [category, favoriteFirst, sortMode, sourceArticles]);

  useEffect(() => {
    if (!openRequest) return;
    const article = sourceArticles.find((item) => item.id === openRequest.articleId);
    if (article) {
      const timer = setTimeout(() => setSelectedArticle(article), 0);
      return () => clearTimeout(timer);
    }
  }, [openRequest, sourceArticles]);

  if (selectedArticle) {
    return (
      <ArticleDetail
        article={selectedArticle}
        onBack={() => setSelectedArticle(null)}
        onOpenWordDetail={onOpenWordDetail}
        onMarkCompleted={(article) => {
          setSelectedArticle(article);
          setArticleCompleted(article.id);
          void saveArticleCompletion(article.id, accessToken);
        }}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <ListHeader
          activeCategory={category}
          categories={categories}
          favoriteFirst={favoriteFirst}
          onCategoryChange={setCategory}
          onOpenSettings={onOpenSettings}
          onSortPress={() => setSortSheetVisible(true)}
          onToggleFavoriteFirst={() => setFavoriteFirst((value) => !value)}
          sortLabel={sortMode === "newest" ? "公開が新しい順" : "公開が古い順"}
          title="Listening"
        />
      </View>
      <AppScrollView>
        <ArticleListStatus isFallback={isFallback} loading={loading} />
        <View>
          <ArticleList
            articles={articles}
            icon="♫"
            onOpen={setSelectedArticle}
            onToggleFavorite={(article, favorite) => {
              setArticleFavorite(article.id, favorite);
              void saveArticleFavorite(article.id, favorite, accessToken);
            }}
          />
        </View>
      </AppScrollView>
      <SortOptionsSheet
        groups={listeningSortGroups}
        onClose={() => setSortSheetVisible(false)}
        onSelect={setSortMode}
        selectedValue={sortMode}
        title="リスニングの並び替え"
        visible={sortSheetVisible}
      />
    </View>
  );
}

type ListeningSortMode = "newest" | "oldest";

const listeningSortGroups: SortOptionGroup<ListeningSortMode>[] = [
  {
    label: "公開日",
    options: [
      { label: "新しい順", value: "newest" },
      { label: "古い順", value: "oldest" },
    ],
  },
];

function sortArticles(articles: Article[], mode: ListeningSortMode) {
  return [...articles].sort((a, b) => {
    const aTime = new Date(a.date.replaceAll(".", "-")).getTime();
    const bTime = new Date(b.date.replaceAll(".", "-")).getTime();
    return mode === "oldest" ? aTime - bTime : bTime - aTime;
  });
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 18,
  },
  screen: {
    flex: 1,
  },
});
