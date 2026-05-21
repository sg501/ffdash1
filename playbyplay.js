import { fleaFetch, DEFAULTS } from "./api.js";

const LS_PREFIX = "fleaflicker:ra:selected-teams:";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === "className") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v);
  });
  children.forEach((c) => node.appendChild(typeof c === "string" ? document.createTextNode(c) : c));
  return node;
}

function storageKey(leagueId) {
  return `${LS_PREFIX}${leagueId}`;
}

function loadSavedSelection(leagueId) {
  try {
    const raw = localStorage.getItem(storageKey(leagueId));
    if (!raw) return null;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(Number) : null;
  } catch {
    return null;
  }
}

function saveSelection(leagueId, teamIds) {
  localStorage.setItem(storageKey(leagueId), JSON.stringify(teamIds));
}

function flattenTeamsFromStandings(standings) {
  const out = [];
  const seen = new Set();
  for (const div of standings.divisions || []) {
    for (const t of div.teams || []) {
      if (t.id != null && !seen.has(t.id)) {
        seen.add(t.id);
        out.push({ id: t.id, name: t.name || `Team ${t.id}`, logoUrl: t.logoUrl });
      }
    }
  }
  return out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function formatTxnType(type) {
  if (!type) return "Roster move";
  return type
    .replace(/^TRANSACTION_/, "")
    .replace(/_/g, " ")
    .toLowerCase();
}

function summarizeTransaction(item) {
  const t = item.transaction;
  const p = t.player?.proPlayer;
  const name = p?.nameFull || p?.nameShort || "Player";
  const tm = p?.proTeamAbbreviation ? ` (${p.proTeamAbbreviation})` : "";
  const verb = formatTxnType(t.type);
  return `${verb}: ${name}${tm}`;
}

function activityTeamIds(item) {
  const ids = new Set();
  if (item.trade?.team?.id != null) ids.add(item.trade.team.id);
  if (item.settings?.commish?.id != null) ids.add(item.settings.commish.id);
  if (item.draftTime?.commish?.id != null) ids.add(item.draftTime.commish.id);
  return [...ids];
}

function summarizeActivity(item) {
  if (item.settings?.description) return item.settings.description;
  if (item.trade) return `${item.trade.type || "Trade"} — ${item.trade.team?.name || "Team"}`;
  if (item.draftTime?.commish?.name) return `Draft time updated (${item.draftTime.commish.name})`;
  return "League update";
}

function filterActivityItems(items, selectedSet, filterEnabled) {
  if (!filterEnabled) return items;
  if (!selectedSet.size) return [];
  return items.filter((it) => {
    const involved = activityTeamIds(it);
    if (!involved.length) return true;
    return involved.some((id) => selectedSet.has(id));
  });
}

async function fetchAllTransactions(sport, leagueId, teamId, maxPages = 4) {
  const items = [];
  let offset = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const res = await fleaFetch("FetchLeagueTransactions", {
      sport,
      league_id: leagueId,
      team_id: teamId,
      result_offset: offset,
    });
    const batch = res.items || [];
    items.push(...batch);
    const next = res.resultOffsetNext;
    if (next == null || batch.length === 0) break;
    offset = next;
  }
  return items;
}

async function fetchActivityAll(sport, leagueId, maxItems = 100) {
  const items = [];
  let offset = 0;
  while (items.length < maxItems) {
    const res = await fleaFetch("FetchLeagueActivity", { sport, league_id: leagueId, result_offset: offset });
    const batch = res.items || [];
    if (!batch.length) break;
    items.push(...batch);
    const total = res.resultTotal;
    offset += batch.length;
    if (total != null && offset >= total) break;
    if (batch.length < 8) break;
  }
  return items;
}

