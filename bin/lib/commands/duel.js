import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { getContentRoot } from '../contentPaths.js';
import { getLangFromExt } from '../utils.js';

const help = `cojudge duel — duels, contests and timed practice on a running COJUDGE_DUELS=1 server
  host [--practice|--contest] [--name NAME]  Create a duel (or solo practice / multi-player contest)
  host add|remove SLUG                Edit the problem list
  host set SLUG POINTS                Change the default 100 points
  host set-timelimit 30m              Use seconds, m or h
  host set-countdown 1m               Countdown between start and the clock (default 1m)
  host end                            Cancel lobby or finish at current scores
  host kick PLAYER_ID                 Remove a player (they can't rejoin)
  host lock | host unlock             Contest: stop or allow new joins
  host compete on|off                 Contest: also compete (default: organize only)
  quit                                Leave lobby, forfeit a duel or leave a contest
  host guest-local on|off             Allow trusted guests to run unsandboxed as you (default off)
  host start                          Start the clock
  join ID_OR_INVITE_URL [--name NAME] Join as a guest
  status [ID] | watch [ID]            Show scores, claims and time left
  history [ID]                        Past contests saved by the server (final standings)
  problem SLUG                        Read the statement and starters
  submit SLUG FILE                    Judge a solution on the host
Options: --server URL, --id ID, --json. Defaults to the last duel.`;

function duration(input) {
  const match = /^(\d+)([smh]?)$/.exec(input);
  if (!match) throw new Error('Use a duration like 90s, 30m or 1h.');
  return Number(match[1]) * ({ s: 1, m: 60, h: 3600 }[match[2]] || 1);
}

const labels = { solo: 'Practice', duel: 'Duel', contest: 'Contest' };

/** Solved / attempted-but-unsolved / untouched counts for one player. */
function breakdown(problems, player) {
  const solved = problems.filter(p => player.solved[p.slug] !== undefined).length;
  const attempted = problems.filter(p => player.solved[p.slug] === undefined && (player.wrong[p.slug] || 0) > 0).length;
  return `Solved ${solved} · Attempted, not solved ${attempted} · Not attempted ${problems.length - solved - attempted}`;
}

function display(state) {
  const player = id => state.players.find(p => p.id === id)?.name;
  const contest = state.mode === 'contest';
  const phase = state.finished && !state.started ? 'Cancelled' : state.practice && state.finished ? 'Practice complete' : state.finished ? (state.winner ? player(state.winner) + ' wins' : contest ? 'Final' : 'Draw')
    : state.started ? 'Live' : state.startsIn ? `Starting in ${state.startsIn}s` : 'Lobby';
  console.log(`${labels[state.mode] || 'Duel'} ${state.id} · ${phase} · ${state.remaining}s left / ${state.duration}s${state.locked ? ' · locked' : ''}`);
  if (contest && !state.hostCompetes) console.log(`Organizer: ${state.hostName} (${state.host})${state.host === state.you ? ' [you]' : ''}`);
  const players = contest ? [...state.players].sort((a, b) => a.rank - b.rank) : state.players;
  for (const p of players) {
    const extra = contest ? ` · ${Object.keys(p.solved).length} solved · ${p.penalty} min penalty${p.left ? ' · left' : ''}` : '';
    console.log(`${contest ? '#' + p.rank + ' ' : ''}${p.name} (${p.id})${p.id === state.you ? ' [you]' : ''} · ${p.score} pts${extra}`);
  }
  if (state.forfeited) console.log(player(state.forfeited) + ' forfeited.');
  if (state.practice && state.started) console.log(`${state.problems.filter(p => p.solvedBy).length}/${state.problems.length} solved · ${state.elapsed}s elapsed`);
  if (state.practice && state.finished && state.players[0]) console.log(breakdown(state.problems, state.players[0]));
  if (!state.practice && !state.started && state.players.filter(p => p.id !== state.host).length < 1) console.log('Waiting for players');
  for (const pick of state.randomPicks || []) console.log(`${pick.count} × Random · ${pick.label} · revealed at start`);
  if (state.hiddenProblems) console.log(`${state.hiddenProblems} problem(s) · revealed when the clock starts`);
  for (const p of state.problems) {
    const status = contest ? `${p.solvers} solved` : player(p.solvedBy) || 'Open';
    console.log(`${p.slug} · ${p.points} pts · ${status}`);
  }
}

