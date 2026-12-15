# Local Frei0r / MLT plugin layer

This folder holds the Kdenlive effect definitions that this project installs on top of the
Frei0r plugins already shipped with Kdenlive. Nothing here is required to build or test the
MCP server: it is a local editing accelerator, installed by
`node scripts/toolchain/cli.mjs install`.

## Why a wrapper XML instead of a new plugin

MLT exposes every Frei0r `.dll` in `lib/frei0r-1` as `frei0r.<plugin>`. Kdenlive only shows
the ones that also have an XML description in an `effects/` folder. Kdenlive 26 ships
`camerashake.dll` (v2, PakeMPC) but no `frei0r_camerashake.xml`, so the filter was reachable
from `melt` and invisible in the UI. `xml/frei0r_camerashake.xml` is an original wrapper
generated from the real plugin metadata:

```powershell
melt.exe -query filter=frei0r.camerashake
```

Parameters are positional (`0`..`7`) because Frei0r plugins only guarantee numeric slot
identifiers. The upstream `camerashake.xml` uses symbolic names, which MLT does not map, so
it was not reused.

## Installed wrappers

| Wrapper                  | Backing plugin            | Status in bundled Kdenlive 26.04 |
| ------------------------ | ------------------------- | -------------------------------- |
| `frei0r_camerashake.xml` | `frei0r.camerashake` (v2) | Plugin present, XML missing      |
| `frei0r_ntsc.xml`        | `frei0r.ntsc`             | Upstream Kdenlive XML, unchanged |

`frei0r.glitch0r`, `frei0r.scanline0r`, `frei0r.nervous`, `frei0r.c0rners` and
`frei0r.colorhalftone` already have bundled XMLs and need no local wrapper.

## Third-party plugins that are documented but not built

These needs a C/C++ compiler and a Frei0r-compatible MLT build. No compiler is installed in
this environment, and the repository rules forbid shipping prebuilt binaries, so they are
listed as optional accelerators only:

| Upstream                             | Provides                                                                                                                                                                              | Blocker                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `Vanielsosu/kdenlive-frei0r-plugins` | `blurwipe`, `crtpower`, `filmburn`, `glitchsplit`, `halftone`, `inkbleed`, `liquidwarp`, `mosaic`, `pagepeel`, `shatter`, `typetext`, `emptysrc`, `typenoise`, `firecircle`, `lagsim` | Needs `gcc`/MSVC + `make` to produce DLLs                   |
| `gyroflow/gyroflow-frei0r`           | Gyroflow stabilization from `.gyroflow` files                                                                                                                                         | Needs compiled plugin, `FREI0R_PATH`, and a GPU/CPU backend |
| `rectalogic/ntsc`                    | NTSC/VHS look                                                                                                                                                                         | Already covered by bundled `frei0r.ntsc` + XML              |
| `PakeMPC/kdenlive-camerashake`       | Camera shake + Fast Cross-Blur                                                                                                                                                        | Already covered by bundled plugin + local wrapper           |

To build any of them later, install a toolchain first (`winget install BrechtSanders.WinLibs.POSIX.UCRT`
or Visual Studio Build Tools with the C++ workload), then follow the upstream `install.sh`
and copy the resulting DLLs into `C:\Program Files\Kdenlive\lib\frei0r-1` as administrator.
Add a wrapper XML here and re-run `node scripts/toolchain/cli.mjs install`.

No upstream source or binary is redistributed from this folder.