function mergeColumnFeed({ activityItems, transactionsByTeam, teamMap, filterTeams, selectedSet, includeRoster }) {
  const rows = [];

  const acts = filterActivityItems(activityItems, selectedSet, filterTeams);
  for (const it of acts) {
    const involved = activityTeamIds(it);
    const ms = Number(it.timeEpochMilli);
    let labelTeam = "League";
    if (involved.length) {
      const hit = involved.find((id) => selectedSet.has(id));
      labelTeam =
        hit != null
          ? teamMap.get(hit) || `Team ${hit}`
          : teamMap.get(involved[0]) || `Team ${involved[0]}`;
    }
    rows.push({
      sortKey: ms,
      kind: "activity",
      teamLabel: labelTeam,
      text: summarizeActivity(it),
    });
  }

  if (includeRoster && selectedSet.size) {
    for (const { teamId, items } of transactionsByTeam) {
      if (!selectedSet.has(teamId)) continue;
      const tname = teamMap.get(teamId) || `Team ${teamId}`;
      for (const it of items) {
        const ms = Number(it.timeEpochMilli);
        rows.push({
          sortKey: ms,
          kind: "transaction",
          teamLabel: tname,
          text: summarizeTransaction(it),
        });
      }
    }
  }

  rows.sort((a, b) => b.sortKey - a.sortKey);
  return rows;
}

function renderFeed(root, rows) {
  root.replaceChildren();
  if (!rows.length) {
    root.appendChild(
      el("p", {
        className: "muted",
        text: "No entries match your filters. Try turning off “Only show activity involving selected teams”, select teams, or enable roster moves.",
      })
    );
    return;
  }
  for (const r of rows) {
    const chip = r.kind === "transaction" ? "Roster" : "League";
    const when = r.sortKey ? new Date(r.sortKey).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "";
    const row = el("div", { className: "pbp-row" });
    row.appendChild(el("span", { className: `pbp-chip pbp-chip-${r.kind === "transaction" ? "transaction" : "activity"}`, text: chip }));
    row.appendChild(el("span", { className: "pbp-team", text: r.teamLabel }));
    if (when) row.appendChild(el("time", { className: "pbp-time", text: when }));
    row.appendChild(el("div", { className: "pbp-text", text: r.text }));
    root.appendChild(row);
  }
}

function renderTeamPicker(rootEl, teams, leagueId) {
  rootEl.replaceChildren();
  const saved = loadSavedSelection(leagueId);
  const defaultPick = saved && saved.length ? saved : teams.map((t) => t.id);

  for (const t of teams) {
    const id = `tm-${leagueId}-${t.id}`;
    const wrap = el("label", { className: "team-pick" });
    if (t.logoUrl) wrap.appendChild(el("img", { src: t.logoUrl, alt: "", width: "28", height: "28" }));
    const input = el("input", { type: "checkbox", id, value: String(t.id) });
    input.checked = defaultPick.includes(t.id);
    wrap.appendChild(input);
    wrap.appendChild(el("span", { text: t.name }));
    rootEl.appendChild(wrap);
  }
}

function getSelectedTeamIds(rootEl) {
  return [...rootEl.querySelectorAll("input[type=checkbox]:checked")]
    .map((c) => Number(c.value))
    .filter((n) => !Number.isNaN(n));
}

function showColumnPlaceholder(slot, title, message) {
  document.getElementById(`title-${slot}`).textContent = title;
  const sub = document.getElementById(`sub-${slot}`);
  if (sub) sub.textContent = "";
  const logo = document.getElementById(`logo-${slot}`);
  logo.hidden = true;
  logo.removeAttribute("src");
  document.getElementById(`team-picker-${slot}`).replaceChildren();
  document.getElementById(`feed-${slot}`).replaceChildren(el("p", { className: "muted", text: message }));
}

function updateColumnHeader(slot, standings) {
  const league = standings.league;
  const meta = {
    titleEl: document.getElementById(`title-${slot}`),
    subEl: document.getElementById(`sub-${slot}`),
    logoEl: document.getElementById(`logo-${slot}`),
  };
  if (!league) return;
  meta.titleEl.textContent = league.name || "League";
  meta.subEl.textContent = [league.description, league.size ? `${league.size} teams` : null, standings.season ? `Season ${standings.season}` : null]
    .filter(Boolean)
    .join(" · ");
  if (league.logoUrl) {
    meta.logoEl.src = league.logoUrl;
    meta.logoEl.hidden = false;
  } else {
    meta.logoEl.removeAttribute("src");
    meta.logoEl.hidden = true;
  }
}

