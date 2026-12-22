import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { getContentRoot } from '../contentPaths.js';
import { getLangFromExt } from '../utils.js';

const help = `cojudge duel — two-player contest on a running COJUDGE_DUELS=1 server
  host [--practice] [--name NAME]                  Create a duel and take the host seat
  host add|remove SLUG                Edit the problem list
  host set SLUG POINTS                Change the default 100 points
  host set-timelimit 30m              Use seconds, m or h
  host end                            Cancel lobby or finish at current scores
  quit                                Leave lobby or forfeit a live duel
  host start                          Start the clock
  join ID_OR_INVITE_URL [--name NAME] Take the guest seat
  status [ID] | watch [ID]            Show scores, claims and time left
  problem SLUG                        Read the statement and starters
  submit SLUG FILE                    Judge a solution on the host
Options: --server URL, --id ID, --json. Defaults to the last duel.`;

function duration(input) {
  const match = /^(\d+)([smh]?)$/.exec(input);
  if (!match) throw new Error('Use a duration like 90s, 30m or 1h.');
  return Number(match[1]) * ({ s: 1, m: 60, h: 3600 }[match[2]] || 1);
}

function display(state) {
  const player = id => state.players.find(p => p.id === id)?.name;
  const phase = state.finished && !state.started ? 'Cancelled' : state.practice && state.finished ? 'Practice complete' : state.finished ? (state.winner ? player(state.winner) + ' wins' : 'Draw')
    : state.started ? 'Live' : 'Lobby';
  console.log(`${state.practice ? 'Practice' : 'Duel'} ${state.id} · ${phase} · ${state.remaining}s left / ${state.duration}s`);
  for (const p of state.players) console.log(`${p.name} (${p.id})${p.id === state.you ? ' [you]' : ''} · ${p.score} pts`);
  if (state.forfeited) console.log(player(state.forfeited) + ' forfeited.');
  if (state.practice && state.started) console.log(`${state.problems.filter(p => p.solvedBy).length}/${state.problems.length} solved · ${state.elapsed}s elapsed`);
  if (!state.practice && !state.finished && state.players.length < 2) console.log('Waiting for guest');
  for (const pick of state.randomPicks || []) console.log(`${pick.count} × Random · ${pick.label} · revealed at start`);
  for (const p of state.problems) console.log(`${p.slug} · ${p.points} pts · ${player(p.solvedBy) || 'Open'}`);
}

export async function handleDuel(args, port) {
  const words = [];
  const options = {};
  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--practice') options.practice = true;
    else if (arg === '--json') options.json = true;
    else if (['--server', '--name', '--id', '--port', '-p'].includes(arg)) {
      if (!args[i + 1]) throw new Error('Missing value for ' + arg);
      options[arg.slice(2)] = args[++i];
    } else words.push(arg);
  }
  const host = words[0] === 'host';
  if (host) words.shift();
  const [cmd = host ? 'create' : 'help', arg, file] = words;
  if (options.practice && (!host || cmd !== 'create')) throw new Error('Use cojudge duel host --practice.');
  if (['help', '--help', '-h'].includes(cmd)) return console.log(help);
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
      throw new Error('This profile already has a seat in this duel. Use a separate COJUDGE_CONTENT_DIR for another player.');
    }
    const state = await api(cmd, { name: options.name, practice: options.practice });
    id = state.id;
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid server response.');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(session(), JSON.stringify({ server, token: state.token }), { mode: 0o600 });
    fs.writeFileSync(active, JSON.stringify({ id, server }), { mode: 0o600 });
    if (!state.practice) state.invite = server + '/duel/' + id;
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
  if (!host || !['end', 'add', 'remove', 'set', 'set-timelimit', 'start'].includes(cmd)) throw new Error(help);
  report(await api(cmd, { slug: arg, value: cmd === 'set-timelimit' ? duration(arg) : Number(file) }));
}
