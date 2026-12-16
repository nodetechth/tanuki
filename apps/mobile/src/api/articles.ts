import { appConfig } from "../config";
import { apiConnectionError, normalizeApiPayloadError } from "../lib/errorMessages";
import type { Article } from "../types";

type ApiArticle = {
  audioSources?: Article["audioSources"];
  audioUrl?: string | null;
  imageAlt?: string | null;
  imageUrl?: string | null;
  id: string;
  contentType: Article["contentType"];
  category: string;
  levelLabel: string;
  title: string;
  description: string;
  paragraphs?: Article["paragraphs"];
  readTimeMinutes: number;
  shadowingFocus?: Article["shadowingFocus"];
  wordCount?: number;
  wpm: number | null;
  date: string;
  liked?: boolean;
};

type ArticlesResponse = {
  articles?: ApiArticle[];
  error?: string;
};

type ArticleStateResponse = {
  states?: {
    articleId: string;
    favorite: boolean;
    readCompletedAt: string | null;
    shadowingCompletedAt: string | null;
    shadowingCompletionCount?: number;
  }[];
};

export async function fetchArticles(accessToken?: string | null): Promise<Article[]> {
  let response: Response;
  try {
    response = await fetch(`${appConfig.appUrl}/api/listening/articles`);
  } catch {
    throw new Error(apiConnectionError("記事サーバー"));
  }
  const payload = (await response.json().catch(() => ({}))) as ArticlesResponse;

  if (!response.ok) {
    throw new Error(normalizeApiPayloadError(payload.error, "記事一覧を取得できませんでした。", "E-API-002"));
  }

  const articles = (payload.articles ?? []).map(articleFromApi);
  if (!accessToken) {
    return articles;
  }

  const states = await fetchArticleStates(accessToken);
  return articles.map((article) => {
    const state = states.get(article.id);
    if (!state) {
      return article;
    }
    return {
      ...article,
      isCompleted: Boolean(
        article.contentType === "shadowing" ? state.shadowingCompletedAt : state.readCompletedAt,
      ),
      isFavorite: state.favorite,
      shadowingCompletionCount: state.shadowingCompletionCount ?? article.shadowingCompletionCount,
      readCompletedAt: state.readCompletedAt,
      shadowingCompletedAt: state.shadowingCompletedAt,
    };
  });
}

export async function saveArticleFavorite(articleId: string, favorite: boolean, accessToken?: string | null) {
  if (!accessToken) {
    return;
  }

  await fetch(`${appConfig.appUrl}/api/listening/state`, {
    body: JSON.stringify({ articleId, favorite }),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    method: "POST",
  });
}

export async function saveArticleCompletion(articleId: string, accessToken?: string | null) {
  await postArticleState({ articleId, readCompleted: true }, accessToken);
}

export async function saveShadowingCompletion(articleId: string, accessToken?: string | null) {
  await postArticleState({ articleId, shadowingCompleted: true }, accessToken);
}

async function postArticleState(body: Record<string, unknown>, accessToken?: string | null) {
  if (!accessToken) {
    return;
  }

  await fetch(`${appConfig.appUrl}/api/listening/state`, {
    body: JSON.stringify(body),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    method: "POST",
  });
}

function articleFromApi(article: ApiArticle): Article {
  return {
    id: article.id,
    contentType: article.contentType,
    title: article.title,
    description: article.description,
    imageAlt: article.imageAlt ?? null,
    imageUrl: article.imageUrl ?? null,
    category: article.category,
    level: article.levelLabel,
    duration: `${article.readTimeMinutes || 1}分`,
    date: article.date,
    audioSources: article.audioSources,
    audioUrl: article.audioUrl ?? null,
    isFavorite: article.liked,
    paragraphs: article.paragraphs ?? [],
    readTimeMinutes: article.readTimeMinutes,
    shadowingFocus: article.shadowingFocus,
    wordCount: article.wordCount,
    wpm: article.wpm ?? undefined,
  };
}

async function fetchArticleStates(accessToken: string) {
  const response = await fetch(`${appConfig.appUrl}/api/listening/state`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!response.ok) {
    return new Map<string, NonNullable<ArticleStateResponse["states"]>[number]>();
  }
  const payload = (await response.json().catch(() => ({}))) as ArticleStateResponse;
  return new Map((payload.states ?? []).map((state) => [state.articleId, state]));
}
