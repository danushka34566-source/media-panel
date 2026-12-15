export const searchTerms = (query: string) => query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);

export const matchesSearchText = (text: string, query: string) => {
  const normalized = text.toLocaleLowerCase();
  return searchTerms(query).every(term => normalized.includes(term));
};

// LIKE treats %, _ and backslash as syntax even in parameterized queries.
// Search input represents literal text, including those filename characters.
export const literalSearchPatterns = (query: string) => searchTerms(query)
  .map(term => `%${term.replace(/[\\%_]/g, '\\$&')}%`);
