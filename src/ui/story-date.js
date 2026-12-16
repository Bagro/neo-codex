const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

export const isStoryTime = value => typeof value === 'string' && timePattern.test(value);

export function isStoryDate(value) {
  const match = typeof value === 'string' && value.match(datePattern);
  if (!match) return false;
  const [, yearText, monthText, dayText] = match;
  const [year, month, day] = [yearText, monthText, dayText].map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && day > 0 && day <= days[month - 1];
}

export function isStoryMoment(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => key === 'date' || key === 'time') &&
    isStoryDate(value.date) && (!Object.hasOwn(value, 'time') ||
      isStoryTime(value.time));
}

export function ageAt(birthDate, date) {
  if (!isStoryDate(birthDate) || !isStoryDate(date) || date < birthDate) return null;
  const year = date.slice(0, 4);
  const birthday = birthdayInYear(birthDate, year);
  return Number(year) - Number(birthDate.slice(0, 4)) - Number(date < birthday);
}

// The Character Age tool formats these results separately from Gregorian date arithmetic.
export function characterAgeAt(birthDate, date) {
  if (!isStoryDate(birthDate) || !isStoryDate(date)) return { status: 'unknown' };
  if (date < birthDate) return { status: 'beforeBirth' };
  const age = ageAt(birthDate, date);
  return age === null ? { status: 'unknown' } : { status: 'known', age };
}

// A February 29 birth reaches the next completed year on March 1 in common years.
export function birthdayInYear(birthDate, year) {
  const anniversary = year + birthDate.slice(4);
  return isStoryDate(anniversary) ? anniversary : year + '-03-01';
}

export function sceneMoment(explicit, chapter, sceneTime) {
  if (explicit) return { moment: explicit, inherited: false };
  if (!chapter) return {};
  const moment = { date: chapter.date };
  if (sceneTime) moment.time = sceneTime;
  return { moment, inherited: true };
}

export function displayDate(date, locale) {
  // UTC is only a formatting anchor for Intl, never a stored instant.
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', calendar: 'gregory', timeZone: 'UTC'
  }).format(new Date(date + 'T00:00:00Z'));
}

export function displayMoment(moment, locale) {
  const date = displayDate(moment.date, locale);
  return moment.time ? date + ' · ' + moment.time : date;
}
