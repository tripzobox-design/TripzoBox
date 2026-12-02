export interface ItineraryDayInput {
  day: number;
  title: string;
  desc: string;
  icon?: string;
}

/**
 * Normalizes user-entered itinerary days without fabricating placeholder content:
 * preserves non-empty entries, renumbers days 1..N sequentially, and supplies a
 * minimal "Day N" title only when activities exist without a heading.
 */
export const sanitizeItinerary = (
  items?: Array<Partial<ItineraryDayInput>> | null
): ItineraryDayInput[] => {
  if (!Array.isArray(items)) return [];

  return items
    .map((item) => ({
      title: typeof item?.title === 'string' ? item.title.trim() : '',
      desc: typeof item?.desc === 'string' ? item.desc.trim() : '',
      ...(typeof item?.icon === 'string' && item.icon.trim() ? { icon: item.icon.trim() } : {}),
    }))
    .filter((item) => Boolean(item.title || item.desc))
    .map((item, idx) => ({
      day: idx + 1,
      title: item.title || `Day ${idx + 1}`,
      desc: item.desc,
      ...(item.icon ? { icon: item.icon } : {}),
    }));
};