async function loadColumn(slot, sport, leagueId, seasonInput) {
  const feedRoot = document.getElementById(`feed-${slot}`);
  const pickerRoot = document.getElementById(`team-picker-${slot}`);
  const filterTeams = document.getElementById(`filter-teams-${slot}`).checked;
  const includeRoster = document.getElementById(`include-roster-${slot}`).checked;

  feedRoot.replaceChildren(el("p", { className: "muted", text: "Loading…" }));

  if (!leagueId) {
    showColumnPlaceholder(slot, slot === "a" ? "League A" : "League B", "Enter a league ID in the toolbar.");
    return;
  }

  const standings = await fleaFetch("FetchLeagueStandings", { sport, league_id: leagueId, season: seasonInput });
  updateColumnHeader(slot, standings);
  const teams = flattenTeamsFromStandings(standings);
  renderTeamPicker(pickerRoot, teams, leagueId);

  const selectedIds = getSelectedTeamIds(pickerRoot);
  saveSelection(leagueId, selectedIds);
  const selectedSet = new Set(selectedIds);
  const teamMap = new Map(teams.map((t) => [t.id, t.name]));

  const activityItems = await fetchActivityAll(sport, leagueId);

  let transactionsByTeam = [];
  if (includeRoster && selectedSet.size) {
    transactionsByTeam = await Promise.all(
      [...selectedSet].map(async (teamId) => ({
        teamId,
        items: await fetchAllTransactions(sport, leagueId, teamId),
      }))
    );
  }

  const rows = mergeColumnFeed({
    activityItems,
    transactionsByTeam,
    teamMap,
    filterTeams,
    selectedSet,
    includeRoster,
  });
  renderFeed(feedRoot, rows);
}

async function buildAll() {
  const sport = document.getElementById("sport").value.trim() || DEFAULTS.sport;
  const leagueIdA = document.getElementById("league-id-a").value.trim() || DEFAULTS.leagueId;
  const leagueIdB = document.getElementById("league-id-b").value.trim() || DEFAULTS.leagueIdB || "";
  const seasonInput = document.getElementById("season").value.trim();
  const errBox = document.getElementById("errors");
  errBox.textContent = "";
  errBox.hidden = true;

  if (!leagueIdA) {
    errBox.textContent = "Enter a League A ID.";
    errBox.hidden = false;
    return;
  }

  try {
    await loadColumn("a", sport, leagueIdA, seasonInput);
    if (leagueIdB) {
      await loadColumn("b", sport, leagueIdB, seasonInput);
    } else {
      showColumnPlaceholder("b", "League B", "Enter a second league ID in the toolbar to load its activity here.");
    }
  } catch (e) {
    errBox.textContent = String(e.message || e);
    errBox.hidden = false;
    document.getElementById("feed-a").replaceChildren();
    document.getElementById("feed-b").replaceChildren();
  }
}

let pollTimer = null;

document.getElementById("sport").value = DEFAULTS.sport;
document.getElementById("league-id-a").value = DEFAULTS.leagueId;
document.getElementById("league-id-b").value = DEFAULTS.leagueIdB || "";

document.getElementById("reload").addEventListener("click", () => buildAll());

["a", "b"].forEach((slot) => {
  document.getElementById(`select-all-${slot}`).addEventListener("click", () => {
    document.querySelectorAll(`#team-picker-${slot} input[type=checkbox]`).forEach((c) => {
      c.checked = true;
    });
  });
  document.getElementById(`select-none-${slot}`).addEventListener("click", () => {
    document.querySelectorAll(`#team-picker-${slot} input[type=checkbox]`).forEach((c) => {
      c.checked = false;
    });
  });
});

document.getElementById("poll-interval").addEventListener("change", () => {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  const sec = Number(document.getElementById("poll-interval").value);
  if (sec > 0) pollTimer = setInterval(() => buildAll(), sec * 1000);
});

(async function init() {
  const sport = document.getElementById("sport").value.trim() || DEFAULTS.sport;
  const leagueIdA = document.getElementById("league-id-a").value.trim() || DEFAULTS.leagueId;
  try {
    const standings = await fleaFetch("FetchLeagueStandings", { sport, league_id: leagueIdA, season: "" });
    if (standings.season) document.getElementById("season").placeholder = String(standings.season);
  } catch {
    /* ignore */
  }
  await buildAll();
})();
