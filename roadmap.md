Then treat it as a tiny operating system in the browser: a kernel that owns the rules, and programs that only do their own job. Your os/ folder already points that way.

src/
  os/        kernel, lifecycle, scheduler, events, assets
  drivers/   input, visibility, media, wake lock
  programs/  scenes and the cursor
  site/      pages and configuration

The rules matter more than the folders:

Imports point one way. Programs may use os/, but os/ never imports a program.
One state machine. Lifecycle changes go through a single transition function, replacing the mix of isActive, CSS classes and counters that made bug 2 possible.
Drivers only report. They say "user active" or "tab hidden", and the kernel decides what happens.
Programs get what they need when mounted: the stage, an abort signal, the scheduler. No reaching for globals.
A crash stays contained. A failing scene is logged, unmounted and replaced, and the site keeps running.
The state machine is tested without a browser.

Most of this is reorganizing what you have, since attract-mode.ts currently does the work of the kernel, several drivers and the display all in one file of over 700 lines.

I'd begin with the state machine alone: a small pure module with states, events and tests, built beside the current code. Once it behaves, move attract-mode onto it, then split out the drivers one at a time. The site keeps working throughout. Shall I draft that first module?




 /// gemini feedback
 1. Bugs & Edge Cases to Fix
unmount() runs before hide() completes on exit
In transition:

exit emits { type: 'hide' } and { type: 'startExitTimer' } (FADE_MS = 650ms).

exitDone emits { type: 'unmount' }, which immediately calls stage.replaceChildren().

That works for normal exits, except if sceneChanged fires while exiting (phase === 'exiting'), which immediately calls unmount mid-fade and clears the stage while it's still partially visible. Even simpler: exiting ignoring sceneChanged (since it's already leaving) avoids a visual pop.

Clicking #go ("Standby now") is immediately undone by its own pointerdown
Your global pointerdown listener calls activity() (send({ type: 'exit' })). When the user clicks #go, pointerdown fires first (exit is ignored because phase === 'idle'), then click fires enter (idle -> mounting). However, if #go is activated via keyboard (Enter or Space):

keydown fires activity() (ignored in idle), click fires enter, and then keyup or a queued input event won't hurt—unless the user holds a key or clicks while mounting/active, which works, but any click on #crash after #go has no effect because enter is ignored in mounting and active.

Fix: Make #crash set override = broken and dispatch sceneChanged if already mounting/active, or enter if idle/exiting.

No mount timeout guard
In your previous <attract-mode> build, slow or hung async mount() calls were aborted by a mountTimeout. Here, if an async scene hangs on a network request without rejecting, state.phase stays stuck in 'mounting' until user input arrives. Adding a startMountTimer / cancelMountTimer effect in transition keeps the pure state-machine pattern intact while preventing hung mounts.

Missing focus / accessibility restoration
When #stage becomes visible (opacity: 1; visibility: visible), background <button> elements remain keyboard-focusable behind the overlay unless main.inert = true is toggled in show() / hide() (just as you did with app.inert = isActive in your earlier build).


//////////

# attract-system: continue from step 4

Repo: https://github.com/spaceface42/attract-system
A TypeScript website with a screensaver-like feature, built like a tiny
operating system. Professional code, not bloated, not too simple, fun to build.
No framework.

## Current state
- Done: pure state machine (os/lifecycle.ts), attract-mode using it, tests, CI.
- Step 3, drivers (src/drivers/, wake lock opt-in): check that it is merged
  into master before starting. If it isn't, stop and tell me.

## Rules
- Programs may use os/; os/ never imports a program.
- All lifecycle changes go through transition().
- Drivers only report; the kernel decides.
- Programs receive the stage, an AbortSignal and the scheduler when mounted,
  and add nothing to the stage after abort.
- A failing program must not break the site or leave a blank screen.
- Add a feature only when a page or scene needs it now.

## Step 4: programs
- Move scenes and the ASCII cursor into src/programs/.
- Delete the unused repulsion copy and duplicate helpers.
- Run all animation on FrameScheduler.
- Report playlist failures to the kernel; skip broken images in HTML partials.
Done when: a broken scene, also on a timed playlist change, never leaves a
blank screen.

## Step 5: display and config
- Separate the custom element (shadow DOM, fade, focus) from the kernel.
- Boot every app from one configuration through app-kernel.ts.
- Fix or remove the project-starter app, which has no module script.
Done when: each app needs only a short boot.ts.

## Step 6: site
- Build the real pages; they must work without the screensaver.
- Standby screen with an industrial look: grid, monospace, status line.
- Timeout of 60 seconds or more; reset it on scroll too.
Done when: tested in a desktop browser and on a phone.

## How to work
- One step per branch, small commits, `npm test` after each.
- Show me a short plan before changing code.
- Keep public methods and events unless you ask first.
- Give me a patch for `git am`, and say what you could not test.
- I check in the browser before we go to the next step.