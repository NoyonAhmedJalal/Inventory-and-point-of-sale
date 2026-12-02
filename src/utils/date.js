const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns a local YYYY-MM-DD date key. Local time is used so that a
 * "daily report" matches the shop's calendar day, not the UTC day.
 */
const dateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Parses a YYYY-MM-DD string into a local Date at the start of that day.
 */
const parseDateKey = (value) => {
  if (!DATE_KEY_PATTERN.test(String(value || ''))) {
    return null;
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
};

const startOfDay = (date = new Date()) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

const addDays = (date, amount) => {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + amount);
  return copy;
};

const dayRange = (dateKeyValue) => {
  const start = parseDateKey(dateKeyValue) || startOfDay(new Date());
  return { start, end: addDays(start, 1), key: dateKey(start) };
};

const getLastNDays = (days, endDate = new Date()) => {
  const end = startOfDay(endDate);
  return Array.from({ length: days }, (_, index) =>
    addDays(end, index - (days - 1))
  );
};

module.exports = {
  dateKey,
  parseDateKey,
  startOfDay,
  addDays,
  dayRange,
  getLastNDays,
};
