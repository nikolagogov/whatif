
import { getArticleSectorTitle } from './config';
import type {
  ArticleData,
  ArticleEntry,
  ArticleSector,
  SectorArticle,
  ArticlePageData,
} from '../../types/article';
import { buildArticleAlternativePaths, buildArticleRelated } from './related';
import { getArticleReadingTime } from './reading-time';
import { buildArticleWorldStates } from './world-state';
import { getTimelineEventsByArticle } from '../timeline/repository';
import { articleRoute } from '../routes';

/** Compose all derived page data once from the canonical article repository. */
export async function buildArticlePageData(
  post: ArticleEntry,
  sector: ArticleSector,
  allPosts: SectorArticle[],
  narrativeBody: string = post.body
): Promise<ArticlePageData> {
  const data = post.data as ArticleData;
  const { world, divergence, entities = [] } = data;

  const timelineEvents = await getTimelineEventsByArticle(sector, post.id);

  return {
    article: post,
    sector,
    pageUrl: articleRoute(sector, post.id),
    readingTime: getArticleReadingTime(narrativeBody),
    sectorTitle: getArticleSectorTitle(sector),
    worldLabel: world?.name || world?.id
      ? (divergence ? 'Alternate World' : 'World')
      : 'Scenario',
    timelineItems: timelineEvents.map((event) => ({
      id: event.id,
      title: event.title,
      description: event.description,
      date: event.date,
      headingId: event.headingId,
      articleHeadingUrl: event.articleHeadingUrl,
      timelineUrl: event.timelineUrl,
    })),
    entities,
    worldStates: buildArticleWorldStates(world?.id),
    alternativePaths: buildArticleAlternativePaths(post.id, world?.id, allPosts),
    relatedArticles: buildArticleRelated(post, sector, allPosts),
  };
}