async function history(id, options, port) {
  const server = new URL(options.server || process.env.COJUDGE_SERVER || 'http://127.0.0.1:' + (options.port || options.p || port)).origin;
  const response = await fetch(server + '/api/contests' + (id ? '?id=' + encodeURIComponent(id) : ''), { signal: AbortSignal.timeout(30000) })
    .catch(e => { throw new Error(`Cannot reach ${server}: ${e.cause?.message || e.message}`); });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || response.statusText);
  if (options.json) return console.log(JSON.stringify(data));
  const when = ms => new Date(ms).toLocaleString();
  if (!id) {
    if (!data.length) return console.log('No finished contests yet.');
    for (const c of data) {
      const result = c.mode === 'solo' ? 'practice' : c.winner ? c.winner + ' won' : 'no winner';
      console.log(`${c.id} · ${labels[c.mode]} · ${when(c.finishedAt)} · ${result} · ${c.players} players · ${c.problems} problems`);
    }
    return;
  }
  console.log(`${labels[data.mode]} ${data.id} · ${when(data.finishedAt)} · hosted by ${data.host} · ${data.winner ? data.winner + ' won' : 'no winner'}`);
  for (const p of data.players) {
    const solved = Object.keys(p.solved).length;
    console.log(`#${p.rank} ${p.name} · ${p.score} pts · ${solved} solved${data.mode === 'contest' ? ` · ${p.penalty} min penalty` : ''}${p.left ? ' · left' : ''}`);
  }
  if (data.mode === 'solo' && data.players[0]) console.log(breakdown(data.problems, data.players[0]));
  for (const p of data.problems) console.log(`${p.slug} · ${p.points} pts · ${p.solvers} solved`);
}

