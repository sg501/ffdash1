export const API = "/fleaflicker-api";

export const DEFAULTS = {
  sport: "NFL",
  leagueId: "172046",
  /** Second league for dual views */
  leagueIdB: "347458",
};

export function qs(params) {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== "") u.set(k, String(v));
  });
  return u.toString();
}

export async function fleaFetch(endpoint, params) {
  const query = qs(params);
  const url = `${API}/${endpoint}?${query}`;
  const r = await fetch(url);
  const text = await r.text();
  if (!r.ok) throw new Error(`${endpoint} ${r.status}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${endpoint}: response was not JSON`);
  }
}
