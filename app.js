import { fleaFetch, DEFAULTS } from "./api.js";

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

function teamCell(team) {
  const wrap = el("div", { className: "team-cell" });
  if (team.logoUrl) {
    wrap.appendChild(el("img", { className: "logo", src: team.logoUrl, alt: "" }));
  }
  const meta = el("div", { className: "team-meta" });
  meta.appendChild(el("div", { className: "team-name", text: team.name || "—" }));
  const owner = team.owners?.[0]?.displayName;
  if (owner) meta.appendChild(el("div", { className: "owner", text: owner }));
  wrap.appendChild(meta);
  return wrap;
}

function parseFantasyPoints(scoreBlock) {
  const s = scoreBlock?.score;
  if (!s) return NaN;
  if (s.value != null && !Number.isNaN(Number(s.value))) return Number(s.value);
  if (s.formatted != null) {
    const n = parseFloat(String(s.formatted).replace(/,/g, ""));
    return Number.isNaN(n) ? NaN : n;
  }
  return NaN;
}

function getMatchupWinnerState(game) {
  const awayPts = parseFantasyPoints(game.awayScore);
  const homePts = parseFantasyPoints(game.homeScore);
  const hasNums = !Number.isNaN(awayPts) && !Number.isNaN(homePts);
  const final = game.isFinalScore === true;

  let leader = null;
  if (hasNums) {
    if (awayPts > homePts) leader = "away";
    else if (homePts > awayPts) leader = "home";
    else leader = "tie";
  }

  let finalWinner = null;
  if (final) {
    if (game.awayResult === "WIN") finalWinner = "away";
    else if (game.homeResult === "WIN") finalWinner = "home";
    else if (game.awayResult === "TIE" || game.homeResult === "TIE") finalWinner = "tie";
    else if (hasNums && leader === "tie") finalWinner = "tie";
    else if (hasNums) finalWinner = leader;
  }

  return { leader, finalWinner, final, hasNums };
}

function applyMatchupHighlights(awayRow, homeRow, game) {
  const st = getMatchupWinnerState(game);
  if (st.final) {
    if (st.finalWinner === "tie") {
      awayRow.classList.add("match-row-tie-final");
      homeRow.classList.add("match-row-tie-final");
      awayRow.title = "Tie";
      homeRow.title = "Tie";
    } else if (st.finalWinner === "away") {
      awayRow.classList.add("match-row-winner-final");
      homeRow.classList.add("match-row-loser-final");
      awayRow.title = "Won this matchup";
      homeRow.title = "";
    } else if (st.finalWinner === "home") {
      homeRow.classList.add("match-row-winner-final");
      awayRow.classList.add("match-row-loser-final");
      homeRow.title = "Won this matchup";
      awayRow.title = "";
    }
    return;
  }
  if (!st.hasNums) return;
  if (st.leader === "away") {
    awayRow.classList.add("match-row-leading-live");
    homeRow.classList.add("match-row-trailing-live");
    awayRow.title = "Leading (not final)";
    homeRow.title = "";
  } else if (st.leader === "home") {
    homeRow.classList.add("match-row-leading-live");
    awayRow.classList.add("match-row-trailing-live");
    homeRow.title = "Leading (not final)";
    awayRow.title = "";
  } else {
    awayRow.classList.add("match-row-tied-live");
    homeRow.classList.add("match-row-tied-live");
    awayRow.title = "Tied";
    homeRow.title = "Tied";
  }
}

function buildFleaflickerMatchupUrl(sport, leagueId, gameId) {
  if (!sport || leagueId == null || String(leagueId).trim() === "") return null;
  if (gameId == null || String(gameId).trim() === "") return null;
  const slug = String(sport).trim().toLowerCase();
  return `https://www.fleaflicker.com/${slug}/leagues/${encodeURIComponent(String(leagueId))}/scores/${encodeURIComponent(String(gameId))}`;
}

function getMatchupBadges(game) {
  const badges = [];
  if (game.isDivisional) badges.push({ text: "Division", key: "division" });
  if (game.isConsolation) badges.push({ text: "Consolation", key: "consolation" });
  if (game.isChampionshipGame) {
    badges.push({ text: "Championship", key: "championship" });
  } else if (game.isThirdPlaceGame) {
    badges.push({ text: "3rd place", key: "third" });
  } else if (game.isPlayoffs) {
    badges.push({ text: "Playoffs", key: "playoffs" });
  }
  if (game.isFinalScore === true) badges.push({ text: "Final", key: "final" });
  return badges;
}

