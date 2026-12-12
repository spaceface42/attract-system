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