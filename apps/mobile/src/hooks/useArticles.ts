import { useEffect, useMemo, useState } from "react";

import { fetchArticles } from "../api/articles";
import { listeningArticles, shadowingArticles } from "../data/mock";
import type { Article } from "../types";

type ArticleState = {
  articles: Article[];
  isFallback: boolean;
  loading: boolean;
};

const fallbackArticles = [...shadowingArticles, ...listeningArticles];
let cachedState: ArticleState = {
  articles: fallbackArticles,
  isFallback: true,
  loading: false,
};
let cachedAccessToken: string | null = null;
let loadingPromise: Promise<void> | null = null;
const listeners = new Set<(state: ArticleState) => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener(cachedState));
}

function loadArticlesOnce(accessToken?: string | null) {
  const nextAccessToken = accessToken ?? null;
  if (cachedAccessToken !== nextAccessToken) {
    cachedAccessToken = nextAccessToken;
    cachedState = { ...cachedState, loading: true };
    notifyListeners();
  }
  if (loadingPromise) {
    return loadingPromise;
  }

  loadingPromise = fetchArticles(nextAccessToken)
    .then((articles) => {
      cachedState = {
        articles: articles.length ? articles : fallbackArticles,
        isFallback: !articles.length,
        loading: false,
      };
      notifyListeners();
    })
    .catch(() => {
      cachedState = {
        articles: fallbackArticles,
        isFallback: true,
        loading: false,
      };
      notifyListeners();
    })
    .finally(() => {
      loadingPromise = null;
    });

  return loadingPromise;
}

export function useArticles(contentType: Article["contentType"], accessToken?: string | null) {
  const [state, setState] = useState<ArticleState>(cachedState);

  useEffect(() => {
    listeners.add(setState);
    void loadArticlesOnce(accessToken);

    return () => {
      listeners.delete(setState);
    };
  }, [accessToken]);

  return useMemo(
    () => ({
      articles: state.articles.filter((article) => article.contentType === contentType),
      isFallback: state.isFallback,
      loading: state.loading,
      setArticleFavorite: (articleId: string, favorite: boolean) => {
        cachedState = {
          ...cachedState,
          articles: cachedState.articles.map((article) =>
            article.id === articleId ? { ...article, isFavorite: favorite } : article,
          ),
        };
        notifyListeners();
      },
      setArticleCompleted: (articleId: string) => {
        const completedAt = new Date().toISOString();
        cachedState = {
          ...cachedState,
          articles: cachedState.articles.map((article) =>
            article.id === articleId
              ? {
                  ...article,
                  isCompleted: true,
                  readCompletedAt: article.contentType === "listening" ? (article.readCompletedAt ?? completedAt) : article.readCompletedAt,
                  shadowingCompletedAt:
                    article.contentType === "shadowing" ? (article.shadowingCompletedAt ?? completedAt) : article.shadowingCompletedAt,
                  shadowingCompletionCount:
                    article.contentType === "shadowing"
                      ? Math.max(1, (article.shadowingCompletionCount ?? 0) + 1)
                      : article.shadowingCompletionCount,
                }
              : article,
          ),
        };
        notifyListeners();
      },
    }),
    [contentType, state],
  );
}
