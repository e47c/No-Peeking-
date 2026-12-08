# Sound credits

**Recorded contacts** are from [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney, licensed [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The four files are `impactWood_light_002.ogg`, `impactWood_medium_003.ogg`, `impactWood_heavy_001.ogg`, and `impactGlass_light_003.ogg`. The build script reads a [pinned copy of these same files](https://github.com/Mcamento8/open-game-sfx-index/tree/34bbe8b525b5ceff3804915ea745532af11f6055/audio/impact-sounds).

The recordings are trimmed, low-passed and layered with original resonances. Pitch patterns, ambience, arrangement and mix are original to this project and released under CC0. `foley.mp3` contains the 29 short cues. `beds.mp3` contains the four original loops and reuses the light wood contact.

`python scripts/mix-audio.py` regenerates the sprites and timing map. The offline tool uses numpy and imageio-ffmpeg. The browser only needs the generated MP3s.
