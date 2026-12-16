import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { saveArticleFavorite, saveShadowingCompletion } from "../api/articles";
import { AppScrollView } from "../components/AppScrollView";
import { ArticleDetail } from "../components/ArticleDetail";
import { ArticleList } from "../components/ArticleList";
import { ArticleListStatus } from "../components/ArticleListStatus";
import { ListHeader } from "../components/ListHeader";
import { SortOptionsSheet, type SortOptionGroup } from "../components/SortOptionsSheet";
import { categories } from "../data/mock";
import { features } from "../features";
import { useArticles } from "../hooks/useArticles";
import type { Article } from "../types";

type ShadowingScreenProps = {
  accessToken?: string | null;
  openRequest?: { articleId: string; id: number } | null;
  onOpenSettings: () => void;
  onOpenWordDetail?: (word: string) => void;
};

export function ShadowingScreen({ accessToken, openRequest, onOpenSettings, onOpenWordDetail }: ShadowingScreenProps) {
  const [category, setCategory] = useState("ALL");
  const [favoriteFirst, setFavoriteFirst] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [sortSheetVisible, setSortSheetVisible] = useState(false);
  const [sortMode, setSortMode] = useState<ShadowingSortMode>("newest");
  const { articles: sourceArticles, isFallback, loading, setArticleCompleted, setArticleFavorite } = useArticles(
    "shadowing",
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
        accessToken={accessToken}
        article={selectedArticle}
        onBack={() => setSelectedArticle(null)}
        onOpenWordDetail={onOpenWordDetail}
        onShadowingCompleted={(article) => {
          setSelectedArticle(article);
          setArticleCompleted(article.id);
          if (!features.shadowingFeedback) {
            // 添削がある場合は提出時にサーバー側で記録されるため、完了チェック時のみ保存する
            void saveShadowingCompletion(article.id, accessToken);
          }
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
          sortLabel={shadowingSortLabel(sortMode)}
          title="Shadowing"
        />
      </View>
      <AppScrollView>
        <ArticleListStatus isFallback={isFallback} loading={loading} />
        <View>
          <ArticleList
            articles={articles}
            icon="●"
            onOpen={setSelectedArticle}
            onToggleFavorite={(article, favorite) => {
              setArticleFavorite(article.id, favorite);
              void saveArticleFavorite(article.id, favorite, accessToken);
            }}
          />
        </View>
      </AppScrollView>
      <SortOptionsSheet
        groups={shadowingSortGroups}
        onClose={() => setSortSheetVisible(false)}
        onSelect={setSortMode}
        selectedValue={sortMode}
        title="シャドーイングの並び替え"
        visible={sortSheetVisible}
      />
    </View>
  );
}

type ShadowingSortMode = "newest" | "oldest" | "wpmFast" | "wpmSlow";

const shadowingSortGroups: SortOptionGroup<ShadowingSortMode>[] = [
  {
    label: "公開日",
    options: [
      { label: "新しい順", value: "newest" },
      { label: "古い順", value: "oldest" },
    ],
  },
  {
    label: "読む速さ",
    options: [
      { label: "WPMが速い順", value: "wpmFast" },
      { label: "WPMが遅い順", value: "wpmSlow" },
    ],
  },
];

function shadowingSortLabel(mode: ShadowingSortMode) {
  switch (mode) {
    case "oldest":
      return "公開が古い順";
    case "wpmFast":
      return "WPMが早い順";
    case "wpmSlow":
      return "WPMが遅い順";
    case "newest":
    default:
      return "公開が新しい順";
  }
}

function sortArticles(articles: Article[], mode: ShadowingSortMode) {
  return [...articles].sort((a, b) => {
    if (mode === "wpmFast") {
      return (b.wpm ?? 0) - (a.wpm ?? 0);
    }
    if (mode === "wpmSlow") {
      return (a.wpm ?? 0) - (b.wpm ?? 0);
    }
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
