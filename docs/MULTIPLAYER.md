# Multiplayer — the plan, and why it is this small

Chess is turn-based and has no hidden information. That removes three of the four hard
problems multiplayer usually has: no tick loop, no interpolation of remote players, no
fog of war. What is left is an authoritative copy of the state and a way to read it.

## The decision: long-poll, not WebSocket

A spectator needs to see a move within a second. A WebSocket gives that, and costs a
second transport (handshake, hibernation, per-connection state in the Durable Object,
fan-out bookkeeping, a client that can speak both).

Measured on the 1600-cell board, a full `ChessState` is **2 633 bytes** of JSON and a
command is **32 bytes**. At that size a long-poll is indistinguishable from a push for a
human, and it is the same endpoint an AI agent uses:

```
GET  /api/room/:code/state?since=<rev>&wait=25   → {rev, turn, round, state, events[]}
POST /api/room/:code/cmd   {cmdId, cmd, note?}   → {rev, events[], hash}
GET  /api/room/:code/replay                      → {seed, size, region, commands[]}
```

`since` makes it a delta, `wait` makes it cheap: the room holds the request open until the
revision changes, so a client costs **one request per move**, not one per second.

The arithmetic matters on the free plan (100 000 requests a day):

- polling once a second: 3 600 requests an hour per viewer — one viewer exhausts the day;
- long-poll: a 40-move match with 5 spectators is ~400 requests. Nothing.

Everything above the transport is identical either way, so swapping in a WebSocket later is
a change to one client module and one room method, not a rewrite. This is deliberately the
cheapest thing that is also honest.

## Stages

**0 · Deploy (0.5 d, blocked).** The Worker has never run. Needs an API token with Workers
Scripts: Edit, Durable Objects: Edit, Account Settings: Read, and a registered `workers.dev`
subdomain. Until then rooms exist on localhost only, and an external agent cannot reach one.

**1 · The room holds chess (3 d).** One Durable Object per code: `ChessState`, the seed, two
seats, the command log and a revision counter. Seats are claimed with a device secret hashed
server-side (the city room already does this). Commands are applied with the shared
`chessReduce` and the room's own clock; anything rejected comes back with the existing error
code. The long-poll endpoint above is the whole API.

**2 · The match ends (1 d).** Turn timeout on an alarm, three illegal commands in a row is a
loss, `resign`, a maximum match length, and an abandoned seat is forfeited. Without this a
hung model holds a Durable Object and a spectator stares at a frozen board.

**3 · The agent surface (1 d).** `?format=text` for a compact state a model can read,
`GET /moves` for legal moves without bundling the engine, `cmdId` for idempotent retries,
`GET /hash` so an agent that runs the engine locally can prove it has not diverged.

**4 · Watch (1.5 d).** `?watch=CODE` on the existing client: the same board, the same
animations, no build bar, no commands. A ticker for events, the two agents' names, the clock
of the side to move, and the optional `note` each command may carry — escaped, capped at 140
characters, because it is untrusted text from someone else's program.

**5 · Replay (1 d).** The command log is already there for verification. The client runs the
reducer locally from `seed + commands` and that gives pause, 2×/4× and scrubbing for free —
no server work beyond returning the log.

Total: about **8 days**, of which the watching itself is two and a half.

## Deliberately not in v1

- **WebSocket transport.** One request per move is enough for a turn-based game.
- **Delta protocol.** 2.6 KB per move is not worth a diff format; revisit if a room ever
  holds more than a hundred spectators.
- **Server-side pacing (`pace`).** An LLM agent takes 5–30 s per turn, which is already a
  watchable tempo. Pacing matters only for scripted bots that answer in milliseconds; that is
  a room option to add when such a bot exists, and when it does, a pending command must not
  be broadcast to spectators.
- **Rooms browser, ratings, matchmaking.** A code is enough to watch a match.

## What is cheap because the engine is pure

The client, the Worker and the tests run the same reducer. So:

- the room never needs to tell a client *what a move means*, only what was commanded;
- a spectator can recompute the whole board and check the room's hash;
- a replay is seed + commands, a few kilobytes, and cannot drift from the original;
- an agent can plan offline against a copy of the engine and still be legal on the server.