function renderStandings(data, root, meta) {
  root.replaceChildren();
  const league = data.league;
  if (league && meta) {
    if (meta.titleEl) meta.titleEl.textContent = league.name || "League";
    if (meta.subEl) {
      meta.subEl.textContent = [league.description, league.size ? `${league.size} teams` : null, data.season ? `Season ${data.season}` : null]
        .filter(Boolean)
        .join(" · ");
    }
    if (meta.logoEl) {
      if (league.logoUrl) {
        meta.logoEl.src = league.logoUrl;
        meta.logoEl.hidden = false;
      } else {
        meta.logoEl.removeAttribute("src");
        meta.logoEl.hidden = true;
      }
    }
  }

  const divisions = data.divisions || [];
  if (!divisions.length) {
    root.appendChild(el("p", { className: "muted", text: "No standings data." }));
    return;
  }
  divisions.forEach((div) => {
    const teams = div.teams || [];
    const sorted = [...teams].sort((a, b) => {
      const ra = a.recordOverall?.rank ?? a.recordPostseason?.rank ?? 999;
      const rb = b.recordOverall?.rank ?? b.recordPostseason?.rank ?? 999;
      return ra - rb;
    });
    const table = el("table", { className: "data-table" });
    table.appendChild(
      el("thead", {}, [
        el("tr", {}, ["Rank", "Team", "Record", "PF", "PA", "Streak", "Waiver"].map((h) => el("th", { text: h }))),
      ])
    );
    const tbody = el("tbody", {});
    sorted.forEach((t, i) => {
      tbody.appendChild(
        el("tr", {}, [
          el("td", { text: String(t.recordOverall?.rank ?? t.recordPostseason?.rank ?? i + 1) }),
          el("td", {}, [teamCell(t)]),
          el("td", { text: t.recordOverall?.formatted || "—" }),
          el("td", { text: t.pointsFor?.formatted ?? "—" }),
          el("td", { text: t.pointsAgainst?.formatted ?? "—" }),
          el("td", { text: t.streak?.formatted ?? "—" }),
          el("td", { text: t.waiverPosition != null ? String(t.waiverPosition) : "—" }),
        ])
      );
    });
    table.appendChild(tbody);
    root.appendChild(table);
  });
}

function renderScoreboard(data, root, { showPeriodPicker = true, sport, leagueId } = {}) {
  root.replaceChildren();
  const period = data.schedulePeriod;
  const label = period ? `Week ${period.value ?? period.ordinal ?? "?"}` : "Scoreboard";
  root.appendChild(el("h4", { className: "panel-title", text: label }));

  const games = (data.games || []).filter((g) => !g.isConsolation);
  const grid = el("div", { className: "match-grid h2h-grid" });
  games.forEach((g) => {
    const away = g.away;
    const home = g.home;
    const awayPts = g.awayScore?.score?.formatted ?? "—";
    const homePts = g.homeScore?.score?.formatted ?? "—";
    const awayRow = el("div", { className: "match-row" }, [
      teamCell(away || {}),
      el("span", { className: "pts", text: awayPts }),
    ]);
    const homeRow = el("div", { className: "match-row" }, [
      teamCell(home || {}),
      el("span", { className: "pts", text: homePts }),
    ]);
    applyMatchupHighlights(awayRow, homeRow, g);
    const matchChildren = [];
    const badges = getMatchupBadges(g);
    if (badges.length) {
      const badgeRow = el("div", { className: "matchup-badges" });
      badges.forEach((b) => {
        badgeRow.appendChild(el("span", { className: `matchup-badge matchup-badge-${b.key}`, text: b.text }));
      });
      matchChildren.push(badgeRow);
    }
    matchChildren.push(awayRow, homeRow);
    const gameId = g.id ?? g.gameId ?? g.game_id;
    const matchupUrl = buildFleaflickerMatchupUrl(sport, leagueId, gameId);
    const awayName = away?.name || "Away";
    const homeName = home?.name || "Home";
    if (matchupUrl) {
      grid.appendChild(
        el(
          "a",
          {
            className: "match h2h-match matchup-link",
            href: matchupUrl,
            target: "_blank",
            rel: "noopener noreferrer",
            "aria-label": `View matchup ${awayName} at ${homeName} on Fleaflicker`,
          },
          matchChildren
        )
      );
    } else {
      grid.appendChild(el("div", { className: "match h2h-match" }, matchChildren));
    }
  });
  root.appendChild(grid);

  const periods = data.eligibleSchedulePeriods || [];
  if (showPeriodPicker && periods.length) {
    const wrap = el("div", { className: "period-picker" });
    wrap.appendChild(el("span", { className: "muted", text: "Weeks this league: " }));
    periods.forEach((p) => {
      const v = String(p.value ?? p.ordinal);
      wrap.appendChild(el("span", { className: "week-pill", text: v }));
    });
    root.appendChild(wrap);
  }
}

