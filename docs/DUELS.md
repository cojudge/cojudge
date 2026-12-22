# Timed 1v1 duels

The host plays against one guest. The first accepted submission for each problem claims its points. The server must finish judging before the deadline, including the last batch of tests. Later submissions cannot steal points. The higher score wins at zero, even if problems remain open. Equal scores draw. The clock continues if every problem is claimed.

## Solo timed practice

Choose **Compete → Mock Contest** from the menu to open a solo lobby. Choose specific problems or random picks, set the time and points, then select **Start contest**. Open **Problems** to switch problems or finish early. Solving the last problem finishes the contest automatically. The results popup shows points, problems solved and elapsed time. Select **Back to home** to return in the same window. Mock contests stay separate from regular progress. From the CLI, use `cojudge duel host --practice`.

## Contests

Choose **Compete → Contest** to host a contest that anyone with the invite can join (up to 50 players). By default the host only organizes: after **Start contest** they stay on a live standings dashboard with the clock, **Lock joins**, **Remove** and **End contest**, and they don't appear in the standings. Tick **I’m also competing** in the lobby to play as well. Every player can solve every problem, so nothing is locked once someone else solves it. Standings rank by points, then penalty time: the minutes from the start to each accepted solution, plus 20 minutes per rejected submission (wrong answer, time limit or runtime error) on problems you later solve. Compile errors cost nothing.

In duels and contests, **Start** begins a countdown (1 minute by default; set **Countdown** in the lobby or `cojudge duel host set-countdown 30s`) so waiting players know exactly when the clock starts. Players can still join or leave during the countdown, and the first problem opens automatically when it ends. Players can join after the start until the host selects **Lock joins**. The host can **Remove** a player at any time; that seat can't submit or rejoin, but the invite still works for new players until joins are locked. A player who selects **Leave contest** keeps their standing but can't submit again. The contest ends when time runs out, when the host selects **End contest**, or when every remaining player has solved every problem.

```bash
cojudge duel host --contest
cojudge duel host add two-sum
cojudge duel host start
cojudge duel host kick PLAYER_ID   # IDs from cojudge duel status
cojudge duel host lock             # or unlock
cojudge duel host compete on       # also compete (default: organize only)
```

```sh
cojudge duel host --practice
cojudge duel host add two-sum
cojudge duel host set-timelimit 30m
cojudge duel host start
cojudge duel status
```

Use the usual duel submit command. Both `cojudge duel host end` and `cojudge duel quit` finish a solo session without a forfeit.

## Host or join in the desktop app

Open **Duel** below **Game** in the home menu. **Host duel** opens the lobby in the current window. Set the display name, problems, scores and time there. The native app keeps its regular server private.

1. Under **Guest access**, select **This computer only** for another local window or choose the private IPv4 address your opponent can reach. Click **Create invite**. Allow the chosen port through the firewall only for the trusted opponent. The invite uses HTTP, so use a trusted network or encrypted private tunnel.
2. The guest can open the link in a browser, paste it under **Compete → Duel → Join duel** in their desktop app, or use `cojudge duel join INVITE_URL`. Click **Join duel** in the lobby to claim the seat. Desktop guests open in a separate window without native app permissions.
3. The host starts the clock once the guest joins. The desktop host needs Docker for invited players’ submissions. The guest needs no installed runtimes. Stop sharing from the lobby to disconnect the invite. Closing the entire app also stops sharing. An unused invite expires with its room, and a started room stops sharing about a minute after the deadline.

For local testing, run `npm run desktop:dev`. Choose **Compete → Duel → Host duel**, create a room and copy the lobby invite. On the same computer, open **Compete → Duel → Join duel** from another app window and paste the invite, or use a browser or `cojudge duel join INVITE_URL`. Use a separate browser tab or profile so the guest has its own seat.

Desktop development uses the loopback-only Vite server and its configured runtimes. Only test with trusted code. Use the packaged desktop app to test the restricted network listener and Docker-only guest execution. Do not expose Vite to the network.

## Start a standalone web server

Use one Cojudge web server with both players' runtimes, graders and problem packs installed. Warm up the runtimes before playing. Build with `npm run build` and enable duels on the server. Open the host UI on loopback. Share the LAN invite from the lobby.

```sh
COJUDGE_DUELS=1 HOST=0.0.0.0 PORT=5375 node build
```

**Only invite trusted players on a private network.** Restrict access with a firewall. With duels enabled, the standalone server reserves the full app for loopback connections to a loopback address. LAN guests can open a room and use the guest judge routes. Keep Docker isolation enabled unless you trust each participant with access to the host’s files.

A local browser or proxy using the host’s own loopback origin has host access. Do not forward that origin or expose the development server. Local browser invites use `guest.localhost` to keep the guest page separate from the host origin. This does not protect against someone with direct access to the host computer. The packaged desktop app uses a separate **Create invite** listener.

[Watch a CLI host and browser participant test direct navigation during and after a contest](media/contest-guest-access.mp4).

## Host from the CLI

Point the CLI at the running server. Without a server override, new rooms use the local server on the configured port (default 5375). Run host commands locally. For LAN players, replace the loopback address in the printed invite with the host’s private address.