export async function handleDuel(args, port) {
  const words = [];
  const options = {};
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--practice') options.mode = 'solo';
    else if (arg === '--contest') options.mode = 'contest';
    else if (arg === '--json') options.json = true;
    else if (['--server', '--name', '--id', '--port', '-p'].includes(arg)) {
      if (!args[i + 1]) throw new Error('Missing value for ' + arg);
      options[arg.slice(2)] = args[++i];
    } else words.push(arg);
  }
  const host = words[0] === 'host';
  if (host) words.shift();
  const [cmd = host ? 'create' : 'help', arg, file] = words;
  if (options.mode && (!host || cmd !== 'create')) throw new Error('Use --practice or --contest with cojudge duel host.');
  if (['help', '--help', '-h'].includes(cmd)) return console.log(help);
  if (cmd === 'history') return history(arg, options, port);
  const dir = path.join(getContentRoot(), 'duels');
  const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const active = path.join(dir, 'active.json');
  const last = read(active);
  const invite = cmd === 'join' && /^https?:\/\//.test(arg) ? new URL(arg) : null;
  const explicit = options.server || process.env.COJUDGE_SERVER;
  const fresh = cmd === 'create' || cmd === 'join';
  let id = options.id || (['status', 'watch', 'join'].includes(cmd) && (invite?.pathname.split('/').pop() || arg)) || (!fresh && last.id);
  if (cmd !== 'create' && !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Provide a duel ID or create a duel first.');
  const session = () => path.join(dir, id + '.json');
  const saved = fresh ? {} : read(session());
  const server = new URL(explicit || invite?.origin || (!fresh && !options.port && !options.p && (saved.server || last.server))
    || 'http://127.0.0.1:' + port).origin;
  const token = saved.server === server ? saved.token : undefined;

  async function request(route, body) {
    const response = await fetch(server + route, {
      redirect: 'error', signal: AbortSignal.timeout(30000),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    }).catch(e => { throw new Error(`Cannot reach ${server}: ${e.cause?.message || e.message}`); });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || result.error || response.statusText);
    return result;
  }
  const api = (action, params = {}) => request('/api/duel', { action, id, token, ...params });
  const report = ({ token: secret, ...state }) => options.json ? console.log(JSON.stringify(state)) : display(state);

  if (fresh) {
    if (cmd === 'join' && fs.existsSync(session())) {
      throw new Error('This profile already has a seat in this session. Use a separate COJUDGE_CONTENT_DIR for another player.');
    }
    const state = await api(cmd, { name: options.name, mode: options.mode });
    id = state.id;
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid server response.');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(session(), JSON.stringify({ server, token: state.token }), { mode: 0o600 });
    fs.writeFileSync(active, JSON.stringify({ id, server }), { mode: 0o600 });
    if (!state.practice) {
      const link = new URL('/duel/' + id, server);
      // Local browser guests need a distinct origin from the trusted host UI.
      if (host && ['127.0.0.1', 'localhost'].includes(link.hostname)) {
        link.hostname = 'guest.localhost';
      }
      state.invite = link.href;
    }
    report(state);
    if (!options.json && state.invite) console.log('Invite:', state.invite);
    return;
  }
  if (cmd === 'status' || cmd === 'watch') {
    let previous = '';
    do {
      const state = await api('state');
      if (JSON.stringify(state) !== previous) report(state);
      previous = JSON.stringify(state);
      if (cmd === 'status' || state.finished) return;
      await sleep(1000);
    } while (true);
  }
  if (cmd === 'problem') {
    const result = await api('statement', { slug: arg });
    if (options.json) console.log(JSON.stringify(result));
    else {
      console.log(result.statement);
      for (const [lang, code] of Object.entries(result.starterCode || {})) console.log(lang, code);
    }
    return;
  }
  if (cmd === 'submit') {
    if (!token || !file) throw new Error('Join first, then use duel submit SLUG FILE.');
    const language = getLangFromExt(path.extname(file));
    if (language === 'plaintext') throw new Error('Unsupported file extension.');
    const code = fs.readFileSync(file, 'utf8');
    let startTcNo = 0;
    let verdict;
    do {
      const { jobId } = await request('/api/submit', { problemId: arg, code, language, startTcNo, duel: { id, token } });
      do {
        await sleep(250);
        verdict = await request('/api/submit?jobId=' + encodeURIComponent(jobId));
      } while (!verdict.ready);
      if (verdict.allAccepted || !verdict.accepted) break;
      if (!verdict.passedTc) throw new Error('Judge made no progress.');
      startTcNo += verdict.passedTc;
    } while (true);
    const result = verdict.allAccepted ? 'Accepted' : verdict.timeout ? 'Time limit exceeded' : 'Wrong answer';
    if (!options.json) console.log(result);
    report({ ...await api('state'), verdict: result });
    if (!verdict.allAccepted) process.exitCode = 1;
    return;
  }
  if (cmd === 'quit') {
    const state = await api('quit');
    if (state.left) fs.rmSync(session(), { force: true });
    if (state.left && !options.json) console.log('Left the lobby.');
    else report(state);
    return;
  }
  if (!host || !['end', 'add', 'remove', 'set', 'set-timelimit', 'start', 'kick', 'lock', 'unlock', 'compete', 'guest-local', 'set-countdown'].includes(cmd)) throw new Error(help);
  const toggle = cmd === 'compete' || cmd === 'guest-local';
  if (toggle && !['on', 'off'].includes(arg)) throw new Error(`Use duel host ${cmd} on|off.`);
  if (cmd === 'kick' && !arg) throw new Error('Use duel host kick PLAYER_ID (see duel status).');
  const params = cmd === 'kick' ? { target: arg } : toggle ? { value: arg === 'on' ? 1 : 0 }
    : { slug: arg, value: cmd === 'set-timelimit' || cmd === 'set-countdown' ? duration(arg) : Number(file) };
  report(await api(cmd, params));
}