function fillPeriodSelect(selectEl, scoreboardData, preferValue) {
  const periods = scoreboardData.eligibleSchedulePeriods || [];
  const fromApi = String(scoreboardData.schedulePeriod?.value ?? scoreboardData.schedulePeriod?.ordinal ?? "");
  const cur = preferValue && preferValue !== "" ? preferValue : fromApi;
  selectEl.replaceChildren();
  if (!periods.length) {
    selectEl.appendChild(el("option", { value: "", text: "—" }));
    return;
  }
  periods.forEach((p) => {
    const v = String(p.value ?? p.ordinal);
    const opt = el("option", { value: v, text: `Week ${v}` });
    if (v === cur) opt.selected = true;
    selectEl.appendChild(opt);
  });
}

async function fetchAndRenderScoreboard(slot, { sport, leagueId, season }) {
  const sel = document.getElementById(`scoring-period-${slot}`);
  const scoreRoot = document.getElementById(`scoreboard-body-${slot}`);
  scoreRoot.replaceChildren(el("p", { className: "muted", text: "Loading…" }));
  const preserved = sel.value;
  const params = { sport, league_id: leagueId, season };
  if (preserved) params.scoring_period = preserved;
  let sb = await fleaFetch("FetchLeagueScoreboard", params);
  fillPeriodSelect(sel, sb, preserved || undefined);
  const week = sel.value || undefined;
  if (week && String(sb.schedulePeriod?.value ?? sb.schedulePeriod?.ordinal) !== String(week)) {
    sb = await fleaFetch("FetchLeagueScoreboard", { sport, league_id: leagueId, season, scoring_period: week });
  }
  renderScoreboard(sb, scoreRoot, { showPeriodPicker: false, sport, leagueId });
}

function formatActivityItem(item) {
  if (item.settings?.description) return item.settings.description;
  if (item.trade) {
    const tr = item.trade;
    return `${tr.type || "Trade"} — ${tr.team?.name || "Team"}`;
  }
  if (item.draftTime?.commish?.name) {
    return `Draft time updated (${item.draftTime.commish.name})`;
  }
  if (item.add) return `Add/drop: ${item.add?.player?.name || "player"}`;
  return "League update";
}

function renderActivity(data, root) {
  root.replaceChildren();
  const items = data.items || [];
  if (!items.length) {
    root.appendChild(el("p", { className: "muted", text: "No recent activity." }));
    return;
  }
  const ul = el("ul", { className: "activity-list" });
  items.slice(0, 25).forEach((item) => {
    const when = item.timeEpochMilli ? new Date(Number(item.timeEpochMilli)) : null;
    const dateStr = when && !Number.isNaN(when.getTime()) ? when.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "";
    const line = formatActivityItem(item);
    const li = el("li", { className: "activity-item" });
    if (dateStr) li.appendChild(el("span", { className: "activity-date", text: `${dateStr} — ` }));
    li.appendChild(el("span", { text: line }));
    ul.appendChild(li);
  });
  root.appendChild(ul);
}

function setBodyCtx(sport, leagueA, leagueB, season) {
  document.body.dataset.ctxSport = sport;
  document.body.dataset.ctxLeagueA = leagueA;
  document.body.dataset.ctxLeagueB = leagueB || "";
  document.body.dataset.ctxSeason = season;
}

function showColumnPlaceholder(slot, title, message) {
  document.getElementById(`title-${slot}`).textContent = title;
  const sub = document.getElementById(`sub-${slot}`);
  if (sub) sub.textContent = "";
  const logo = document.getElementById(`logo-${slot}`);
  logo.hidden = true;
  logo.removeAttribute("src");
  const weekSel = document.getElementById(`scoring-period-${slot}`);
  if (weekSel) weekSel.replaceChildren();
  document.getElementById(`scoreboard-body-${slot}`).replaceChildren(el("p", { className: "muted", text: message }));
  document.getElementById(`standings-body-${slot}`).replaceChildren();
  document.getElementById(`activity-body-${slot}`).replaceChildren();
}