```sh
export COJUDGE_SERVER=http://127.0.0.1:5375
cojudge duel host --name Alex
cojudge duel host add two-sum
cojudge duel host add binary-search
cojudge duel host set binary-search 150
cojudge duel host set-timelimit 20m
cojudge duel host status
# Once the guest has joined
cojudge duel host start
cojudge duel watch
```

Guests use Docker by default. Only for trusted participants, `cojudge duel host guest-local on` allows guest code to run as your user with access to your files. Use `cojudge duel host guest-local off` to revoke it.

Use `cojudge duel host remove SLUG` to drop a problem before starting. Problems default to 100 points and the timer to 30 minutes. Durations accept seconds, `s`, `m` or `h`, up to 24 hours. Settings lock on start.

## Play from either CLI

The guest can use the full invite URL or a duel ID with `--server URL`. Both players can read problems, submit files and track standings from the CLI.

```sh
cojudge duel join INVITE_URL --name Riley
cojudge duel problem two-sum
cojudge duel submit two-sum Solution.py
cojudge duel status
cojudge duel watch
```

The CLI prints your public participant ID and keeps your private token under the content directory in `duels/`. Use separate profiles (different `COJUDGE_CONTENT_DIR` values) for two players on one machine. Commands default to your most recent duel. Use `--id ID` for another saved duel, or `status ID` to inspect a room. Add `--json` for automation. Watch emits one update per line and exits at the deadline. A nonzero submit exit indicates failure. An accepted verdict can still finish too late to score, so check the claim on the scoreboard.

## Leaving or ending a duel

In the lobby, the host can cancel and the guest can leave to free the seat. During play, open **Standings**. **End duel** lets the host finish immediately using current scores. **Forfeit** gives the other player the win regardless of score. Closing a window does not forfeit.

The CLI acts immediately. Use `cojudge duel host end` to cancel the lobby or finish on points. Use `cojudge duel quit` to leave the lobby (the host cancels it) or forfeit during play.

## Play in a browser

Choose **Duel** below **Game** in the home menu. Pick a first problem or let Cojudge choose one from the current course or bookmarks. Set the timer and click **Create lobby**. You can also open `/duel` or select **1v1 Duel** in a problem editor. Set hours and minutes in the lobby and click **Apply** to change the time limit.

Choose **Random pick** to filter by problem set, difficulty and category. Choose a count and adjust the points for Easy, Medium and Hard (100, 200 and 300 by default). Click **Add random pick** for each group. For example, add two Easy problems and one Hard problem. The server draws distinct problems when the host starts the clock. Both players see the same selection at that point. If you request every matching problem, only the order is a surprise.

Choose **Specific problem** to add a known slug. These problems are visible in the lobby and excluded from the random draw.

Copy the invite. Guests open the link and click **Join duel**. The host clicks **Start duel**. Both players open the first problem automatically. Drag the divider to resize the statement. Open **Standings** to see claims and select **Solve** on another available problem. Scores appear in host–guest order. An opponent's claim triggers a notification. Other viewers can follow the scoreboard once both seats are taken.

A browser seat is saved in the current tab. Keep that tab open. CLI and browser clients use the same API with separate credentials. Opening a link does not transfer your CLI seat. Rooms are held in one server process. They expire two hours after creation if unstarted, or two hours after the deadline. Restarting the process clears them. Standalone web hosting is off by default. Duels are unavailable in exam mode and on the demo site.

Choose **Whiteboard** to sketch beside the statement and **Back to code** to resume editing. Press `⌘\` on Mac or `Ctrl+\` on Windows and Linux to switch between them. Each problem has a separate board saved in this tab for the duel.

Use **Run** for sample or custom inputs. Only **Submit** can claim points. Hints and reference solutions are excluded from the duel problem response.

The duel editor saves a separate draft per player, room, problem and language in session storage. Custom test cases stay in that room and window. Drafts survive a refresh in the same window and disappear when the session ends. Duel submissions do not mark practice problems solved. This is a friendly contest, and the CLI allows reading statements before the start.

## Playing across computers on a LAN

Players on other computers need to reach the host's server:

- **Web server:** run the production build with `COJUDGE_DUELS=1 HOST=0.0.0.0 node build`, and allow the port through the host's firewall. If you open the lobby on `localhost`, the invite link automatically uses the host's network address; pick another one from the menu next to **Invite link** (for example a Tailscale address) if needed.
- **Desktop app:** choose your network interface under **Guest access → Create invite**. Guest code runs in Docker on the host (Docker Desktop or OrbStack must be running). If everyone with the link is trusted, tick **Let guests run code without Docker** to use your local runtimes instead; their programs then run unsandboxed as you.
- Players join from a browser with the invite link, or with `cojudge duel join INVITE_URL`. Their code runs on the host, so only play with people you trust.

## Past contests

When a duel, contest or mock contest finishes, the host's server saves its final standings to `~/cojudge/contests/` (or `$COJUDGE_CONTENT_DIR/contests/`): problems, points, ranks, solve times, wrong attempts and penalties, but never submitted code. Lobbies cancelled before the clock started aren't saved. Open **Compete → Past contests** (or **View in Past contests** on the results screen) to browse them, or run `cojudge duel history [ID]`. History is only shown to the host; invite links can't reach it.

