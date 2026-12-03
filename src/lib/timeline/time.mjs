/**
 * Shared Timeline time normalization used by the Content Graph builder and the
 * application data layer. Unknown labels are preserved rather than guessed.
 */
export function normalizeTime(value) {
  if (value == null || value === '') return null;

  if (typeof value === 'object' && !Array.isArray(value)) {
    const result = { ...value };
    if (Number.isFinite(result.year)) {
      result.startYear = result.startYear ?? result.year;
      result.endYear = result.endYear ?? result.year;
      result.precision = result.precision ?? 'year';
    }
    if (
      typeof result.label === 'string' &&
      !Number.isFinite(result.startYear) &&
      !Number.isFinite(result.year)
    ) {
      const parsedLabel = normalizeTime(result.label);
      if (parsedLabel && typeof parsedLabel === 'object') {
        const missingParsedFields = Object.fromEntries(
          Object.entries(parsedLabel).filter(([key]) => key !== 'label' && result[key] == null)
        );
        return {
          ...parsedLabel,
          ...result,
          ...missingParsedFields,
          ...(result.precision === 'unknown' && parsedLabel.precision !== 'unknown'
            ? { precision: parsedLabel.precision }
            : {}),
        };
      }
    }
    return result;
  }

  if (typeof value !== 'string') {
    return { label: String(value), precision: 'unknown' };
  }

  const label = value.trim();

  // Geological / deep-time labels expressed relative to the present.
  const millionYearsAgo = label.match(/^(\d+(?:\.\d+)?)\s+million years ago$/i);
  if (millionYearsAgo) {
    const yearsAgo = Number(millionYearsAgo[1]) * 1_000_000;
    return { label, startYear: -yearsAgo, endYear: -yearsAgo, precision: 'deep-time' };
  }

  const millionYearRange = label.match(/^(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s+million years ago$/i);
  if (millionYearRange) {
    const first = Number(millionYearRange[1]) * 1_000_000;
    const second = Number(millionYearRange[2]) * 1_000_000;
    return {
      label,
      startYear: -Math.max(first, second),
      endYear: -Math.min(first, second),
      precision: 'deep-time-range',
    };
  }

  const exactYear = label.match(/^(\d{1,6})\s*(BC|BCE|AD|CE)$/i);
  if (exactYear) {
    const number = Number(exactYear[1]);
    const era = exactYear[2].toUpperCase();
    const year = ['BC', 'BCE'].includes(era) ? 1 - number : number;
    return { label, year, startYear: year, endYear: year, precision: 'year' };
  }

  // ISO-like dates and plain calendar years.
  const isoDate = label.match(/^(\d{4})(?:-\d{2}(?:-\d{2})?)$/);
  if (isoDate) {
    const year = Number(isoDate[1]);
    return { label, year, startYear: year, endYear: year, precision: label.length === 4 ? 'year' : 'date' };
  }

  const plainYear = label.match(/^(\d{1,4})$/);
  if (plainYear) {
    const year = Number(plainYear[1]);
    return { label, year, startYear: year, endYear: year, precision: 'year' };
  }

  // Broad decade labels such as Early 2000s or Late 1990s.
  const broadDecade = label.match(/^(early|mid|middle|late)\s+(\d{4})s$/i);
  if (broadDecade) {
    const decadeStart = Number(broadDecade[2]);
    const position = broadDecade[1].toLowerCase();
    const offset = position === 'early' ? 0 : position === 'late' ? 7 : 4;
    const year = decadeStart + offset;
    return { label, startYear: year, endYear: year, precision: 'approximate-decade' };
  }

  // Decades such as 1810s or 2020s.
  const decade = label.match(/^(\d{3})(\d)s$/i);
  if (decade) {
    const startYear = Number(`${decade[1]}${decade[2]}`);
    return { label, startYear, endYear: startYear + 9, precision: 'decade' };
  }

  // Explicit year range, optionally with an era.
  const yearRange = label.match(/^(\d{1,6})\s*[–—-]\s*(\d{1,6})\s*(BC|BCE|AD|CE)?$/i);
  if (yearRange) {
    const first = Number(yearRange[1]);
    const second = Number(yearRange[2]);
    const era = yearRange[3]?.toUpperCase();
    let startYear = first;
    let endYear = second;
    if (era === 'BC' || era === 'BCE') {
      startYear = 1 - Math.max(first, second);
      endYear = 1 - Math.min(first, second);
    }
    if (startYear <= endYear) return { label, startYear, endYear, precision: 'range' };
  }

  const centuryRange = label.match(/^(\d+)(?:st|nd|rd|th)?\s*[–—-]\s*(\d+)(?:st|nd|rd|th)?\s+centuries?\s+(BC|BCE)$/i);
  if (centuryRange) {
    const first = Number(centuryRange[1]);
    const second = Number(centuryRange[2]);
    if (first >= second && second >= 1) {
      return {
        label,
        startYear: 1 - first * 100,
        endYear: (1 - second) * 100,
        precision: 'century-range',
      };
    }
  }

  const singleCentury = label.match(/^(\d+)(?:st|nd|rd|th)?\s+century\s+(BC|BCE)$/i);
  if (singleCentury) {
    const century = Number(singleCentury[1]);
    if (century >= 1) {
      return {
        label,
        startYear: 1 - century * 100,
        endYear: (1 - century) * 100,
        precision: 'century',
      };
    }
  }

  // Centuries without an era and broad early/mid/late century labels.
  const broadCentury = label.match(/^(early|mid|middle|late)\s+(\d+)(?:st|nd|rd|th)?\s+century$/i);
  if (broadCentury) {
    const century = Number(broadCentury[2]);
    const start = (century - 1) * 100 + 1;
    const position = broadCentury[1].toLowerCase();
    const offset = position === 'early' ? 0 : position === 'late' ? 80 : 45;
    const year = start + offset;
    return { label, startYear: year, endYear: year, precision: 'approximate-century' };
  }

  const plainCentury = label.match(/^(\d+)(?:st|nd|rd|th)?\s+century(?:\s+(?:AD|CE))?$/i);
  if (plainCentury) {
    const century = Number(plainCentury[1]);
    if (century >= 1) {
      return {
        label,
        startYear: (century - 1) * 100 + 1,
        endYear: century * 100,
        precision: 'century',
      };
    }
  }

  const plainCenturyRange = label.match(/^(\d+)(?:st|nd|rd|th)?\s*[–—-]\s*(\d+)(?:st|nd|rd|th)?\s+centuries?$/i);
  if (plainCenturyRange) {
    const first = Number(plainCenturyRange[1]);
    const second = Number(plainCenturyRange[2]);
    if (first <= second && first >= 1) {
      return {
        label,
        startYear: (first - 1) * 100 + 1,
        endYear: second * 100,
        precision: 'century-range',
      };
    }
  }

  // A year at the end of a descriptive date, e.g. 27 October 1962.
  const trailingYear = label.match(/\b(\d{1,4})\s*$/);
  if (trailingYear && /[a-z]/i.test(label)) {
    const year = Number(trailingYear[1]);
    return { label, year, startYear: year, endYear: year, precision: 'date' };
  }

  return { label, precision: 'unknown' };
}

/**
 * Return the calendar-century bucket for a dated Timeline event.
 * Broad descriptive labels and deep-time dates stay at their era level;
 * no missing year is inferred.
 */
export function timelineCenturyFor(value) {
  const normalized = normalizeTime(value);
  if (!normalized || typeof normalized !== 'object') return null;
  if (String(normalized.precision ?? '').startsWith('deep-time')) return null;

  const startYear = Number(normalized.startYear ?? normalized.year);
  const endYear = Number(normalized.endYear ?? normalized.year ?? startYear);
  if (!Number.isFinite(startYear) || !Number.isFinite(endYear) ||
      Math.abs(startYear) > 100000 || Math.abs(endYear) > 100000) return null;

  const centuryForYear = (year) => ({
    isBC: year <= 0,
    number: year <= 0 ? Math.ceil((1 - year) / 100) : Math.ceil(year / 100),
  });
  const start = centuryForYear(startYear);
  const end = centuryForYear(endYear);
  if (start.number < 1 || end.number < 1) return null;

  const ordinal = (number) => {
    const remainder100 = number % 100;
    const suffix = remainder100 >= 11 && remainder100 <= 13
      ? 'th'
      : number % 10 === 1
        ? 'st'
        : number % 10 === 2
          ? 'nd'
          : number % 10 === 3
            ? 'rd'
            : 'th';
    return `${number}${suffix}`;
  };

  let label;
  if (start.isBC && end.isBC) {
    label = start.number === end.number
      ? `${ordinal(start.number)} century BC`
      : `${ordinal(start.number)}–${ordinal(end.number)} centuries BC`;
  } else if (!start.isBC && !end.isBC) {
    label = start.number === end.number
      ? `${ordinal(start.number)} century AD`
      : `${ordinal(start.number)}–${ordinal(end.number)} centuries AD`;
  } else {
    label = `${ordinal(start.number)} century BC–${ordinal(end.number)} century AD`;
  }

  return {
    key: `${start.isBC ? 'bc' : 'ad'}-${start.number}-${end.isBC ? 'bc' : 'ad'}-${end.number}`,
    label,
    order: startYear,
  };
}

export function timeLabel(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    if (typeof value.label === 'string') return value.label;
    if (typeof value.year === 'number') return String(value.year);
  }
  return '';
}


