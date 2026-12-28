# Environment assets

Most of what the player sees is made for this game by the scripts in `tools/` and stored as compact WebP textures and binary meshes: the turf and strip, the wear and crack masks, eight species of tree, three skies, the gloves and arms, and the cricketers. Two things come from elsewhere, both [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

| Asset | Creator | Files | Source |
| --- | --- | --- | --- |
| Human base mesh and body shapes | MakeHuman community (MPFB2 data) | reshaped, clothed and simplified into `cricketer.bin` and `cricketer_far.bin` | [MakeHuman](https://static.makehumancommunity.org/) |
| Noon Grass | Greg Zaal | `noon_grass_256.hdr` | [Poly Haven](https://polyhaven.com/a/noon_grass) |
| Lythwood Field | Greg Zaal | `lythwood_field_256.hdr` | [Poly Haven](https://polyhaven.com/a/lythwood_field) |
| Evening Field | Sergej Majboroda | `evening_field_256.hdr` | [Poly Haven](https://polyhaven.com/a/evening_field) |

The HDR environments light the scene and appear in reflections; they are reduced to 256x128 and are no longer the visible backdrop. The ground is not a scan of a cricket strip and the setting is not a named venue.

File sizes, SHA-256 hashes and the generator of each file are in `dist/assets/manifest.json`. The combined download is approximately 4 MB.

Three.js 0.180.0 and its HDRLoader are vendored under the MIT license in `dist/vendor/THREE-LICENSE.txt`. HDRLoader's import was changed to use the local Three.js module.
