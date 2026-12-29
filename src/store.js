// Saves the current game and statistics in localStorage. Storage can
// be unavailable, for example in private browsing. The game then still runs,
// but nothing is kept.

const PREFIX = 'network-wars:';

export function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // The game continues without persistence.
  }
}