/**
 * Assign a Timeline date to a human-readable historical period.
 * Descriptive labels are classified explicitly; no synthetic calendar dates
 * are introduced for events whose source date is intentionally broad.
 */
export function timelineEraFor(value) {
  const normalized = normalizeTime(value);
  const label = timeLabel(normalized).trim().toLowerCase();
  const precision = normalized?.precision ?? 'unknown';
  const sortValue = timelineSortValue(normalized);

  if (
    precision.startsWith('deep-time') ||
    /^(cenozoic era|millions of years later|ancient mars)$/.test(label)
  ) {
    return { key: 'deep-time', label: 'Deep time', order: -1000000 };
  }

  if (label === 'ancient civilizations') {
    return { key: 'ancient-world', label: 'Ancient world', order: -500000 };
  }

  if (label === 'medieval period') {
    return { key: 'middle-ages', label: 'Middle Ages', order: 500 };
  }

  if (label === 'modern era') {
    return { key: 'modern', label: 'Modern era', order: 1800 };
  }

  if (
    /^(present day|today|current|present)$/.test(label) ||
    sortValue === Number.MAX_SAFE_INTEGER - 1
  ) {
    return { key: 'contemporary', label: 'Contemporary era', order: 1945 };
  }

  if (Number.isFinite(sortValue) && sortValue < Number.MAX_SAFE_INTEGER) {
    if (sortValue >= 1945) return { key: 'contemporary', label: 'Contemporary era', order: 1945 };
    if (sortValue >= 1800) return { key: 'modern', label: 'Modern era', order: 1800 };
    if (sortValue >= 1500) return { key: 'early-modern', label: 'Early modern period', order: 1500 };
    if (sortValue >= 500) return { key: 'middle-ages', label: 'Middle Ages', order: 500 };
    return { key: 'ancient-world', label: 'Ancient world', order: -500000 };
  }

  return null;
}

export function timelineSortValue(value) {
  const normalized = normalizeTime(value);
  if (normalized && typeof normalized === 'object') {
    if (Number.isFinite(normalized.startYear)) return normalized.startYear;
    if (Number.isFinite(normalized.year)) return normalized.year;
  }
  const label = timeLabel(normalized).trim().toLowerCase();
  if (/present|modern|today|current/.test(label)) return Number.MAX_SAFE_INTEGER - 1;
  return Number.MAX_SAFE_INTEGER;
}

/**
 * Shared ordering for Timeline events. Unknown dates always remain last,
 * regardless of direction; equal dates retain their original source order.
 */
export function compareTimelineSortValues(aValue, bValue, direction = 1, aOrder = 0, bOrder = 0) {
  const aUnknown = !Number.isFinite(aValue) || aValue === Number.MAX_SAFE_INTEGER;
  const bUnknown = !Number.isFinite(bValue) || bValue === Number.MAX_SAFE_INTEGER;

  if (aUnknown !== bUnknown) return aUnknown ? 1 : -1;
  if (aUnknown && bUnknown) return aOrder - bOrder;

  return (aValue - bValue) * direction || aOrder - bOrder;
}
