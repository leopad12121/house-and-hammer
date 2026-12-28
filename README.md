# house-and-hammer

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/leopad12121/house-and-hammer/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/leopad12121/house-and-hammer/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

**House & Hammer** is a complete curling match against an AI skip, played down a broadcast-style sheet in a packed arena: pebbled ice, painted house, advertising boards, crowd, floodlights. Four ends, six stones a side per end, alternating throws, and the hammer (last stone) passing to whoever lost the previous end. Only the team lying closest to the button scores — one point per stone inside the opponent's best — and a tied match goes to an extra end.

The ice is honest physics, not animation: friction, curl that grows as the stone slows (pick your handle, in-turn or out-turn), near-elastic granite collisions with hit-and-roll, hog-line removals, guards, draws, freezes, takeouts and peels. The dotted aim preview is the same simulation the stone will follow. Sweeping while your stone travels carries it farther and straightens the curl — hold the mouse or SPACE, or mash S, and watch the sweepers work. The AI skip searches angle × weight × handle by simulating every candidate shot and valuing the resulting board, then adds human-like release error: Club is forgiving, Pro is not. Procedural WebAudio supplies stone rumble, granite clacks, broom swishes and crowd murmur.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Build the hand-in (writes game/, screenshots/ and dossier.json to out/):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Controls

- **Aim** — move the mouse; the skip's broom marks your line at the house, and the dotted path previews the curl.
- **Deliver** — press and drag down, release to throw (farther drag = heavier stone). Or hold SPACE to charge.
- **Handle** — Q / E or the on-screen buttons choose curl left / right.
- **Sweep** — hold mouse / SPACE or mash S while your stone slides.
- **Keys** — ←/→ fine aim, ↑/↓ weight, H help, M mute, R restart.

`?seed=N` reseeds the arena crowd and the AI's release error; `?shot=cover|aim|sweep|house` stages the four screenshot scenes.

Code map: `game/src/physics.js` (sheet geometry, stone physics, scoring, shot simulation), `game/src/ai.js` (the searching AI skip), `game/src/render.js` (arena, ice, stones, figures, HUD), `game/src/audio.js` (procedural sound), `game/src/main.js` (match flow and input). No libraries, no network — plain static files.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>
