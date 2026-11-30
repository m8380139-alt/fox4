# Architecture / ساختار کد

| Path | Role |
|---|---|
| `src/main.js` | Electron main process: window, dialogs, launching |
| `src/preload.js` | The only bridge between the page and the app |
| `src/ui/` | Console-style interface (plain HTML/CSS/JS) |
| `src/core.js` | Config and game folder scanning |
| `src/backends/` | One file per emulator engine |

## Backend contract
A backend is a module that exports:

| Name | Meaning |
|---|---|
| `id`, `name`, `console` | Identification, e.g. `shadps4`, `shadPS4`, `PS4` |
| `readGame(dir)` | Returns `{ id, title, serial, eboot, icon }`, or `null` if `dir` is not a game |
| `launchArgs(config, game)` | Array of command line arguments for the engine |

Today only `shadps4.js` exists and it is wired in directly. A second engine (our own core, CHIP-8, or a PS5 experiment) needs a new file plus engine selection in `main.js`, `core.js` and the settings screen. That selection is not built yet.