async function loadAll() {
  const sport = document.getElementById("sport").value.trim() || DEFAULTS.sport;
  const leagueIdA = document.getElementById("league-id-a").value.trim() || DEFAULTS.leagueId;
  const leagueIdB = document.getElementById("league-id-b").value.trim() || DEFAULTS.leagueIdB || "";
  const seasonInput = document.getElementById("season").value.trim();
  const errBox = document.getElementById("errors");
  errBox.textContent = "";
  errBox.hidden = true;

  const metaA = {
    titleEl: document.getElementById("title-a"),
    subEl: document.getElementById("sub-a"),
    logoEl: document.getElementById("logo-a"),
  };
  const metaB = {
    titleEl: document.getElementById("title-b"),
    subEl: document.getElementById("sub-b"),
    logoEl: document.getElementById("logo-b"),
  };

  const scoreA = document.getElementById("scoreboard-body-a");
  const scoreB = document.getElementById("scoreboard-body-b");
  const standA = document.getElementById("standings-body-a");
  const standB = document.getElementById("standings-body-b");
  const actA = document.getElementById("activity-body-a");
  const actB = document.getElementById("activity-body-b");

  scoreA.replaceChildren(el("p", { className: "muted", text: "Loading…" }));
  scoreB.replaceChildren(el("p", { className: "muted", text: "Loading…" }));
  standA.replaceChildren(el("p", { className: "muted", text: "Loading…" }));
  standB.replaceChildren(el("p", { className: "muted", text: "Loading…" }));
  actA.replaceChildren(el("p", { className: "muted", text: "Loading…" }));
  actB.replaceChildren(el("p", { className: "muted", text: "Loading…" }));

  if (!leagueIdA) {
    errBox.textContent = "Enter a League A ID.";
    errBox.hidden = false;
    return;
  }

  try {
    const standingsA = await fleaFetch("FetchLeagueStandings", { sport, league_id: leagueIdA, season: seasonInput });
    const season = seasonInput || String(standingsA.season || "");
    setBodyCtx(sport, leagueIdA, leagueIdB, season);

    renderStandings(standingsA, standA, metaA);

    await fetchAndRenderScoreboard("a", { sport, leagueId: leagueIdA, season });

    const activityA = await fleaFetch("FetchLeagueActivity", { sport, league_id: leagueIdA, result_offset: 0 });
    renderActivity(activityA, actA);

    if (!leagueIdB) {
      showColumnPlaceholder("b", "League B", "Enter a second league ID above to load its head-to-head scores here.");
    } else {
      const standingsB = await fleaFetch("FetchLeagueStandings", { sport, league_id: leagueIdB, season: seasonInput });
      renderStandings(standingsB, standB, metaB);

      await fetchAndRenderScoreboard("b", { sport, leagueId: leagueIdB, season });

      const activityB = await fleaFetch("FetchLeagueActivity", { sport, league_id: leagueIdB, result_offset: 0 });
      renderActivity(activityB, actB);
    }
  } catch (e) {
    errBox.textContent = String(e.message || e);
    errBox.hidden = false;
    scoreA.replaceChildren();
    scoreB.replaceChildren();
    standA.replaceChildren();
    standB.replaceChildren();
    actA.replaceChildren();
    actB.replaceChildren();
  }
}

async function refreshScoreboardColumn(slot) {
  const sport = document.body.dataset.ctxSport;
  const leagueA = document.body.dataset.ctxLeagueA;
  const leagueB = document.body.dataset.ctxLeagueB;
  const season = document.body.dataset.ctxSeason;
  const leagueId = slot === "a" ? leagueA : leagueB;
  if (!sport || !leagueId || !season) {
    loadAll();
    return;
  }
  const errBox = document.getElementById("errors");
  errBox.textContent = "";
  errBox.hidden = true;
  try {
    await fetchAndRenderScoreboard(slot, { sport, leagueId, season });
  } catch (err) {
    errBox.textContent = String(err.message || err);
    errBox.hidden = false;
  }
}

document.getElementById("sport").value = DEFAULTS.sport;
document.getElementById("league-id-a").value = DEFAULTS.leagueId;
document.getElementById("league-id-b").value = DEFAULTS.leagueIdB || "";

document.getElementById("reload").addEventListener("click", () => loadAll());

["a", "b"].forEach((slot) => {
  document.getElementById(`scoring-period-${slot}`).addEventListener("change", () => refreshScoreboardColumn(slot));
});

loadAll();

setInterval(() => {
  loadAll();
}, 60_000);
