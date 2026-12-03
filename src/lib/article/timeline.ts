import type { ArticleTimelineItem } from '../../types/article';
import type { TimelineEvent } from '../timeline/repository';

/** Project canonical repository events into the article timeline component contract. */
export function buildArticleTimeline(
  events: TimelineEvent[] = []
): ArticleTimelineItem[] {
  return events.map((event) => ({
    id: event.id,
    title: event.title,
    description: event.description,
    date: event.date,
    headingId: event.headingId,
    articleHeadingUrl: event.articleHeadingUrl,
    timelineUrl: event.timelineUrl,
  }));
}
