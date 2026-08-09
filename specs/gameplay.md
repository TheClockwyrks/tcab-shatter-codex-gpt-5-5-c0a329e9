# Shatter — Gameplay: scoring, lives, waves, weapons, and controls

This file defines scoring, the ship's life-cycle, the wave loop, how rocks take
damage and which weapons the ship carries, and the controls. It refers to the
objects in `specs/playfield.md`, `specs/ship.md`, and `specs/hazards.md`, and the
rules in `specs/simulation.md`. The menus and game states, the HUD, and audio are in
`specs/ui.md`.

## Scoring

Destroying a rock by shooting it scores by size: Large 20, Medium 50, Small 100, so
smaller is worth more. Destroying the saucer scores 200. A rock recycled by the star
scores nothing. The score is shown in the HUD (`specs/ui.md`) and only ever increases
within a game.

## Lives and respawn

- A game starts with 3 ships: the one the player is flying and 2 more behind it.
  Losing a ship costs one life; when the last ship is lost the game ends (see Game
  over in `specs/ui.md`). So a new game survives two deaths and ends on the third.
  The count reported by `snapshot().lives` (`specs/instrumentation.md`) is the total
  still left including the ship in play — `3` on a fresh game — while the HUD draws
  one glyph per ship in *reserve* (`specs/ui.md`), which is two at that same moment.
- The player earns one extra ship each time the score crosses a multiple of 10,000
  points (at 10,000, 20,000, and so on). Show a brief indication when it is awarded.
- A ship is destroyed when it collides with a rock, the saucer, or a saucer bullet
  (`specs/simulation.md`), unless it is in the respawn invulnerability window below.
  The star's core does not destroy the ship; the ship slides along it
  (`specs/simulation.md`).
- After a death, if any lives remain, the next ship appears at rest at the safe point
  `(640, 560)` facing up, and is invulnerable for 2.5 seconds, shown by a visible
  blink. During this window the ship is fully controllable but ignores all
  collisions, so a rock or the saucer drifting over the spawn point cannot kill it
  before the player takes control; collisions resume the instant the window ends.

## Waves

The game is an endless series of waves of rocks.

- Wave `N` spawns `3 + N` Large rocks, so wave 1 has 4, wave 2 has 5, and so on.
  Spawn them at random positions at least 300 px from the ship and at least 200 px
  from the star, each drifting in a random direction at a Large rock's base drift
  speed (`specs/hazards.md`). Each successive wave scales the base drift speeds of
  newly spawned rocks up by 4% per wave, capped at +40%, so later waves drift faster.
- A wave is cleared when no rocks remain on the field, which happens only by shooting
  every rock down to nothing, since the star recycles rather than removes
  (`specs/hazards.md`). On clearing, show a brief `WAVE N` banner (about 1.5 s, with
  `N` the wave about to start) centered on the field, and **then**, once it has run,
  spawn the next wave. The order matters and is not a detail of presentation: the
  banner is a breather, so the field stays clear for the whole of it and the new
  rocks appear only as it ends. A banner captioning five Large rocks that are already
  on the field and bearing down is not what is being asked for.
- Starting a game begins wave 1, and either opening is fine: put the rocks up at once,
  or run the `WAVE 1` banner first and spawn as it ends. What is fixed is the order
  *within* a banner — wherever one runs, the rocks it announces appear only as it ends
  — not whether the first wave gets one. `snapshot().waveBanner` reports which opening
  a build chose (`specs/instrumentation.md`).
- A breather is not a pause. The field is clear of ROCKS for the banner; everything
  else carries on as normal. The ship keeps flying throughout, so the player gets that
  beat to reposition. A saucer already on the field keeps hunting, keeps firing, and
  can still be shot down — its cadence is its own (`specs/hazards.md`) and owes
  nothing to wave boundaries, so it is routinely still up when the last rock dies.

## How rocks take damage and the ship's weapons
Rocks have no health or armor: a single bullet hit destroys a rock outright. On that
hit the bullet is removed (per the bullet-and-rock rule in `specs/simulation.md`) and
the rock splits and scores exactly as under Scoring above (Large to two Medium, Medium
to two Small, Small to nothing). A rock looks the same right up to the single hit that
destroys it, at which point it shatters and its fragments fan apart perpendicular to
the shot (`specs/simulation.md`).

Rocks created by a split, and rocks that re-enter after being recycled by the star
(`specs/hazards.md`), are ordinary single-hit rocks like any other.

The ship carries only its primary gun, the round bullets fired with `Space`
(`specs/ship.md`, Controls below). There is no secondary weapon and no alternate
fire: the only thing that destroys a rock is a bullet, and clearing the field means
shooting every rock down through its splits until the last fragments wink out. No
self-propelled munition is added, so the only bodies the star does not pull remain the
ship and the saucer (`specs/simulation.md`).

## Controls

Keyboard only.

- Menus, pause, and game-over: `Up`/`Down` (or `W`/`S`) move the selection, `Enter`
  or `Space` confirms, `Esc` goes back.
- Flying: rotate with `Left`/`Right` or `A`/`D`; thrust with `Up` or `W`; fire with
  `Space`.
- In game: `Esc` or `P` pauses.

## Out of scope

- Network or online multiplayer, and any second local player (single ship only).
- Touch or gamepad input (keyboard only).
- A hyperspace or teleport escape move.
- Persistence of scores or settings between sessions (no high-score table).
